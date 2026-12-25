import express from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ensureStopSourceColumn } from "../db/migrate.js";
import { pool } from "../db/pool.js";

export const tripsRouter = express.Router();

const tripRequestSchema = z.object({
  requestText: z.string().trim().min(1),
  destination: z.object({
    name: z.string().trim().min(1),
    latitude: z.number(),
    longitude: z.number(),
    source: z.string().trim().min(1).max(200).optional(),
  }),
  stops: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    source: z.string().trim().min(1).max(200),
  })).max(20).default([]),
  route: z.object({
    distanceMeters: z.number().nonnegative(),
    durationSeconds: z.number().nonnegative(),
  }).nullable().optional(),
});

tripsRouter.post("/", async (request, response) => {
  const idempotencyKey = request.header("Idempotency-Key")?.trim();
  const parsed = tripRequestSchema.safeParse(request.body);

  if (!idempotencyKey) {
    return response.status(400).json({ error: "Idempotency-Key header is required" });
  }

  if (!parsed.success) {
    return response.status(400).json({ error: "Invalid request", details: parsed.error.issues });
  }

  const client = await pool.connect();
  try {
    await ensureStopSourceColumn();
    await client.query("BEGIN");

    const existing = await client.query(
      `SELECT id, status, request_text, route_distance_meters,
              route_duration_seconds, route_geometry, created_at
       FROM trips WHERE idempotency_key = $1`,
      [idempotencyKey],
    );

    if (existing.rowCount > 0) {
      await client.query("COMMIT");
      return response.status(200).json({
        trip: await getTrip(existing.rows[0].id),
        idempotentReplay: true,
      });
    }

    const tripId = randomUUID();
    await client.query(
      `INSERT INTO trips (
         id, status, idempotency_key, request_text,
         route_distance_meters, route_duration_seconds, route_geometry
       ) VALUES ($1, 'confirmed', $2, $3, $4, $5, NULL)`,
      [
        tripId,
        idempotencyKey,
        parsed.data.requestText,
        parsed.data.route?.distanceMeters ?? null,
        parsed.data.route?.durationSeconds ?? null,
      ],
    );

    // Stops in visiting order, then the destination. Stop coordinates are not kept.
    const places = [
      ...parsed.data.stops.map(({ name, source }) => ({ name, source })),
      parsed.data.destination,
    ];
    for (const [position, place] of places.entries()) {
      await client.query(
        `INSERT INTO stops (
           id, trip_id, position, place_name, provider_place_id, latitude, longitude, source
         ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7)`,
        [
          randomUUID(),
          tripId,
          position,
          place.name,
          place.latitude ?? null,
          place.longitude ?? null,
          place.source ?? null,
        ],
      );
    }

    await client.query("COMMIT");
    return response.status(201).json({
      trip: await getTrip(tripId),
      idempotentReplay: false,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    return response.status(500).json({
      error: "Could not save trip",
      message: error instanceof Error ? error.message : "Unknown database error",
    });
  } finally {
    client.release();
  }

  async function getTrip(tripId) {
    const tripResult = await pool.query(
      `SELECT id, status, request_text, route_distance_meters,
              route_duration_seconds, route_geometry, created_at
       FROM trips WHERE id = $1`,
      [tripId],
    );
    const stopsResult = await pool.query(
      `SELECT id, position, place_name, provider_place_id, latitude, longitude, source
       FROM stops WHERE trip_id = $1 ORDER BY position`,
      [tripId],
    );
    return { ...tripResult.rows[0], stops: stopsResult.rows };
  }
});

tripsRouter.get("/", async (_request, response) => {
  try {
    await ensureStopSourceColumn();
    const result = await pool.query(
      `SELECT id, status, request_text, route_distance_meters,
              route_duration_seconds, route_geometry, created_at
       FROM trips
       ORDER BY created_at DESC`,
    );
    const trips = [];
    for (const trip of result.rows) {
      const stops = await pool.query(
        `SELECT id, position, place_name, provider_place_id, latitude, longitude, source
         FROM stops WHERE trip_id = $1 ORDER BY position`,
        [trip.id],
      );
      trips.push({ ...trip, stops: stops.rows });
    }
    return response.json({ trips });
  } catch (error) {
    return response.status(500).json({
      error: "Could not load trips",
      message: error instanceof Error ? error.message : "Unknown database error",
    });
  }
});

tripsRouter.delete("/:id", async (request, response) => {
  try {
    const result = await pool.query("DELETE FROM trips WHERE id = $1 RETURNING id", [request.params.id]);
    if (result.rowCount === 0) {
      return response.status(404).json({ error: "Trip not found" });
    }
    return response.status(204).send();
  } catch (error) {
    return response.status(500).json({
      error: "Could not delete trip",
      message: error instanceof Error ? error.message : "Unknown database error",
    });
  }
});

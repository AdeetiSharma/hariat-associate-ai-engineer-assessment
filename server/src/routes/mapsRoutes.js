import express from "express";
import { z } from "zod";
import { createMapsAdapter } from "../maps/index.js";

export const mapsRouter = express.Router();

const geocodeSchema = z.object({
  text: z.string().trim().min(1),
});

const nearbySchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  category: z.string().trim().min(1).optional(),
  radiusMeters: z.number().positive().optional(),
});

const routeSchema = z.object({
  coordinates: z.array(z.array(z.number()).length(2)).min(2),
  profile: z.string().trim().min(1).optional(),
});

function adapter() {
  return createMapsAdapter();
}

function parseRequest(schema, body, response) {
  const result = schema.safeParse(body);
  if (!result.success) {
    response.status(400).json({
      error: "Invalid request",
      details: result.error.issues,
    });
    return null;
  }

  return result.data;
}

mapsRouter.post("/geocode", async (request, response) => {
  const input = parseRequest(geocodeSchema, request.body, response);
  if (!input) return;

  try {
    const result = await adapter().geocodePlace(input.text);
    if (result.candidates) {
      const names = [...new Set(result.candidates.map(({ name }) => name))].slice(0, 5);
      return response.status(409).json({
        error: `No exact match. Did you mean: ${names.join("; ")}? Enter the full name.`,
        candidates: result.candidates,
      });
    }
    response.json(result);
  } catch (error) {
    if (error?.code === "NOT_FOUND") {
      return response.status(404).json({
        error: "NOT_FOUND",
        message: "No mock place fixture matched this destination.",
      });
    }
    response.status(502).json({
      error: "Maps geocoding request failed",
      message: error instanceof Error ? error.message : "Unknown provider error",
    });
  }
});

mapsRouter.post("/nearby", async (request, response) => {
  const input = parseRequest(nearbySchema, request.body, response);
  if (!input) return;

  try {
    response.json(await adapter().searchNearbyPlaces(input));
  } catch (error) {
    response.status(501).json({
      error: "Nearby-place search unavailable",
      message: error instanceof Error ? error.message : "Unknown provider error",
    });
  }
});

mapsRouter.post("/route", async (request, response) => {
  const input = parseRequest(routeSchema, request.body, response);
  if (!input) return;

  try {
    response.json(await adapter().computeRoute(input));
  } catch (error) {
    response.status(502).json({
      error: "Maps route request failed",
      message: error instanceof Error ? error.message : "Unknown provider error",
    });
  }
});

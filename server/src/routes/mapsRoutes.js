import express from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { createMapsAdapter } from "../maps/index.js";

export const mapsRouter = express.Router();

const geocodeSchema = z.object({
  text: z.string().trim().min(1),
});

const autocompleteSchema = z.object({
  text: z.string().trim().min(3).max(200),
});

// Suggestions share the provider's daily quota with every other place lookup, so
// one client must not be able to use it up.
const autocompleteRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many address lookups", retryAfterSeconds: 600 },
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
      return response.status(409).json({
        error: "No exact match. Did you mean one of these?",
        candidates: result.candidates.slice(0, 5).map((place) => ({ ...place, source: result.source })),
      });
    }
    response.json(result);
  } catch (error) {
    if (error?.code === "NOT_FOUND") {
      return response.status(404).json({
        error: "NOT_FOUND",
        message: "No place matched this destination.",
      });
    }
    response.status(502).json({
      error: "Maps geocoding request failed",
      message: error instanceof Error ? error.message : "Unknown provider error",
    });
  }
});

mapsRouter.get("/autocomplete", autocompleteRateLimit, async (request, response) => {
  const input = parseRequest(autocompleteSchema, request.query, response);
  if (!input) return;

  try {
    const { source, places } = await adapter().autocompletePlaces(input.text);
    response.json({ suggestions: places.map((place) => ({ ...place, source })) });
  } catch (error) {
    response.status(502).json({
      error: "Address suggestions unavailable",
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

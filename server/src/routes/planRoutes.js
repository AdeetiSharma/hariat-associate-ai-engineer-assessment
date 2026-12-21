import express from "express";
import { z } from "zod";
import { createGeminiAdapter } from "../ai/gemini.js";
import { runTripOrchestrator } from "../ai/orchestrator.js";
import { createToolRegistry } from "../ai/tools/index.js";

export const planRouter = express.Router();

const planRequestSchema = z.object({
  text: z.string().trim().min(1),
  origin: z.object({
    latitude: z.number(),
    longitude: z.number(),
  }).optional(),
});

planRouter.post("/", async (request, response) => {
  const parsed = planRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ error: "Invalid request", details: parsed.error.issues });
  }

  try {
    const orchestrated = await runTripOrchestrator({
      text: parsed.data.text,
      model: createGeminiAdapter(),
      registry: createToolRegistry(),
      origin: parsed.data.origin,
    });

    const geocode = orchestrated.toolResults?.find(({ tool }) => tool === "geocode_place")?.result;
    const route = orchestrated.toolResults?.find(({ tool }) => tool === "compute_route")?.result;
    const timestamp = new Date().toISOString();

    if (orchestrated.type === "question") {
      return response.json({
        type: "question",
        question: orchestrated.question,
      });
    }

    return response.json({
      type: orchestrated.type,
      plan: orchestrated.plan,
      destination: geocode ? {
        name: geocode.name,
        coordinates: {
          latitude: geocode.latitude,
          longitude: geocode.longitude,
        },
        source: geocode.source,
        timestamp,
      } : null,
      route: route ? {
        distanceMeters: route.distanceMeters,
        durationSeconds: route.durationSeconds,
        geometry: route.geometry,
        source: route.source,
        timestamp,
      } : null,
    });
  } catch (error) {
    return response.status(502).json({
      error: "Planning failed",
      message: error instanceof Error ? error.message : "Unknown planning error",
    });
  }
});

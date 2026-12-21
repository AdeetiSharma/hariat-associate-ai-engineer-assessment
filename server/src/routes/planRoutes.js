import express from "express";
import { z } from "zod";
import { createGeminiAdapter } from "../ai/gemini.js";
import { runTripOrchestrator } from "../ai/orchestrator.js";
import { createToolRegistry } from "../ai/tools/index.js";

export const planRouter = express.Router();

const planRequestSchema = z.object({
  text: z.string().trim().min(1),
});

planRouter.post("/", async (request, response) => {
  const parsed = planRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ error: "Invalid request", details: parsed.error.issues });
  }

  try {
    const result = await runTripOrchestrator({
      text: parsed.data.text,
      model: createGeminiAdapter(),
      registry: createToolRegistry(),
    });
    return response.json(result);
  } catch (error) {
    return response.status(502).json({
      error: "Planning failed",
      message: error instanceof Error ? error.message : "Unknown planning error",
    });
  }
});

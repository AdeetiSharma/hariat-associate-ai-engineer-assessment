import express from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { createGeminiAdapter } from "../ai/gemini.js";
import { extractJson } from "../ai/json.js";
import { findPlaceOptions, planChosenDestination, runTripOrchestrator } from "../ai/orchestrator.js";
import { EXTRACT_PROMPT_V3, PROMPT_VERSIONS, renderPrompt } from "../ai/prompts.js";
import { createToolRegistry } from "../ai/tools/index.js";
import { checkDeadlineFeasibility, checkMultiStopLowerBound } from "../planning/deadlineFeasibility.js";
import { resolveMultiStopRoute } from "../planning/multiStopRoute.js";
import { asksForFixedOrder } from "../planning/stopOrder.js";

export const planRouter = express.Router();

const planRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: "Too many planning requests",
    message: "You have made too many planning requests. Wait up to 10 minutes, or enter an address below.",
    retryAfterSeconds: 600,
  },
});

planRouter.use(planRateLimit);

export const PLANNING_DEADLINE_MS = 10000;

export function withDeadline(promise, timeoutMs = PLANNING_DEADLINE_MS) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(
      () => reject(Object.assign(new Error("Planning request deadline exceeded"), { code: "PLANNING_TIMEOUT" })),
      timeoutMs,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

// Turns a Gemini API error into a message for the user; null for any other error.
export function describeModelError(error) {
  if (!Number.isInteger(error?.status)) return null;

  if (error.status !== 429) {
    return {
      status: 502,
      body: {
        error: "AI service error",
        message: `The AI service returned an error (${error.status}). Try again, or enter an address below.`,
      },
    };
  }

  if (/PerDay/i.test(error.message)) {
    return {
      status: 503,
      body: {
        error: "AI service busy",
        message: "The AI service has reached its daily limit. Enter an address below instead.",
      },
    };
  }

  const retryAfterSeconds = Math.ceil(Number(/retry in ([\d.]+)s/i.exec(error.message)?.[1] ?? 60));
  return {
    status: 503,
    body: {
      error: "AI service busy",
      message: `The AI service has reached its per-minute limit. Try again in ${retryAfterSeconds} seconds, or enter an address below.`,
      retryAfterSeconds,
    },
  };
}

export function requestedFeasibilityCalculation(text, constraints = null) {
  if (constraints?.deadlineMinutesFromNow != null || constraints?.stops?.length > 0) {
    return true;
  }

  return /\b(deadline|by|before|within|arrive)\b/i.test(text) ||
    /\bin\s+\d+\s*(?:minutes?|mins?|hours?|hrs?)\b/i.test(text) ||
    /\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(text) ||
    /\b(gas|pharmacy|coffee|stop|stops)\b/i.test(text);
}

const planRequestSchema = z.object({
  text: z.string().trim().min(1),
  origin: z.object({
    latitude: z.number(),
    longitude: z.number(),
  }).optional(),
  // Sent when the user picks one of the options offered by an earlier question.
  destination: z.object({
    name: z.string().trim().min(1).max(200),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    source: z.string().trim().min(1).max(100),
  }).optional(),
});

const constraintsSchema = z.object({
  deadlineMinutesFromNow: z.number().nullable(),
  destination: z.string().trim().min(1).nullable(),
  stops: z.array(z.object({
    type: z.string().trim().min(1),
    priority: z.enum(["must", "prefer"]),
  })),
});

async function extractConstraints(model, text) {
  const response = await model.generate({
    prompt: renderPrompt(EXTRACT_PROMPT_V3, { text }),
  });
  const constraints = constraintsSchema.parse(extractJson(response.text));
  if (!/must|need|required|mandatory/i.test(text)) {
    constraints.stops = constraints.stops.map((stop) => ({ ...stop, priority: "prefer" }));
  }

  const deadlineNote = constraints.deadlineMinutesFromNow !== null &&
    (constraints.deadlineMinutesFromNow < 1 || constraints.deadlineMinutesFromNow > 240)
    ? "Deadline is outside the supported 1–240 minute range and was treated as unknown."
    : null;

  if (deadlineNote) constraints.deadlineMinutesFromNow = null;
  return { ...constraints, note: deadlineNote };
}

export function buildSuccessfulPlanResponse({
  orchestrated,
  constraints,
  feasibility,
  feasibilityUnavailable,
  unknownStops,
  constraintNote,
  geocode,
  route,
  stops = [],
  stopsUnresolvedReason = null,
  stopOrder = null,
  timestamp,
}) {
  return {
    type: orchestrated.type,
    promptVersion: PROMPT_VERSIONS,
    plan: stops.length > 0 && geocode
      ? {
        ...orchestrated.plan,
        steps: [...stops.map((stop) => `Stop at ${stop.name} (${stop.type})`), `Arrive at ${geocode.name}`],
      }
      : orchestrated.plan,
    constraints,
    feasibility,
    feasibilityUnavailable,
    unknownStops,
    constraintNote,
    destination: geocode ? {
      name: geocode.name,
      coordinates: {
        latitude: geocode.latitude,
        longitude: geocode.longitude,
      },
      source: geocode.source,
      timestamp,
    } : null,
    stops: stops.map((stop) => ({ ...stop, timestamp })),
    stopsUnresolvedReason,
    stopOrder,
    route: route ? {
      distanceMeters: route.distanceMeters,
      durationSeconds: route.durationSeconds,
      geometry: route.geometry,
      source: route.source,
      timestamp,
    } : null,
  };
}

planRouter.post("/", async (request, response) => {
  const parsed = planRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ error: "Invalid request", details: parsed.error.issues });
  }

  const startedAt = Date.now();
  try {
    const extractionModel = createGeminiAdapter();
    const orchestrationModel = createGeminiAdapter();
    const registry = createToolRegistry();

    const [constraintsResult, orchestrated] = await withDeadline(
      Promise.all([
        extractConstraints(extractionModel, parsed.data.text).then(
          (constraints) => ({ ok: true, constraints }),
          (error) => ({ ok: false, constraints: null, error }),
        ),
        parsed.data.destination
          ? planChosenDestination({
            destination: parsed.data.destination,
            registry,
            origin: parsed.data.origin,
          })
          : runTripOrchestrator({
            text: parsed.data.text,
            model: orchestrationModel,
            registry,
            origin: parsed.data.origin,
          }),
      ]),
    );

    const constraints = constraintsResult.ok ? constraintsResult.constraints : null;
    const extractionFailed = !constraintsResult.ok;
    // Planning on without the constraints would silently ignore requested stops.
    if (constraintsResult.error?.status === 429 && requestedFeasibilityCalculation(parsed.data.text)) {
      throw constraintsResult.error;
    }

    const geocode = orchestrated.toolResults?.find(({ tool }) => tool === "geocode_place")?.result;
    const directRoute = orchestrated.toolResults?.find(({ tool }) => tool === "compute_route")?.result;
    const timestamp = new Date().toISOString();

    const remainingMs = () => Math.max(0, PLANNING_DEADLINE_MS - (Date.now() - startedAt));

    if (orchestrated.type === "question") {
      let options = orchestrated.options;
      if (!options) {
        // Extraction can invent a destination, so only one the user typed is looked up.
        options = constraints?.destination &&
          parsed.data.text.toLowerCase().includes(constraints.destination.toLowerCase())
          ? await withDeadline(findPlaceOptions({
            text: constraints.destination,
            registry,
            origin: parsed.data.origin,
          }), remainingMs()).catch(() => [])
          : [];
      }
      return response.json({
        type: "question",
        question: orchestrated.question,
        options,
        promptVersion: PROMPT_VERSIONS,
      });
    }

    // Use only the time left in the request budget; if it runs out, the
    // lower-bound check below still gives the user an answer.
    let multiStop = null;
    if (constraints?.stops.length > 0 && geocode && parsed.data.origin) {
      multiStop = await withDeadline(
        resolveMultiStopRoute({
          registry,
          origin: parsed.data.origin,
          destination: geocode,
          stops: constraints.stops,
          keepOrder: asksForFixedOrder(parsed.data.text),
        }),
        remainingMs(),
      ).catch(() => ({
        resolved: false,
        stops: [],
        route: null,
        reason: "Finding the stops took too long.",
      }));
    }
    const route = multiStop?.route ?? directRoute;

    const now = new Date();
    let feasibility = null;
    const requestedFeasibility = requestedFeasibilityCalculation(
      parsed.data.text,
      constraintsResult.ok ? constraintsResult.constraints : null,
    );
    let feasibilityUnavailable = extractionFailed && requestedFeasibility;
    const unknownStops = constraints?.stops
      ?.filter((stop) => !Object.hasOwn({ gas: true, pharmacy: true, coffee: true }, stop.type))
      .map((stop) => stop.type) ?? [];
    if (multiStop?.resolved) {
      feasibilityUnavailable = false;
      if (constraints.deadlineMinutesFromNow) {
        feasibility = checkDeadlineFeasibility({
          now,
          deadline: new Date(now.getTime() + constraints.deadlineMinutesFromNow * 60000),
          routeDurationMinutes: route.durationSeconds / 60,
          stops: constraints.stops,
          bufferMinutes: 5,
        });
        if (!feasibility.feasible && multiStop.suggestDrops) {
          feasibility.alternatives = [];
          feasibility.dropSuggestion = multiStop.suggestDrops({
            availableMinutes: constraints.deadlineMinutesFromNow,
            bufferMinutes: 5,
          });
        }
      }
    } else if (constraints?.stops?.length > 0 && route) {
      feasibility = checkMultiStopLowerBound({
        now,
        deadline: constraints.deadlineMinutesFromNow
          ? new Date(Date.now() + constraints.deadlineMinutesFromNow * 60000)
          : null,
        routeDurationMinutes: route.durationSeconds / 60,
        stops: constraints.stops,
        bufferMinutes: 5,
      });
      feasibilityUnavailable = feasibility.status === "FEASIBILITY_UNAVAILABLE";
    } else if (constraints?.deadlineMinutesFromNow && route && unknownStops.length === 0) {
      const deadline = new Date(now.getTime() + constraints.deadlineMinutesFromNow * 60000);
      feasibility = checkDeadlineFeasibility({
        now,
        deadline,
        routeDurationMinutes: route.durationSeconds / 60,
        stops: constraints.stops,
        bufferMinutes: 5,
      });
    } else if (requestedFeasibility && constraints && (!constraints.deadlineMinutesFromNow || !route || unknownStops.length > 0)) {
      feasibilityUnavailable = true;
    }

    return response.json(buildSuccessfulPlanResponse({
      orchestrated,
      constraints,
      feasibility,
      feasibilityUnavailable,
      unknownStops,
      constraintNote: constraints?.note ?? null,
      geocode,
      route,
      stops: multiStop?.stops,
      stopsUnresolvedReason: multiStop?.reason,
      stopOrder: multiStop?.stopOrder,
      timestamp,
    }));
  } catch (error) {
    if (error?.code === "PLANNING_TIMEOUT") {
      return response.status(504).json({
        error: "Planning timeout",
        message: `Planning took longer than ${PLANNING_DEADLINE_MS / 1000} seconds. Try again, or enter an address below.`,
      });
    }
    const modelError = describeModelError(error);
    if (modelError) return response.status(modelError.status).json(modelError.body);
    return response.status(502).json({
      error: "Planning failed",
      message: error instanceof Error ? error.message : "Unknown planning error",
    });
  }
});

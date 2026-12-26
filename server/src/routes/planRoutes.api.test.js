import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mockMapsAdapter } from "../maps/mock.js";

process.env.MAPS_PROVIDER = "mock";
process.env.GEMINI_API_KEY = "test-api-key";

const nativeFetch = globalThis.fetch;
let app;
let server;
let baseUrl;

const plannerCalls = new Map();

function geminiResponse(text) {
  return new Response(JSON.stringify({
    candidates: [{
      content: {
        role: "model",
        parts: [{ text }],
      },
    }],
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeAll(async () => {
  ({ app } = await import("../app.js"));

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) {
      return nativeFetch(input, init);
    }

    let requestBody = init?.body;
    if (!requestBody && input instanceof Request) {
      requestBody = await input.clone().text();
    }
    let body = null;
    try {
      body = requestBody ? JSON.parse(requestBody) : null;
    } catch {
      body = null;
    }
    const contents = body?.contents ?? body?.prompt ?? "";
    const promptValue = typeof contents === "string"
      ? contents
      : JSON.stringify(contents);
    const prompt = promptValue
      .replaceAll("\\n", "\n")
      .replaceAll('\\"', '"');
    if (prompt.includes("Extract trip constraints as one JSON object only.")) {
      if (/20 minutes/i.test(prompt)) {
        return geminiResponse(JSON.stringify({
          deadlineMinutesFromNow: 20,
          destination: "Avalon Mall",
          stops: [
            { type: "gas", priority: "prefer" },
            { type: "pharmacy", priority: "prefer" },
          ],
        }));
      }
      return geminiResponse(JSON.stringify({
        deadlineMinutesFromNow: null,
        destination: null,
        stops: [],
      }));
    }

    if (/busy limit/i.test(prompt)) {
      return new Response('{"error":{"code":429,"message":"Please retry in 12.1s."}}', { status: 429 });
    }

    const requestMatch = prompt.match(/User request: (.+?)(?:\n|$)/);
    const request = requestMatch?.[1] ?? "";
    const callNumber = plannerCalls.get(request) ?? 0;
    plannerCalls.set(request, callNumber + 1);

    if (/the mall/i.test(request)) {
      return geminiResponse(JSON.stringify({
        type: "tool_call",
        tool: "geocode_place",
        arguments: { text: "the mall" },
      }));
    }
    if (callNumber === 0) {
      return geminiResponse(JSON.stringify({
        type: "tool_call",
        tool: "geocode_place",
        arguments: { text: "Avalon Mall" },
      }));
    }
    if (callNumber === 1) {
      return geminiResponse(JSON.stringify({
        type: "tool_call",
        tool: "compute_route",
        arguments: {
          coordinates: [
            [-52.754352, 47.561377],
            [-52.7126, 47.5605],
          ],
          profile: "driving-car",
        },
      }));
    }
    return geminiResponse(JSON.stringify({
      type: "plan",
      plan: {
        summary: "Travel to Avalon Mall",
        steps: ["Travel to Avalon Mall"],
      },
    }));
  };

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  globalThis.fetch = nativeFetch;
  await new Promise((resolve, reject) => {
    server?.close((error) => error ? reject(error) : resolve());
  });
});

async function postPlan(text, origin, destination) {
  const response = await nativeFetch(`${baseUrl}/api/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, origin, destination }),
  });
  const body = await response.json();
  return { status: response.status, body };
}

describe("POST /api/plan API", () => {
  it("plans a clear destination and returns a route", async () => {
    const { status, body } = await postPlan("Take me to Avalon Mall");

    expect(status).toBe(200);
    expect(body.type).toBe("plan");
    expect(body.route).toBeTruthy();
    expect(body.promptVersion).toEqual({
      planner: "planner.v3",
      extraction: "extract.v3",
    });
  });

  it("asks for clarification for the mall", async () => {
    const { status, body } = await postPlan("the mall");

    expect(status).toBe(200);
    expect(body.type).toBe("question");
    expect(body.question).toMatch(/mall/i);
    expect(body.promptVersion).toEqual({
      planner: "planner.v3",
      extraction: "extract.v3",
    });
  });

  it("returns a lower-bound result for a 20-minute stops request", async () => {
    const { status, body } = await postPlan(
      "Take me to Avalon Mall within 20 minutes and stop for gas and pharmacy",
    );

    expect(status).toBe(200);
    expect(body.type).toBe("plan");
    expect(body.feasibility.status).toBe("REQUESTED_ITINERARY_EXCEEDS_LOWER_BOUND");
  });

  it("reports the AI quota limit clearly instead of a generic failure", async () => {
    const { status, body } = await postPlan("Take me to Avalon Mall, busy limit");

    expect(status).toBe(503);
    expect(body.message).toMatch(/per-minute limit.*13 seconds/);
  });

  describe("with an origin", () => {
    const origin = { latitude: 47.5615, longitude: -52.7126 };

    it("resolves the stops, routes through them and gives a definite answer", async () => {
      const { body } = await postPlan("Get gas and pharmacy, then Avalon Mall in 20 minutes", origin);

      expect(body.stops.map(({ name, type }) => [name, type])).toEqual([
        ["Simulated gas", "gas"], ["Simulated pharmacy", "pharmacy"],
      ]);
      expect(body.stops.every(({ source }) => source === "Simulated")).toBe(true);
      expect(body.route.source).toContain("Simulated");
      expect(body.route.geometry.coordinates).toEqual([
        [origin.longitude, origin.latitude],
        ...body.stops.map(({ coordinates }) => [coordinates.longitude, coordinates.latitude]),
        [body.destination.coordinates.longitude, body.destination.coordinates.latitude],
      ]);
      expect(body.feasibility.feasible).toBe(false);
      expect(body.feasibility.totalMinutes).toBeCloseTo(body.route.durationSeconds / 60 + 20);
      expect(body.feasibility.minutesOver).toBeGreaterThan(0);
      expect(body.stopsUnresolvedReason).toBeNull();
      expect(body.stopOrder.reason).toBe("Kept the order you asked for.");
      expect(body.feasibility.alternatives).toEqual([]);
      expect(body.feasibility.dropSuggestion.message).toMatch(/^Drop pharmacy to arrive with \d+ min to spare\.$/);
    });

    it("plans to a chosen place and keeps the requested stops and deadline", async () => {
      const geocode = vi.spyOn(mockMapsAdapter, "geocodePlace");
      const { body } = await postPlan("Gas and pharmacy, then the mall in 20 minutes", origin, {
        name: "Chosen Mall", latitude: 47.57, longitude: -52.75, source: "Test source",
      });

      expect(geocode).not.toHaveBeenCalled();
      geocode.mockRestore();
      expect(body.destination).toMatchObject({ name: "Chosen Mall", source: "Test source" });
      expect(body.stops.map(({ type }) => type)).toEqual(["gas", "pharmacy"]);
      expect(body.constraints.deadlineMinutesFromNow).toBe(20);
    });

    it("rejects a chosen place with impossible coordinates", async () => {
      const { status } = await postPlan("Go", origin, { name: "X", latitude: 947, longitude: 0, source: "Test" });
      expect(status).toBe(400);
    });

    it("falls back to the lower bound when a stop cannot be resolved", async () => {
      const search = vi.spyOn(mockMapsAdapter, "searchNearbyPlaces").mockRejectedValue(new Error("down"));
      const { body } = await postPlan("Gas and pharmacy, then to Avalon Mall in 20 minutes", origin);
      search.mockRestore();

      expect(body.stops).toEqual([]);
      expect(body.stopsUnresolvedReason).toContain("unavailable");
      expect(body.route.geometry.coordinates).toHaveLength(2);
      expect(body.feasibility.status).toBe("REQUESTED_ITINERARY_EXCEEDS_LOWER_BOUND");
    });
  });
});

import { describe, expect, it } from "vitest";
import { runTripOrchestrator } from "./orchestrator.js";
import { createToolRegistry } from "./tools/index.js";
import { mockMapsAdapter } from "../maps/mock.js";

function fakeModel(responses) {
  let index = 0;
  return {
    async generate() {
      const response = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return { text: typeof response === "string" ? response : JSON.stringify(response) };
    },
  };
}

describe("trip orchestrator", () => {
  const registry = createToolRegistry({ mapsAdapter: mockMapsAdapter });

  it("executes a tool call and feeds the result back to the model", async () => {
    const model = fakeModel([
      {
        type: "tool_call",
        tool: "geocode_place",
        arguments: { text: "Avalon Mall" },
      },
      {
        type: "plan",
        plan: { summary: "Go to Avalon Mall", steps: ["Avalon Mall"] },
      },
    ]);

    const result = await runTripOrchestrator({
      text: "Take me to Avalon Mall",
      model,
      registry,
    });

    expect(result.type).toBe("plan");
    expect(result.plan.summary).toBe("Go to Avalon Mall");
  });

  it("returns clarification instead of geocoding an ambiguous place", async () => {
    const model = fakeModel([
      {
        type: "tool_call",
        tool: "geocode_place",
        arguments: { text: "the mall" },
      },
    ]);

    const result = await runTripOrchestrator({
      text: "Take me to the mall",
      model,
      registry,
    });

    expect(result.type).toBe("question");
    expect(result.question).toContain("Which mall");
  });

  it("rejects disallowed tools", async () => {
    const model = fakeModel([
      {
        type: "tool_call",
        tool: "delete_trip",
        arguments: {},
      },
    ]);

    await expect(
      runTripOrchestrator({ text: "Delete my trip", model, registry }),
    ).rejects.toThrow('Tool "delete_trip" is not allowed');
  });

  it("returns malformed model output for another model turn", async () => {
    const model = fakeModel([
      "not json",
      {
        type: "question",
        question: "Which destination do you mean?",
      },
    ]);

    const result = await runTripOrchestrator({
      text: "Take me somewhere",
      model,
      registry,
    });

    expect(result.type).toBe("question");
  });

  it("does not accept a plan before any tool succeeds", async () => {
    const model = fakeModel([
      {
        type: "plan",
        plan: { summary: "Unverified plan", steps: [] },
      },
      {
        type: "tool_call",
        tool: "geocode_place",
        arguments: { text: "Avalon Mall" },
      },
      {
        type: "plan",
        plan: { summary: "Verified plan", steps: ["Avalon Mall"] },
      },
    ]);

    const result = await runTripOrchestrator({
      text: "Take me to Avalon Mall",
      model,
      registry,
    });

    expect(result.plan.summary).toBe("Verified plan");
  });

  it("rejects a plan unsupported by successful destination evidence", async () => {
    const model = fakeModel([
      {
        type: "tool_call",
        tool: "geocode_place",
        arguments: { text: "Avalon Mall" },
      },
      {
        type: "plan",
        plan: { summary: "Go to Paris", steps: ["Paris"] },
      },
    ]);

    await expect(
      runTripOrchestrator({ text: "Take me to Avalon Mall", model, registry }),
    ).rejects.toThrow("Orchestrator stopped");
  });

  it("rejects incomplete tool results before unlocking a plan", async () => {
    const incompleteRegistry = createToolRegistry({
      mapsAdapter: {
        ...mockMapsAdapter,
        geocodePlace: async () => ({ source: "Simulated", name: "Avalon Mall" }),
      },
    });
    const model = fakeModel([
      { type: "tool_call", tool: "geocode_place", arguments: { text: "Avalon Mall" } },
      { type: "plan", plan: { summary: "Go to Avalon Mall", steps: ["Avalon Mall"] } },
    ]);

    await expect(
      runTripOrchestrator({ text: "Take me to Avalon Mall", model, registry: incompleteRegistry }),
    ).rejects.toThrow(/Invalid result|Orchestrator stopped|failed after/);
  });

  it("accepts a plan supported by nearby-place search evidence", async () => {
    const model = fakeModel([
      {
        type: "tool_call",
        tool: "search_nearby_places",
        arguments: { latitude: 47.5605, longitude: -52.7126, category: "gas" },
      },
      {
        type: "plan",
        plan: { summary: "Visit Simulated gas", steps: ["Simulated gas"] },
      },
    ]);

    const result = await runTripOrchestrator({
      text: "Find a gas station",
      model,
      registry,
    });

    expect(result.type).toBe("plan");
  });

  it("does not add route geometry coordinates to model transcripts", async () => {
    const prompts = [];
    const geometryCoordinates = [[-52.7126, 47.5605], [-52.71, 47.56]];
    const compactRegistry = createToolRegistry({
      mapsAdapter: {
        ...mockMapsAdapter,
        computeRoute: async () => ({
          source: "HeiGIT OpenRouteService",
          distanceMeters: 1234,
          durationSeconds: 567,
          geometry: { type: "LineString", coordinates: geometryCoordinates },
        }),
      },
    });
    const model = {
      async generate({ prompt }) {
        prompts.push(prompt);
        if (prompts.length === 1) {
          return {
            text: JSON.stringify({
              type: "tool_call",
              tool: "geocode_place",
              arguments: { text: "Avalon Mall" },
            }),
          };
        }
        return {
          text: JSON.stringify({
            type: "plan",
            plan: { summary: "Go to Avalon Mall", steps: ["Avalon Mall"] },
          }),
        };
      },
    };

    await runTripOrchestrator({
      text: "Take me to Avalon Mall",
      model,
      registry: compactRegistry,
      origin: { latitude: 47.5605, longitude: -52.7126 },
    });

    expect(prompts.join("\n")).not.toContain("geometry");
    expect(prompts.join("\n")).not.toContain(JSON.stringify(geometryCoordinates));
  });
});

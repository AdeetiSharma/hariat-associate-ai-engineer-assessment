import { describe, expect, it, vi } from "vitest";
import { findPlaceOptions, planChosenDestination, runTripOrchestrator } from "./orchestrator.js";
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
    const calls = [
      { tool: "geocode_place", arguments: { text: "Avalon Mall" } },
      { tool: "compute_route", arguments: { coordinates: geometryCoordinates } },
    ];
    const model = {
      async generate({ prompt }) {
        prompts.push(prompt);
        const call = calls[prompts.length - 1];
        if (call) return { text: JSON.stringify({ type: "tool_call", ...call }) };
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
    });

    expect(prompts.at(-1)).toContain('"pointCount":2');
    expect(prompts.join("\n")).not.toContain("geometry");
    expect(prompts.join("\n")).not.toContain(JSON.stringify(geometryCoordinates));
  });

  it.each(["tool_call: ", "tool call: ", "```json\n"])("reads a reply that starts with %j", async (prefix) => {
    const generate = vi.fn(async () => ({
      text: `${prefix}{"type":"question","question":"Which destination?"}`,
    }));

    const result = await runTripOrchestrator({ text: "Go somewhere", model: { generate }, registry });

    expect(result.question).toBe("Which destination?");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("uses one model call when the origin is known", async () => {
    const generate = vi.fn(async () => ({
      text: JSON.stringify({ type: "tool_call", tool: "geocode_place", arguments: { text: "Avalon Mall" } }),
    }));

    const result = await runTripOrchestrator({
      text: "Take me to Avalon Mall", model: { generate }, registry, origin: { latitude: 47.5615, longitude: -52.7126 },
    });

    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.plan.summary).toBe("Travel to Avalon Mall, NL, Canada");
    expect(result.toolResults.map(({ tool }) => tool)).toEqual(["geocode_place", "compute_route"]);
  });

  it("asks instead of retrying when the place does not exist", async () => {
    const generate = vi.fn(async () => ({
      text: JSON.stringify({ type: "tool_call", tool: "geocode_place", arguments: { text: "Nowhere Hall" } }),
    }));

    const result = await runTripOrchestrator({ text: "Take me to Nowhere Hall", model: { generate }, registry });

    expect(result.type).toBe("question");
    expect(result.question).toContain("Nowhere Hall");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  describe("geocoding safeguards", () => {
    const origin = { latitude: 47.5615, longitude: -52.7126 };
    const avalon = { name: "Avalon Mall, NL, Canada", latitude: 47.561377, longitude: -52.754352, providerPlaceId: null };
    const toronto = { name: "Pharmacy Place, Toronto, ON, Canada", latitude: 43.7, longitude: -79.3, providerPlaceId: null };
    const geocodeCall = (text) => ({ type: "tool_call", tool: "geocode_place", arguments: { text } });
    const avalonPlan = { type: "plan", plan: { summary: "Go to Avalon Mall", steps: ["Avalon Mall"] } };

    function setup(geocodeResult) {
      const geocodePlace = vi.fn(async () => ({ source: "Test", ...geocodeResult }));
      const computeRoute = vi.fn(mockMapsAdapter.computeRoute);
      return {
        geocodePlace,
        computeRoute,
        registry: createToolRegistry({ mapsAdapter: { ...mockMapsAdapter, geocodePlace, computeRoute } }),
      };
    }

    it("asks instead of routing to a destination more than 100 km away", async () => {
      const { registry, computeRoute } = setup(toronto);
      const result = await runTripOrchestrator({
        text: "Take me to Pharmacy Place", model: fakeModel([geocodeCall("Pharmacy Place")]), registry, origin,
      });

      expect(result).toEqual({
        type: "question",
        question: "I found Pharmacy Place, Toronto, ON, Canada, which is far away. Did you mean somewhere near you?",
        options: [],
      });
      expect(computeRoute).not.toHaveBeenCalled();
    });

    it.each([
      ["just under", 0.89, "plan"],
      ["just over", 0.91, "question"],
    ])("applies the 100 km limit %s the boundary", async (_label, latitudeOffset, expected) => {
      const { registry } = setup({ ...avalon, longitude: origin.longitude, latitude: origin.latitude + latitudeOffset });
      const result = await runTripOrchestrator({
        text: "Take me to Avalon Mall", model: fakeModel([geocodeCall("Avalon Mall"), avalonPlan]), registry, origin,
      });

      expect(result.type).toBe(expected);
    });

    it("lists only nearby candidates when there is no exact match", async () => {
      const { registry, computeRoute } = setup({ candidates: [toronto, avalon] });
      const result = await runTripOrchestrator({
        text: "Take me to Avalon", model: fakeModel([geocodeCall("Avalon")]), registry, origin,
      });

      expect(result.type).toBe("question");
      expect(result.options).toEqual([{ ...avalon, source: "Test" }]);
      expect(computeRoute).not.toHaveBeenCalled();
    });

    it("offers real nearby places for a vague destination, but not for a stop category", async () => {
      const { registry, geocodePlace } = setup({ candidates: [toronto, avalon] });

      expect(await findPlaceOptions({ text: "the mall", registry, origin })).toEqual([{ ...avalon, source: "Test" }]);
      expect(geocodePlace).toHaveBeenCalledWith("mall");
      expect(await findPlaceOptions({ text: "a pharmacy", registry, origin })).toEqual([]);
      expect(geocodePlace).toHaveBeenCalledTimes(1);
    });

    it("plans to a place the user picked without geocoding it again", async () => {
      const { registry, geocodePlace, computeRoute } = setup(avalon);
      const result = await planChosenDestination({ destination: { ...avalon, source: "Test" }, registry, origin });

      expect(result.plan.summary).toBe("Travel to Avalon Mall, NL, Canada");
      expect(geocodePlace).not.toHaveBeenCalled();
      expect(computeRoute.mock.calls[0][0].coordinates).toEqual([
        [origin.longitude, origin.latitude],
        [avalon.longitude, avalon.latitude],
      ]);
    });

    it("says the result is far away when every candidate is distant", async () => {
      const { registry } = setup({ candidates: [toronto] });
      const result = await runTripOrchestrator({
        text: "Take me to Pharmacy", model: fakeModel([geocodeCall("Pharmacy Pl")]), registry, origin,
      });

      expect(result.question).toMatch(/Pharmacy Place, Toronto.*far away/);
    });

    it("rejects stop categories and continues to the destination", async () => {
      const { registry, geocodePlace } = setup(avalon);
      const result = await runTripOrchestrator({
        text: "Visit gas and pharmacy, and arrive at Avalon Mall",
        model: fakeModel([geocodeCall("gas"), geocodeCall("pharmacy"), geocodeCall("Avalon Mall"), avalonPlan]),
        registry,
        origin,
      });

      expect(result.type).toBe("plan");
      expect(geocodePlace.mock.calls).toEqual([["Avalon Mall"]]);
    });

    it("asks for a destination when the model only proposes stop categories", async () => {
      const { registry, geocodePlace } = setup(avalon);
      const result = await runTripOrchestrator({
        text: "Take me to a pharmacy", model: fakeModel([geocodeCall("pharmacy")]), registry, origin,
      });

      expect(result.type).toBe("question");
      expect(geocodePlace).not.toHaveBeenCalled();
    });
  });
});

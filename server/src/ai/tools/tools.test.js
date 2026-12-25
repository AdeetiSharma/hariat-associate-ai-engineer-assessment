import { describe, expect, it } from "vitest";
import { mockMapsAdapter } from "../../maps/mock.js";
import { createToolRegistry, TOOL_ALLOW_LIST } from "./index.js";

describe("AI tool registry", () => {
  const registry = createToolRegistry({ mapsAdapter: mockMapsAdapter });

  it("executes geocode_place with mock maps", async () => {
    const result = await registry.execute("geocode_place", { text: "Avalon Mall" });

    expect(result.name).toBe("Avalon Mall, NL, Canada");
    expect(result.source).toContain("Simulated");
  });

  it("executes compute_route with mock maps", async () => {
    const result = await registry.execute("compute_route", {
      coordinates: [
        [-52.754352, 47.561377],
        [-52.7126, 47.5605],
      ],
      profile: "driving-car",
    });

    expect(result.distanceMeters).toBe(3859.8);
    expect(result.durationSeconds).toBe(384.7);
  });

  it("rejects tools outside the allow-list", () => {
    expect(TOOL_ALLOW_LIST.has("delete_trip")).toBe(false);
    expect(() => registry.get("delete_trip")).toThrow('Tool "delete_trip" is not allowed');
  });

  it("keeps the duration matrix out of the model's reach and validates it", async () => {
    expect(() => registry.get("compute_duration_matrix")).toThrow("is not allowed");
    expect(await registry.computeDurationMatrix([[-52.71, 47.56], [-52.72, 47.56]])).toHaveLength(2);

    const broken = createToolRegistry({
      mapsAdapter: { ...mockMapsAdapter, computeDurationMatrix: async () => [[0]] },
    });
    await expect(broken.computeDurationMatrix([[-52.71, 47.56], [-52.72, 47.56]])).rejects.toThrow();
  });

  it("rejects invalid tool arguments", async () => {
    await expect(
      registry.execute("geocode_place", { text: "" }),
    ).rejects.toThrow('Invalid arguments for "geocode_place"');
  });

  it("executes simulated nearby-place search", async () => {
    const result = await registry.execute("search_nearby_places", {
      latitude: 47.5605,
      longitude: -52.7126,
      category: "gas",
      radiusMeters: 5000,
    });

    expect(result.source).toContain("Simulated");
    expect(result.places).toHaveLength(1);
  });

  it.each(["gas", "Pharmacy", "the nearest coffee shop", "gas station near me", "gas, pharmacy and coffee"])(
    "rejects the stop category %j in geocode_place",
    async (text) => {
      await expect(registry.execute("geocode_place", { text })).rejects.toThrow(
        'Invalid arguments for "geocode_place"',
      );
    },
  );

  it.each(["Metro Pharmacy", "Pharmacy Place", "Avalon Mall", "Jumping Bean Coffee"])(
    "allows the specific place %j in geocode_place",
    (text) => {
      expect(registry.get("geocode_place").argumentsSchema.safeParse({ text }).success).toBe(true);
    },
  );
});

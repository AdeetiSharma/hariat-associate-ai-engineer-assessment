import { describe, expect, it } from "vitest";
import { mockMapsAdapter } from "./mock.js";

describe("mock maps adapter", () => {
  it("returns an explicitly simulated geocode result", async () => {
    const result = await mockMapsAdapter.geocodePlace("Avalon Mall");

    expect(result.source).toBe("Simulated");
    expect(result.name).toContain("Avalon Mall");
  });

  it("returns a deterministic route for at least two coordinates", async () => {
    const coordinates = [
      [47.5605, -52.7126],
      [47.5705, -52.7226],
    ];

    const route = await mockMapsAdapter.computeRoute({ coordinates });

    expect(route.source).toBe("Simulated");
    expect(route.distanceMeters).toBe(1000);
    expect(route.durationSeconds).toBe(300);
    expect(route.geometry.coordinates).toEqual(coordinates);
  });

  it("rejects routes with fewer than two coordinates", async () => {
    await expect(
      mockMapsAdapter.computeRoute({ coordinates: [[47.5605, -52.7126]] }),
    ).rejects.toThrow("at least two coordinates");
  });
});

import { describe, expect, it } from "vitest";
import { mockMapsAdapter } from "./mock.js";

describe("mock maps adapter", () => {
  it("returns an explicitly simulated geocode result", async () => {
    const result = await mockMapsAdapter.geocodePlace("Avalon Mall");

    expect(result.source).toContain("Simulated");
    expect(result.name).toContain("Avalon Mall");
  });

  it("returns NOT_FOUND for an unknown destination", async () => {
    await expect(mockMapsAdapter.geocodePlace("Unknown Nowhere"))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns a recorded fixture route for at least two coordinates", async () => {
    const coordinates = [
      [-52.754352, 47.561377],
      [-52.7126, 47.5605],
    ];

    const route = await mockMapsAdapter.computeRoute({ coordinates });

    expect(route.source).toContain("Avalon fixture replay");
    expect(route.distanceMeters).toBe(3859.8);
    expect(route.durationSeconds).toBe(384.7);
    expect(route.geometry.type).toBe("LineString");
  });

  it("rejects routes with fewer than two coordinates", async () => {
    await expect(
      mockMapsAdapter.computeRoute({ coordinates: [[47.5605, -52.7126]] }),
    ).rejects.toThrow("at least two coordinates");
  });
});

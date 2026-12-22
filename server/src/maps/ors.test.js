import { afterEach, describe, expect, it, vi } from "vitest";
import { orsMapsAdapter } from "./ors.js";

describe("ORS maps adapter", () => {
  const originalApiKey = process.env.ORS_API_KEY;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalApiKey === undefined) delete process.env.ORS_API_KEY;
    else process.env.ORS_API_KEY = originalApiKey;
  });

  it("converts a GeoJSON directions response to the adapter DTO", async () => {
    process.env.ORS_API_KEY = "test-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] },
            properties: {
              summary: { distance: 1234, duration: 567 },
            },
          },
        ],
      }),
    });

    const route = await orsMapsAdapter.computeRoute({
      coordinates: [[1, 2], [3, 4]],
    });

    expect(route).toMatchObject({
      source: "HeiGIT OpenRouteService",
      distanceMeters: 1234,
      durationSeconds: 567,
      geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] },
    });
  });
});

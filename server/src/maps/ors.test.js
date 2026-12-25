import { afterEach, describe, expect, it, vi } from "vitest";
import { orsMapsAdapter } from "./ors.js";

describe("ORS maps adapter", () => {
  const originalApiKey = process.env.ORS_API_KEY;
  const originalFocusLat = process.env.MAPS_FOCUS_LAT;
  const originalFocusLon = process.env.MAPS_FOCUS_LON;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalApiKey === undefined) delete process.env.ORS_API_KEY;
    else process.env.ORS_API_KEY = originalApiKey;
    if (originalFocusLat === undefined) delete process.env.MAPS_FOCUS_LAT;
    else process.env.MAPS_FOCUS_LAT = originalFocusLat;
    if (originalFocusLon === undefined) delete process.env.MAPS_FOCUS_LON;
    else process.env.MAPS_FOCUS_LON = originalFocusLon;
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

  it("always scopes geocoding to Canada and uses the configured focus point", async () => {
    process.env.ORS_API_KEY = "test-key";
    process.env.MAPS_FOCUS_LAT = "48.1";
    process.env.MAPS_FOCUS_LON = "-53.2";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{
          geometry: { coordinates: [-52.7126, 47.5605] },
          properties: { label: "Avalon Mall", gid: "test-place" },
        }],
      }),
    });

    await orsMapsAdapter.geocodePlace("Avalon Mall");

    const url = new URL(fetchSpy.mock.calls[0][0].toString());
    expect(url.searchParams.get("boundary.country")).toBe("CAN");
    expect(url.searchParams.get("focus.point.lat")).toBe("48.1");
    expect(url.searchParams.get("focus.point.lon")).toBe("-53.2");
  });

  it("adds the Newfoundland context to Avalon Mall geocoding", async () => {
    process.env.ORS_API_KEY = "test-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{
          geometry: { coordinates: [-52.7126, 47.5605] },
          properties: { label: "Avalon Mall", gid: "test-place" },
        }],
      }),
    });

    await orsMapsAdapter.geocodePlace("Avalon Mall");

    const url = new URL(fetchSpy.mock.calls[0][0].toString());
    expect(url.searchParams.get("text")).toBe(
      "Avalon Mall, St. John's, Newfoundland and Labrador, Canada",
    );
  });

  it("prefers an exact Avalon Mall candidate instead of the first street match", async () => {
    process.env.ORS_API_KEY = "test-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [-52.722567, 47.566972] },
            properties: { name: "Avalon Street", label: "Avalon Street, NL, Canada" },
          },
          {
            geometry: { coordinates: [-52.754352, 47.561377] },
            properties: { name: "Avalon Mall", label: "Avalon Mall, NL, Canada" },
          },
        ],
      }),
    });

    const place = await orsMapsAdapter.geocodePlace("Avalon Mall");

    expect(place).toMatchObject({
      name: "Avalon Mall, NL, Canada",
      latitude: 47.561377,
      longitude: -52.754352,
    });
  });

  function mockFeatures(...names) {
    process.env.ORS_API_KEY = "test-key";
    return vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: names.map((name, index) => ({
          geometry: { coordinates: [-52.7 - index / 100, 47.5] },
          properties: { name, label: `${name}, NL, Canada`, gid: `place-${index}` },
        })),
      }),
    });
  }

  it("requests up to 10 candidates", async () => {
    const fetchSpy = mockFeatures("Avalon Mall");
    await orsMapsAdapter.geocodePlace("Avalon Mall");

    expect(new URL(fetchSpy.mock.calls[0][0].toString()).searchParams.get("size")).toBe("10");
  });

  it("returns all candidates instead of the first result when nothing matches exactly", async () => {
    mockFeatures("Memorial University Sign", "Memorial University of Newfoundland and Labrador");
    const result = await orsMapsAdapter.geocodePlace("Memorial University");

    expect(result).not.toHaveProperty("name");
    expect(result.candidates.map(({ name }) => name)).toEqual([
      "Memorial University Sign, NL, Canada",
      "Memorial University of Newfoundland and Labrador, NL, Canada",
    ]);
  });

  it.each(["Avalon Mall, St. John's", "avalon mall, NL, Canada", "Avalon Mall, St. John’s, Newfoundland and Labrador"])(
    "treats the local qualifier in %j as an exact match",
    async (text) => {
      mockFeatures("Avalon Street", "Avalon Mall");
      expect((await orsMapsAdapter.geocodePlace(text)).name).toBe("Avalon Mall, NL, Canada");
    },
  );

  it("does not match a local place when another city was requested", async () => {
    mockFeatures("Avalon Mall");
    expect((await orsMapsAdapter.geocodePlace("Avalon Mall, Toronto")).candidates).toHaveLength(1);
  });
});

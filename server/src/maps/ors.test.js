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
    mockFeatures("Avalon Street", "Avalon Terrace");
    const result = await orsMapsAdapter.geocodePlace("Avalon");

    expect(result).not.toHaveProperty("name");
    expect(result.candidates.map(({ name }) => name)).toEqual([
      "Avalon Street, NL, Canada",
      "Avalon Terrace, NL, Canada",
    ]);
  });

  it.each(["Avalon Mall, St. John's", "avalon mall, NL, Canada", "Avalon Mall, St. John’s, Newfoundland and Labrador", "Avalon Mall, St. John's NL A1B 1W3"])(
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

  it("uses the requested city to choose between places with the same name", async () => {
    process.env.ORS_API_KEY = "test-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          { geometry: { coordinates: [-52.7, 47.5] }, properties: { name: "City Hall", label: "City Hall, NL, Canada" } },
          { geometry: { coordinates: [-79.38, 43.65] }, properties: { name: "City Hall", label: "City Hall, Toronto, ON, Canada" } },
        ],
      }),
    });

    expect((await orsMapsAdapter.geocodePlace("City Hall, Toronto, ON M5H 2N2")).name)
      .toBe("City Hall, Toronto, ON, Canada");
  });

  it("does not treat a street number before a comma as the place name", async () => {
    mockFeatures("100 Elizabeth Avenue");
    expect((await orsMapsAdapter.geocodePlace("100, Elizabeth Avenue")).candidates).toHaveLength(1);
  });

  it("lists places with the same name once", async () => {
    mockFeatures("Avalon Street", "Avalon Terrace", "Avalon Street");
    const { candidates } = await orsMapsAdapter.geocodePlace("Avalon");
    expect(candidates.map(({ providerPlaceId }) => providerPlaceId)).toEqual(["place-0", "place-1"]);
  });

  it("autocompletes within Canada around the focus point, with at most 5 distinct places", async () => {
    const fetchSpy = mockFeatures("Avalon Mall", "Avalon Mall", "Avalon Ford", "Avalon Street", "Avalon Place", "Avalon Hall", "Avalon Inn");

    const { source, places } = await orsMapsAdapter.autocompletePlaces("ava");

    const url = new URL(fetchSpy.mock.calls[0][0].toString());
    expect(url.pathname).toBe("/pelias/v1/autocomplete");
    expect(url.searchParams.get("text")).toBe("ava");
    expect(url.searchParams.get("boundary.country")).toBe("CAN");
    expect(url.searchParams.get("focus.point.lat")).toBe("47.5615");
    expect(source).toBe("HeiGIT OpenRouteService");
    expect(places.map(({ name }) => name)).toEqual(
      ["Avalon Mall", "Avalon Ford", "Avalon Street", "Avalon Place", "Avalon Hall"].map((name) => `${name}, NL, Canada`),
    );
  });

  it("searches HeiGIT POIs by category and converts them to places", async () => {
    process.env.ORS_API_KEY = "test-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          { geometry: { coordinates: [-52.7129, 47.5587] }, properties: { osm_id: 1, osm_type: 2, osm_tags: { name: "Irving" } } },
          { geometry: { coordinates: [-52.72, 47.56] }, properties: { osm_id: 2, osm_type: 1 } },
        ],
      }),
    });

    const result = await orsMapsAdapter.searchNearbyPlaces({
      latitude: 47.5615, longitude: -52.7126, category: "gas", radiusMeters: 5000,
    });

    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/openpoiservice\/v0\/pois$/);
    expect(JSON.parse(options.body)).toMatchObject({
      geometry: { geojson: { coordinates: [-52.7126, 47.5615] }, buffer: 2000 },
      filters: { category_ids: [596] },
      limit: 5,
    });
    expect(result).toEqual({
      source: "HeiGIT OpenPOIService",
      places: [
        { name: "Irving", latitude: 47.5587, longitude: -52.7129, providerPlaceId: "osm:2:1" },
        { name: "Unnamed gas stop", latitude: 47.56, longitude: -52.72, providerPlaceId: "osm:1:2" },
      ],
    });
  });

  it("reports nearby-search failures and unsupported categories", async () => {
    process.env.ORS_API_KEY = "test-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 404 });
    const near = { latitude: 47.5615, longitude: -52.7126 };

    await expect(orsMapsAdapter.searchNearbyPlaces({ ...near, category: "museum" })).rejects.toThrow("museum");
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(orsMapsAdapter.searchNearbyPlaces({ ...near, category: "gas" })).rejects.toThrow("(404)");
  });

  it("accepts a single whole-word prefix match", async () => {
    mockFeatures("Memorial Universityville", "University Centre", "Memorial University of Newfoundland and Labrador");
    expect((await orsMapsAdapter.geocodePlace("memorial university")).name)
      .toBe("Memorial University of Newfoundland and Labrador, NL, Canada");
  });

  it("prefers an exact match over prefix matches", async () => {
    mockFeatures("Avalon Mall Parking Lot", "Avalon Mall");
    expect((await orsMapsAdapter.geocodePlace("Avalon Mall")).name).toBe("Avalon Mall, NL, Canada");
  });

  it("returns only the prefix matches when there are several", async () => {
    mockFeatures("Memorial University Sign", "University Centre", "Memorial University of Newfoundland and Labrador");
    const result = await orsMapsAdapter.geocodePlace("Memorial University");

    expect(result.candidates.map(({ name }) => name)).toEqual([
      "Memorial University Sign, NL, Canada",
      "Memorial University of Newfoundland and Labrador, NL, Canada",
    ]);
  });

  it("picks the nearest exact match when several cities share the name", async () => {
    process.env.ORS_API_KEY = "test-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          { geometry: { coordinates: [-119.39573, 49.940944] }, properties: { name: "University Centre", label: "University Centre, Kelowna, BC, Canada" } },
          { geometry: { coordinates: [-52.735044, 47.573044] }, properties: { name: "University Centre", label: "University Centre, NL, Canada" } },
        ],
      }),
    });

    expect((await orsMapsAdapter.geocodePlace("University Centre")).name).toBe("University Centre, NL, Canada");
  });

  it("requests one duration matrix for all points", async () => {
    process.env.ORS_API_KEY = "test-key";
    const durations = [[0, 60], [70, 0]];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, json: async () => ({ durations }) });

    expect(await orsMapsAdapter.computeDurationMatrix([[1, 2], [3, 4]])).toEqual(durations);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/v2\/matrix\/driving-car$/);
    expect(JSON.parse(options.body)).toEqual({ locations: [[1, 2], [3, 4]], metrics: ["duration"] });
  });
});

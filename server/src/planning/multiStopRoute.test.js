import { describe, expect, it, vi } from "vitest";
import { createToolRegistry } from "../ai/tools/index.js";
import { mockMapsAdapter } from "../maps/mock.js";
import { resolveMultiStopRoute } from "./multiStopRoute.js";

const origin = { latitude: 47.5615, longitude: -52.7126 };
const destination = { latitude: 47.573044, longitude: -52.735044 };
const place = (name, latitudeOffset, providerPlaceId = name) => ({
  name,
  latitude: origin.latitude + latitudeOffset,
  longitude: origin.longitude,
  providerPlaceId,
});

function setup(placesByCategory) {
  const searchNearbyPlaces = vi.fn(async ({ category }) => {
    const places = placesByCategory[category];
    if (places instanceof Error) throw places;
    return { source: "Test POI", places };
  });
  const computeRoute = vi.fn(mockMapsAdapter.computeRoute);
  const registry = createToolRegistry({
    mapsAdapter: { ...mockMapsAdapter, searchNearbyPlaces, computeRoute },
  });
  const run = (...types) => resolveMultiStopRoute({
    registry, origin, destination, stops: types.map((type) => ({ type, priority: "prefer" })),
  });
  return { run, searchNearbyPlaces, computeRoute };
}

describe("resolveMultiStopRoute", () => {
  it("routes once through the closest place for each stop, in the requested order", async () => {
    const { run, computeRoute } = setup({
      gas: [place("Far Gas", 0.01), place("Near Gas", 0.002)],
      coffee: [place("Cafe", 0.004)],
    });

    const result = await run("coffee", "gas");

    expect(result.resolved).toBe(true);
    expect(result.stops.map(({ name, source }) => [name, source])).toEqual([
      ["Cafe", "Test POI"], ["Near Gas", "Test POI"],
    ]);
    expect(computeRoute).toHaveBeenCalledTimes(1);
    expect(computeRoute.mock.calls[0][0].coordinates).toEqual([
      [origin.longitude, origin.latitude],
      [origin.longitude, origin.latitude + 0.004],
      [origin.longitude, origin.latitude + 0.002],
      [destination.longitude, destination.latitude],
    ]);
  });

  it("uses different places when a category is requested twice", async () => {
    const { run, searchNearbyPlaces } = setup({ gas: [place("A", 0.001), place("B", 0.002)] });
    const result = await run("gas", "gas");

    expect(result.stops.map(({ name }) => name)).toEqual(["A", "B"]);
    expect(searchNearbyPlaces).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["nothing is found", { gas: [place("A", 0.001)], pharmacy: [] }, /No pharmacy stop/],
    ["the search fails", { gas: [place("A", 0.001)], pharmacy: new Error("down") }, /pharmacy is unavailable/],
  ])("resolves nothing and does not route when %s", async (_label, places, reason) => {
    const { run, computeRoute } = setup(places);
    const result = await run("gas", "pharmacy");

    expect(result).toMatchObject({ resolved: false, stops: [], route: null });
    expect(result.reason).toMatch(reason);
    expect(computeRoute).not.toHaveBeenCalled();
  });

  it("does not search for unsupported stop types", async () => {
    const { run, searchNearbyPlaces } = setup({});
    expect((await run("museum")).reason).toContain("museum");
    expect(searchNearbyPlaces).not.toHaveBeenCalled();
  });

  it("falls back when the waypoint route fails", async () => {
    const { run, computeRoute } = setup({ gas: [place("A", 0.001)] });
    computeRoute.mockRejectedValue(new Error("no route"));
    expect(await run("gas")).toMatchObject({ resolved: false, route: null });
  });
});

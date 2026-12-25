import { describe, expect, it } from "vitest";
import { countVisitedStops } from "../../../client/src/routeDistance.js";

const stops = [
  { coordinates: { latitude: 47.56, longitude: -52.71 } },
  { coordinates: { latitude: 47.57, longitude: -52.71 } },
];

describe("client stop progress", () => {
  it("counts a stop passed between two readings", () => {
    expect(countVisitedStops(stops, 0, [47.555, -52.71], [47.565, -52.71])).toBe(1);
  });

  it("does not count stops that are not reached yet or are out of order", () => {
    expect(countVisitedStops(stops, 0, null, [47.555, -52.71])).toBe(0);
    expect(countVisitedStops(stops, 0, null, [47.57, -52.71])).toBe(0);
  });

  it("keeps earlier progress", () => {
    expect(countVisitedStops(stops, 1, null, [47.575, -52.71])).toBe(1);
    expect(countVisitedStops(stops, 1, null, [47.57, -52.71])).toBe(2);
  });
});

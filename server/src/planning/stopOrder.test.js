import { describe, expect, it } from "vitest";
import { asksForFixedOrder, chooseStopOrder, suggestDrops } from "./stopOrder.js";

const stop = (type, priority = "prefer") => ({ type, priority, name: `${type} place` });
// Builds a matrix (in minutes) for points on a line at the given positions.
const line = (...positions) => positions.map((a) => positions.map((b) => Math.abs(a - b) * 60));

describe("asksForFixedOrder", () => {
  it.each([
    "Get gas then coffee",
    "Coffee after gas, arrive at Avalon Mall",
    "Pharmacy first, and gas",
    "Gas before the pharmacy",
    "Gas, pharmacy, coffee in that order",
  ])("keeps the order for %j", (text) => expect(asksForFixedOrder(text)).toBe(true));

  it.each([
    "Visit gas, pharmacy and coffee, and arrive at Avalon Mall in 20 minutes",
    "Stop for gas and coffee and arrive before 5pm",
    "Stop for gas and coffee in order to reach Avalon Mall",
  ])("allows reordering for %j", (text) => expect(asksForFixedOrder(text)).toBe(false));
});

describe("chooseStopOrder", () => {
  it("reorders two stops and says how much it saves", () => {
    const result = chooseStopOrder({ stops: [stop("gas"), stop("pharmacy")], matrix: line(0, 4, 2, 6) });
    expect(result).toMatchObject({
      order: [1, 0], reordered: true, savedSeconds: 240, reason: "Reordered to save 4 min: pharmacy before gas.",
    });
  });

  it("finds the fastest of all six orders for three stops", () => {
    const result = chooseStopOrder({
      stops: [stop("gas"), stop("pharmacy"), stop("coffee")], matrix: line(0, 3, 2, 1, 4),
    });
    expect(result.order).toEqual([2, 1, 0]);
    expect(result.reason).toBe("Reordered to save 4 min: coffee, then pharmacy, then gas.");
  });

  it("keeps the user's order when asked, even if slower", () => {
    const result = chooseStopOrder({ stops: [stop("gas"), stop("pharmacy")], matrix: line(0, 4, 2, 6), keepOrder: true });
    expect(result).toMatchObject({ order: [0, 1], reordered: false, reason: "Kept the order you asked for." });
  });

  it("keeps the user's order when it is already the fastest", () => {
    const result = chooseStopOrder({ stops: [stop("gas"), stop("pharmacy")], matrix: line(0, 1, 2, 3) });
    expect(result).toMatchObject({ order: [0, 1], reason: "Your order is already within 1 min of the fastest." });
  });

  it.each([
    [59, false, "Your order is already within 1 min of the fastest."],
    [60, true, "Reordered to save 1 min: pharmacy before gas."],
  ])("with a %i second saving, reordered is %s", (saving, reordered, reason) => {
    // Points: origin, gas, pharmacy, destination.
    const matrix = [[0, 100, 100, 0], [0, 0, 100, 100], [0, 100, 0, 100 + saving], [0, 0, 0, 0]];
    expect(chooseStopOrder({ stops: [stop("gas"), stop("pharmacy")], matrix })).toMatchObject({ reordered, reason });
  });

  it("keeps the user's order when no order is routable or there are too many stops", () => {
    const unroutable = Array(4).fill(Array(4).fill(null));
    expect(chooseStopOrder({ stops: [stop("gas"), stop("coffee")], matrix: unroutable }).reordered).toBe(false);

    const four = ["gas", "pharmacy", "coffee", "gas"].map((type) => stop(type));
    expect(chooseStopOrder({ stops: four, matrix: line(0, 4, 3, 2, 1, 5) }).order).toEqual([0, 1, 2, 3]);
  });
});

describe("suggestDrops", () => {
  const stops = [stop("gas"), stop("pharmacy"), stop("coffee")];
  const time = { matrix: line(0, 1, 2, 3, 4), bufferMinutes: 5 };

  it("drops a single stop when that is enough", () => {
    // Full trip 34 min; without gas 29, without pharmacy or coffee 24.
    expect(suggestDrops({ ...time, stops, availableMinutes: 30 }))
      .toMatchObject({ drop: ["pharmacy"], minutesSpare: 6 });
  });

  it("drops two stops only when no single drop fits", () => {
    expect(suggestDrops({ ...time, stops, availableMinutes: 17 })).toEqual({
      drop: ["pharmacy", "coffee"],
      minutesSpare: 3,
      message: "Drop pharmacy and coffee to arrive with 3 min to spare.",
    });
  });

  it("never drops a must stop", () => {
    const withMust = [stop("gas"), stop("pharmacy", "must"), stop("coffee")];
    expect(suggestDrops({ ...time, stops: withMust, availableMinutes: 20 }).drop).toEqual(["gas", "coffee"]);
    expect(suggestDrops({ ...time, stops: withMust, availableMinutes: 17 }).drop).toEqual([]);
  });

  it("says so when no combination fits or nothing may be dropped", () => {
    expect(suggestDrops({ ...time, stops, availableMinutes: 5 }).message).toMatch(/Even dropping every preferred stop/);
    expect(suggestDrops({ ...time, stops: [stop("gas", "must")], matrix: line(0, 1, 2), availableMinutes: 5 }).message)
      .toMatch(/Every stop is a must/);
  });

  it("counts the time saved by reordering the remaining stops", () => {
    const matrix = line(0, 4, 2, 3, 6);
    const base = { stops, matrix, bufferMinutes: 5, availableMinutes: 26 };
    expect(suggestDrops({ ...base, keepOrder: false }).drop).toHaveLength(1);
    expect(suggestDrops({ ...base, keepOrder: true }).drop).toHaveLength(2);
  });
});

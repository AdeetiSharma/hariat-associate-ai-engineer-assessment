import { describe, expect, it } from "vitest";
import { checkDeadlineFeasibility, checkMultiStopLowerBound } from "./deadlineFeasibility.js";

describe("deadline feasibility", () => {
  const now = "2026-12-21T14:00:00Z";

  it("is feasible when enough time remains", () => {
    const result = checkDeadlineFeasibility({
      now,
      deadline: "2026-12-21T15:10:00Z",
      routeDurationMinutes: 35,
      stops: [
        { type: "gas", priority: "must" },
        { type: "coffee", priority: "prefer" },
      ],
    });

    expect(result.feasible).toBe(true);
    expect(result.totalMinutes).toBe(55);
  });

  it("is infeasible and reports minutes over", () => {
    const result = checkDeadlineFeasibility({
      now,
      deadline: "2026-12-21T15:00:00Z",
      routeDurationMinutes: 35,
      stops: [
        { type: "gas", priority: "must" },
        { type: "pharmacy", priority: "prefer" },
        { type: "coffee", priority: "prefer" },
      ],
    });

    expect(result.feasible).toBe(false);
    expect(result.minutesOver).toBe(5);
  });

  it("is feasible exactly at the deadline", () => {
    const result = checkDeadlineFeasibility({
      now,
      deadline: "2026-12-21T15:05:00Z",
      routeDurationMinutes: 35,
      stops: [{ type: "gas", priority: "must" }, { type: "coffee", priority: "prefer" }],
    });

    expect(result.feasible).toBe(true);
    expect(result.minutesOver).toBe(0);
  });

  it("marks mandatory stops alone as definitively infeasible", () => {
    const result = checkMultiStopLowerBound({
      now: "2026-12-21T14:00:00Z",
      deadline: "2026-12-21T14:30:00Z",
      routeDurationMinutes: 20,
      stops: [{ type: "pharmacy", priority: "must" }],
    });
    expect(result.status).toBe("DEFINITIVELY_INFEASIBLE");
    expect(result.minutesOver).toBe(5);
  });

  it("allows preferred-drop alternatives when mandatory stops fit", () => {
    const result = checkMultiStopLowerBound({
      now: "2026-12-21T14:00:00Z",
      deadline: "2026-12-21T14:35:00Z",
      routeDurationMinutes: 20,
      stops: [
        { type: "pharmacy", priority: "must" },
        { type: "coffee", priority: "prefer" },
      ],
    });
    expect(result.status).toBe("REQUESTED_ITINERARY_EXCEEDS_LOWER_BOUND");
    expect(result.preferredStopsToConsiderDropping).toEqual(["coffee"]);
  });

  it("does not confirm feasibility when all-stop lower bound fits", () => {
    const result = checkMultiStopLowerBound({
      now: "2026-12-21T14:00:00Z",
      deadline: "2026-12-21T15:00:00Z",
      routeDurationMinutes: 20,
      stops: [{ type: "gas", priority: "prefer" }],
    });
    expect(result.status).toBe("FEASIBILITY_UNCONFIRMED");
  });

  it("returns unavailable for unknown stop duration", () => {
    const result = checkMultiStopLowerBound({
      now,
      deadline: "2026-12-21T15:00:00Z",
      routeDurationMinutes: 20,
      stops: [{ type: "museum", priority: "prefer" }],
    });
    expect(result.status).toBe("FEASIBILITY_UNAVAILABLE");
  });

  it("returns unavailable for missing deadline", () => {
    const result = checkMultiStopLowerBound({
      now,
      deadline: null,
      routeDurationMinutes: 20,
      stops: [{ type: "gas", priority: "prefer" }],
    });
    expect(result.status).toBe("FEASIBILITY_UNAVAILABLE");
  });

  it("returns unavailable for missing or invalid route duration", () => {
    expect(checkMultiStopLowerBound({
      now,
      deadline: "2026-12-21T15:00:00Z",
      routeDurationMinutes: null,
      stops: [{ type: "gas", priority: "prefer" }],
    }).status).toBe("FEASIBILITY_UNAVAILABLE");
  });

  it("includes the buffer exactly once", () => {
    const result = checkMultiStopLowerBound({
      now,
      deadline: "2026-12-21T15:00:00Z",
      routeDurationMinutes: 20,
      stops: [{ type: "gas", priority: "prefer" }],
      bufferMinutes: 5,
    });
    expect(result.allStopTotal).toBe(30);
  });

  it("never suggests removing must stops", () => {
    const result = checkMultiStopLowerBound({
      now,
      deadline: "2026-12-21T14:35:00Z",
      routeDurationMinutes: 20,
      stops: [
        { type: "pharmacy", priority: "must" },
        { type: "coffee", priority: "prefer" },
      ],
    });
    expect(result.preferredStopsToConsiderDropping).not.toContain("pharmacy");
  });

  it("returns unavailable for invalid now", () => {
    const result = checkMultiStopLowerBound({
      now: "not-a-date",
      deadline: "2026-12-21T15:00:00Z",
      routeDurationMinutes: 20,
      stops: [{ type: "gas", priority: "prefer" }],
    });
    expect(result.status).toBe("FEASIBILITY_UNAVAILABLE");
  });

  it("returns unavailable for invalid deadline", () => {
    const result = checkMultiStopLowerBound({
      now,
      deadline: "not-a-date",
      routeDurationMinutes: 20,
      stops: [{ type: "gas", priority: "prefer" }],
    });
    expect(result.status).toBe("FEASIBILITY_UNAVAILABLE");
  });
});

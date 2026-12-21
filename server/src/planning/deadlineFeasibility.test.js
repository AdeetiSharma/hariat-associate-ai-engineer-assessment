import { describe, expect, it } from "vitest";
import { checkDeadlineFeasibility } from "./deadlineFeasibility.js";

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
});

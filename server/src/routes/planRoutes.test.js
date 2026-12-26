import { describe, expect, it } from "vitest";
import {
  buildSuccessfulPlanResponse,
  describeModelError,
  requestedFeasibilityCalculation,
  withDeadline,
} from "./planRoutes.js";

describe("feasibility request detection", () => {
  it("does not request feasibility for an ordinary destination", () => {
    expect(requestedFeasibilityCalculation("Take me to Avalon Mall")).toBe(false);
  });

  it("requests feasibility for deadline and stop constraints", () => {
    expect(requestedFeasibilityCalculation("Take me to Avalon Mall by 5pm")).toBe(true);
    expect(requestedFeasibilityCalculation("Stop at a pharmacy on the way")).toBe(true);
  });

  it("recognizes extracted constraints as feasibility requests", () => {
    expect(requestedFeasibilityCalculation("Take me to Avalon Mall", {
      deadlineMinutesFromNow: 30,
      stops: [],
    })).toBe(true);
    expect(requestedFeasibilityCalculation("Take me to Avalon Mall", {
      deadlineMinutesFromNow: null,
      stops: [{ type: "coffee", priority: "prefer" }],
    })).toBe(true);
  });
});

describe("model errors", () => {
  it("explains the per-minute limit and when to retry", () => {
    const { status, body } = describeModelError({ status: 429, message: '{"error":"Please retry in 45.53s."}' });

    expect(status).toBe(503);
    expect(body.message).toContain("Try again in 46 seconds");
    expect(body.retryAfterSeconds).toBe(46);
  });

  it("does not suggest a quick retry for the daily limit", () => {
    const { body } = describeModelError({ status: 429, message: "GenerateRequestsPerDay. Please retry in 20s." });

    expect(body.message).toContain("daily limit");
    expect(body).not.toHaveProperty("retryAfterSeconds");
  });

  it("hides provider details for other API errors and ignores non-API errors", () => {
    expect(describeModelError({ status: 500, message: "internal detail" }).body.message).not.toContain("internal detail");
    expect(describeModelError(new Error("Orchestrator stopped"))).toBeNull();
  });
});

describe("plan overall deadline", () => {
  it("resolves before deadline", async () => {
    await expect(withDeadline(Promise.resolve("ok"), 50)).resolves.toBe("ok");
  });

  it("rejects with planning timeout after deadline", async () => {
    await expect(
      withDeadline(new Promise((resolve) => setTimeout(resolve, 50)), 5),
    ).rejects.toMatchObject({ code: "PLANNING_TIMEOUT" });
  });

  it("builds a successful plan response without undefined multi-stop fields", () => {
    const payload = buildSuccessfulPlanResponse({
      orchestrated: { type: "plan", plan: { summary: "Avalon Mall", steps: ["Avalon Mall"] } },
      constraints: null,
      feasibility: null,
      feasibilityUnavailable: false,
      unknownStops: [],
      constraintNote: null,
      geocode: null,
      route: null,
      timestamp: "2026-12-22T00:00:00Z",
    });

    expect(payload.type).toBe("plan");
    expect(payload).not.toHaveProperty("multiStopLimitation");
  });
});

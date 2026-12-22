import { describe, expect, it } from "vitest";
import { buildSuccessfulPlanResponse, withDeadline } from "./planRoutes.js";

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

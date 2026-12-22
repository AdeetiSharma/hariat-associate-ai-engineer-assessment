import { describe, expect, it } from "vitest";
import { getMultiStopLimitation, withDeadline } from "./planRoutes.js";

describe("plan overall deadline", () => {
  it("resolves before deadline", async () => {
    await expect(withDeadline(Promise.resolve("ok"), 50)).resolves.toBe("ok");
  });

  it("rejects with planning timeout after deadline", async () => {
    await expect(
      withDeadline(new Promise((resolve) => setTimeout(resolve, 50)), 5),
    ).rejects.toMatchObject({ code: "PLANNING_TIMEOUT" });
  });

  it("marks intermediate stops as unsupported multi-stop feasibility", () => {
    expect(getMultiStopLimitation([{ type: "gas", priority: "prefer" }])).toContain("not routed");
    expect(getMultiStopLimitation([])).toBeNull();
  });
});

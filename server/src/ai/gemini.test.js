import { describe, expect, it, vi } from "vitest";
import { GeminiAdapter } from "./gemini.js";

describe("GeminiAdapter", () => {
  it("uses the configured model and JSON output and a 10-second SDK timeout", async () => {
    const generateContent = vi.fn().mockResolvedValue({ text: "Hello" });
    const adapter = new GeminiAdapter({
      model: "test-flash",
      client: { models: { generateContent } },
    });

    const result = await adapter.generate({ prompt: "Say hello" });

    expect(result).toEqual({ text: "Hello" });
    expect(generateContent).toHaveBeenCalledWith({
      model: "test-flash",
      contents: "Say hello",
      config: {
        responseMimeType: "application/json",
        httpOptions: { timeout: 10000 },
      },
    });
  });

  it("rejects an empty prompt", async () => {
    const adapter = new GeminiAdapter({
      model: "test-flash",
      client: { models: { generateContent: vi.fn() } },
    });

    await expect(adapter.generate({ prompt: " " })).rejects.toThrow(
      "prompt must be a non-empty string",
    );
  });
});

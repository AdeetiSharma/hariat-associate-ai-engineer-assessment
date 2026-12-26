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
        abortSignal: expect.any(AbortSignal),
        responseMimeType: "application/json",
        httpOptions: { timeout: 10000 },
      },
    });
  });

  function stalledCall({ config }) {
    return new Promise((_, reject) => {
      config.abortSignal.addEventListener("abort", () => reject(config.abortSignal.reason));
    });
  }

  it("retries once when a call stalls", async () => {
    const generateContent = vi.fn().mockImplementationOnce(stalledCall).mockResolvedValue({ text: "Hello" });
    const adapter = new GeminiAdapter({ client: { models: { generateContent } }, attemptTimeoutMs: 20 });

    expect(await adapter.generate({ prompt: "Hi" })).toEqual({ text: "Hello" });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("gives a readable error when both attempts stall", async () => {
    const generateContent = vi.fn(stalledCall);
    const adapter = new GeminiAdapter({ client: { models: { generateContent } }, attemptTimeoutMs: 20 });

    await expect(adapter.generate({ prompt: "Hi" })).rejects.toThrow("did not respond in time");
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it.each([[503, 2], [429, 1], [400, 1]])("calls the API as often as status %i allows", async (status, calls) => {
    const generateContent = vi.fn().mockRejectedValue(Object.assign(new Error("API error"), { status }));
    const adapter = new GeminiAdapter({ client: { models: { generateContent } } });

    await expect(adapter.generate({ prompt: "Hi" })).rejects.toMatchObject({ status });
    expect(generateContent).toHaveBeenCalledTimes(calls);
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

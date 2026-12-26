import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import { ModelAdapter } from "./modelAdapter.js";

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const MODEL_TIMEOUT_MS = 10000;
// Replies normally take about a second, but a few stall for 5-10 seconds. Giving up
// early leaves time for a second attempt within the planning deadline.
const ATTEMPT_TIMEOUT_MS = 3500;
const MAX_ATTEMPTS = 2;

export class GeminiAdapter extends ModelAdapter {
  constructor({
    apiKey = process.env.GEMINI_API_KEY,
    model = process.env.GEMINI_MODEL ?? DEFAULT_MODEL,
    client,
    attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
  } = {}) {
    super();

    if (!client && !apiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    this.model = model;
    this.attemptTimeoutMs = attemptTimeoutMs;
    this.client = client ?? new GoogleGenAI({ apiKey });
  }

  async generate({ prompt }) {
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      throw new TypeError("prompt must be a non-empty string");
    }

    for (let attempt = 1; ; attempt += 1) {
      const abortSignal = AbortSignal.timeout(this.attemptTimeoutMs);
      try {
        return await this.#generateOnce(prompt, abortSignal);
      } catch (error) {
        // Quota and invalid-request errors would only fail again.
        const canRetry = abortSignal.aborted || error?.status >= 500;
        if (canRetry && attempt < MAX_ATTEMPTS) continue;
        if (abortSignal.aborted) {
          throw new Error("The AI service did not respond in time. Try again, or enter an address below.");
        }
        throw error;
      }
    }
  }

  async #generateOnce(prompt, abortSignal) {
    const response = await this.client.models.generateContent({
      model: this.model,
      contents: prompt,
      config: {
        abortSignal,
        responseMimeType: "application/json",
        httpOptions: { timeout: MODEL_TIMEOUT_MS },
      },
    });

    return {
      text: response.text ?? "",
    };
  }
}

export function createGeminiAdapter(options) {
  return new GeminiAdapter(options);
}

import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import { ModelAdapter } from "./modelAdapter.js";

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const MODEL_TIMEOUT_MS = 10000;

export class GeminiAdapter extends ModelAdapter {
  constructor({
    apiKey = process.env.GEMINI_API_KEY,
    model = process.env.GEMINI_MODEL ?? DEFAULT_MODEL,
    client,
  } = {}) {
    super();

    if (!client && !apiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    this.model = model;
    this.client = client ?? new GoogleGenAI({ apiKey });
  }

  async generate({ prompt }) {
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      throw new TypeError("prompt must be a non-empty string");
    }

    const response = await this.client.models.generateContent({
      model: this.model,
      contents: prompt,
      config: {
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

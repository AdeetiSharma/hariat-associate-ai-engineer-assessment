import "dotenv/config";
import { mockMapsAdapter } from "./mock.js";
import { orsMapsAdapter } from "./ors.js";

export function createMapsAdapter(mode = process.env.MAPS_PROVIDER ?? "mock") {
  if (mode === "mock") {
    return mockMapsAdapter;
  }

  if (mode === "ors") {
    return orsMapsAdapter;
  }

  throw new Error(`Unsupported maps provider: ${mode}`);
}

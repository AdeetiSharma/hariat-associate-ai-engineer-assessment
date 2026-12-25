import { z } from "zod";
import { createMapsAdapter } from "../../maps/index.js";
import { createComputeRouteTool } from "./computeRoute.js";
import { createGeocodePlaceTool } from "./geocodePlace.js";
import { createSearchNearbyPlacesTool } from "./searchNearbyPlaces.js";

export const TOOL_ALLOW_LIST = new Set([
  "geocode_place",
  "search_nearby_places",
  "compute_route",
]);

export function createToolRegistry({ mapsAdapter = createMapsAdapter() } = {}) {
  const tools = new Map([
    ["geocode_place", createGeocodePlaceTool(mapsAdapter)],
    ["search_nearby_places", createSearchNearbyPlacesTool(mapsAdapter)],
    ["compute_route", createComputeRouteTool(mapsAdapter)],
  ]);

  function get(name) {
    if (!TOOL_ALLOW_LIST.has(name) || !tools.has(name)) {
      throw new Error(`Tool "${name}" is not allowed`);
    }

    return tools.get(name);
  }

  async function execute(name, args) {
    const tool = get(name);
    const parsedArgs = tool.argumentsSchema.safeParse(args);
    if (!parsedArgs.success) {
      throw new Error(`Invalid arguments for "${name}"`);
    }

    const result = await tool.execute(parsedArgs.data);
    const parsedResult = tool.resultSchema.safeParse(result);
    if (!parsedResult.success) {
      throw new Error(`Invalid result from "${name}"`);
    }

    return parsedResult.data;
  }

  // Server-only: not in the allow-list, so the model cannot request it.
  async function computeDurationMatrix(coordinates) {
    const size = coordinates.length;
    return z.array(z.array(z.number().nonnegative().nullable()).length(size)).length(size)
      .parse(await mapsAdapter.computeDurationMatrix(coordinates));
  }

  return {
    get,
    execute,
    computeDurationMatrix,
  };
}

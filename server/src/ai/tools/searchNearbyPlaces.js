import { z } from "zod";

export const searchNearbyPlacesArgumentsSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  category: z.string().trim().min(1).optional(),
  radiusMeters: z.number().positive().optional(),
});

export const searchNearbyPlacesResultSchema = z.object({
  source: z.string().min(1),
  places: z.array(z.object({
    name: z.string().min(1),
    latitude: z.number(),
    longitude: z.number(),
    providerPlaceId: z.string(),
  })),
});

export function createSearchNearbyPlacesTool(mapsAdapter) {
  return {
    name: "search_nearby_places",
    argumentsSchema: searchNearbyPlacesArgumentsSchema,
    resultSchema: searchNearbyPlacesResultSchema,
    async execute(args) {
      return mapsAdapter.searchNearbyPlaces(args);
    },
  };
}

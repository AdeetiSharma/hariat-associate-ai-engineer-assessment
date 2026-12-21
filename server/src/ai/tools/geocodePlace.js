import { z } from "zod";

export const geocodePlaceArgumentsSchema = z.object({
  text: z.string().trim().min(1),
});

export const geocodePlaceResultSchema = z.object({
  source: z.string().min(1),
  name: z.string().min(1),
  latitude: z.number(),
  longitude: z.number(),
  providerPlaceId: z.string().nullable(),
});

export function createGeocodePlaceTool(mapsAdapter) {
  return {
    name: "geocode_place",
    argumentsSchema: geocodePlaceArgumentsSchema,
    resultSchema: geocodePlaceResultSchema,
    async execute(args) {
      return mapsAdapter.geocodePlace(args.text);
    },
  };
}

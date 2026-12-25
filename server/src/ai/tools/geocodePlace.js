import { z } from "zod";

const STOP_CATEGORY = /^(?:gas(?: stations?| stops?)?|petrol(?: stations?)?|fuel|pharmacy|pharmacies|drug ?stores?|coffee(?: shops?| stops?)?|caf[eé]s?)$/;

// True when the text names only stop categories ("gas", "the nearest pharmacy",
// "gas, pharmacy and coffee"), as opposed to a specific place ("Metro Pharmacy").
export function isStopCategory(text) {
  const parts = text
    .toLowerCase()
    .split(/,|&|\band\b/)
    .map((part) => part
      .replace(/[?.!]/g, "")
      .trim()
      .replace(/^(?:(?:the|an?|some|any|nearest|closest|nearby)\s+)+/, "")
      .replace(/\s+(?:near me|nearby)$/, ""))
    .filter(Boolean);
  return parts.length > 0 && parts.every((part) => STOP_CATEGORY.test(part));
}

export const geocodePlaceArgumentsSchema = z.object({
  text: z.string().trim().min(1).refine((text) => !isStopCategory(text), {
    message: "Stop categories cannot be geocoded; geocode only the destination.",
  }),
});

const placeSchema = z.object({
  name: z.string().min(1),
  latitude: z.number(),
  longitude: z.number(),
  providerPlaceId: z.string().nullable(),
});

// Either one resolved place, or candidates the user must choose between.
export const geocodePlaceResultSchema = z.union([
  placeSchema.extend({ source: z.string().min(1) }),
  z.object({
    source: z.string().min(1),
    candidates: z.array(placeSchema).min(1),
  }),
]);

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

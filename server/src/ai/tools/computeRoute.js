import { z } from "zod";

export const computeRouteArgumentsSchema = z.object({
  coordinates: z
    .array(z.tuple([z.number(), z.number()]))
    .min(2),
  profile: z.string().trim().min(1).optional(),
});

export const computeRouteResultSchema = z.object({
  source: z.string().min(1),
  distanceMeters: z.number().nonnegative(),
  durationSeconds: z.number().nonnegative(),
  geometry: z.unknown(),
});

export function createComputeRouteTool(mapsAdapter) {
  return {
    name: "compute_route",
    argumentsSchema: computeRouteArgumentsSchema,
    resultSchema: computeRouteResultSchema,
    async execute(args) {
      return mapsAdapter.computeRoute(args);
    },
  };
}

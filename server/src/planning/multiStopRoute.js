import { haversineMeters } from "../maps/distance.js";
import { DEFAULT_STOP_MINUTES } from "./deadlineFeasibility.js";

export const STOP_SEARCH_RADIUS_METERS = 2000;

function unresolved(reason) {
  return { resolved: false, stops: [], route: null, reason };
}

function distanceFrom(origin, place) {
  return haversineMeters(
    [origin.longitude, origin.latitude],
    [place.longitude, place.latitude],
  );
}

// Turns requested stop categories into real places and routes through them in
// the requested order. It is all or nothing: if any stop cannot be resolved the
// caller keeps its lower-bound estimate, so a partial route is never presented
// as the full itinerary.
export async function resolveMultiStopRoute({ registry, origin, destination, stops }) {
  const unknown = stops.filter(({ type }) => !Object.hasOwn(DEFAULT_STOP_MINUTES, type));
  if (unknown.length > 0) {
    return unresolved(`Unsupported stop type: ${unknown.map(({ type }) => type).join(", ")}.`);
  }

  const categories = [...new Set(stops.map(({ type }) => type))];
  const searches = new Map(await Promise.all(categories.map(async (category) => {
    try {
      const result = await registry.execute("search_nearby_places", {
        latitude: origin.latitude,
        longitude: origin.longitude,
        category,
        radiusMeters: STOP_SEARCH_RADIUS_METERS,
      });
      const places = [...result.places].sort((a, b) => distanceFrom(origin, a) - distanceFrom(origin, b));
      return [category, { source: result.source, places }];
    } catch {
      return [category, { failed: true, places: [] }];
    }
  })));

  const usedPlaceIds = new Set();
  const resolvedStops = [];
  for (const { type, priority } of stops) {
    const search = searches.get(type);
    if (search.failed) return unresolved(`Nearby search for ${type} is unavailable.`);

    const place = search.places.find(({ providerPlaceId }) => !usedPlaceIds.has(providerPlaceId));
    if (!place) return unresolved(`No ${type} stop was found near you.`);

    usedPlaceIds.add(place.providerPlaceId);
    resolvedStops.push({
      type,
      priority,
      name: place.name,
      coordinates: { latitude: place.latitude, longitude: place.longitude },
      source: search.source,
    });
  }

  try {
    const route = await registry.execute("compute_route", {
      coordinates: [
        [origin.longitude, origin.latitude],
        ...resolvedStops.map(({ coordinates }) => [coordinates.longitude, coordinates.latitude]),
        [destination.longitude, destination.latitude],
      ],
      profile: "driving-car",
    });
    return { resolved: true, stops: resolvedStops, route, reason: null };
  } catch {
    return unresolved("A route through the stops could not be calculated.");
  }
}

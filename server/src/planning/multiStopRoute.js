import { haversineMeters } from "../maps/distance.js";
import { DEFAULT_STOP_MINUTES } from "./deadlineFeasibility.js";
import { chooseStopOrder, suggestDrops } from "./stopOrder.js";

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

// Turns requested stop categories into real places and routes through them in the
// fastest order, or the user's own order if keepOrder is set. It is all or nothing: if any stop cannot be resolved the
// caller keeps its lower-bound estimate, so a partial route is never presented
// as the full itinerary.
export async function resolveMultiStopRoute({ registry, origin, destination, stops, keepOrder = false }) {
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

  const toPoint = ({ latitude, longitude }) => [longitude, latitude];
  const points = [origin, ...resolvedStops.map(({ coordinates }) => coordinates), destination].map(toPoint);

  // Travel times are only needed to compare orders and drops, so the trip can
  // still be routed in the user's order without them.
  const matrix = await registry.computeDurationMatrix(points).catch(() => null);
  const { order, ...stopOrder } = chooseStopOrder({ stops: resolvedStops, matrix, keepOrder });

  try {
    const route = await registry.execute("compute_route", {
      coordinates: [points[0], ...order.map((index) => points[index + 1]), points.at(-1)],
      profile: "driving-car",
    });
    return {
      resolved: true,
      stops: order.map((index) => resolvedStops[index]),
      route,
      reason: null,
      stopOrder,
      suggestDrops: matrix
        ? (time) => suggestDrops({ stops: resolvedStops, matrix, keepOrder, ...time })
        : null,
    };
  } catch {
    return unresolved("A route through the stops could not be calculated.");
  }
}

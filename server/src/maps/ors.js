import { haversineMeters } from "./distance.js";
import { assertMapsAdapter } from "./mapsAdapter.js";

const ORS_API_ROOT = process.env.ORS_API_BASE_URL ?? "https://api.heigit.org";
const DEFAULT_FOCUS_LAT = 47.5615;
const DEFAULT_FOCUS_LON = -52.7126;
const MAX_GEOCODE_CANDIDATES = 10;
const MAX_NEARBY_PLACES = 5;
const MAX_POI_RADIUS_METERS = 2000; // HeiGIT rejects a larger buffer.
const POI_CATEGORY_IDS = { gas: 596, pharmacy: 208, coffee: 564 }; // fuel, pharmacy, cafe

function configuredNumber(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function requireApiKey() {
  if (!process.env.ORS_API_KEY) {
    throw new Error("ORS_API_KEY is not configured");
  }

  return process.env.ORS_API_KEY;
}

function normalizeName(value) {
  return (value ?? "").trim().toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ");
}

// Provider labels omit the city for local places ("Avalon Mall, NL, Canada"), so
// "Avalon Mall, St. John's" must still count as an exact match. Other qualifiers
// (e.g. ", Toronto") are kept, so they never silently match a local place.
function withoutLocalQualifiers(name) {
  return name.replace(/(?:,\s*(?:st\.? john'?s|nl|newfoundland(?: and labrador)?|canada))+$/, "");
}

function isExactMatch(feature, text) {
  const query = normalizeName(text);
  const name = normalizeName(feature.properties?.name);
  const label = normalizeName(feature.properties?.label);
  return name === query ||
    name === withoutLocalQualifiers(query) ||
    label === query ||
    label.startsWith(`${query},`);
}

// Whole words only: "Memorial University" matches "Memorial University of ...",
// but "Avalon Mall" does not match "Avalon Mallard".
function isPrefixMatch(feature, text) {
  const query = withoutLocalQualifiers(normalizeName(text));
  const name = normalizeName(feature.properties?.name);
  return name.startsWith(query) && !/^[\p{L}\p{N}]/u.test(name.slice(query.length));
}

function toPlace(feature, fallbackName) {
  const [longitude, latitude] = feature.geometry.coordinates;
  return {
    name: feature.properties?.label ?? feature.properties?.name ?? fallbackName,
    latitude,
    longitude,
    providerPlaceId: feature.properties?.gid ?? null,
  };
}

export const orsMapsAdapter = {
  async geocodePlace(text) {
    const apiKey = requireApiKey();
    const url = new URL(`${ORS_API_ROOT}/pelias/v1/search`);
    const geocodeText = withoutLocalQualifiers(normalizeName(text)) === "avalon mall"
      ? "Avalon Mall, St. John's, Newfoundland and Labrador, Canada"
      : text;
    url.searchParams.set("text", geocodeText);
    url.searchParams.set("size", String(MAX_GEOCODE_CANDIDATES));
    url.searchParams.set("boundary.country", "CAN");
    const focus = [
      configuredNumber("MAPS_FOCUS_LON", DEFAULT_FOCUS_LON),
      configuredNumber("MAPS_FOCUS_LAT", DEFAULT_FOCUS_LAT),
    ];
    url.searchParams.set("focus.point.lat", String(focus[1]));
    url.searchParams.set("focus.point.lon", String(focus[0]));

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!response.ok) {
      throw new Error(`ORS geocoding failed (${response.status})`);
    }

    const data = await response.json();
    const features = (data.features ?? []).filter((feature) => feature.geometry?.coordinates);
    if (features.length === 0) {
      throw Object.assign(new Error("ORS geocoding returned no place"), { code: "NOT_FOUND" });
    }

    const source = "HeiGIT OpenRouteService";
    // The same name can exist in several cities, and the provider does not always
    // rank the local one first.
    const distanceToFocus = (feature) => haversineMeters(focus, feature.geometry.coordinates);
    const [exactMatch] = features
      .filter((feature) => isExactMatch(feature, text))
      .sort((a, b) => distanceToFocus(a) - distanceToFocus(b));
    if (exactMatch) {
      return { source, ...toPlace(exactMatch, text) };
    }

    // A prefix match is only safe when it is the single one; otherwise the user
    // chooses, from the prefix matches if there are any.
    const prefixMatches = features.filter((feature) => isPrefixMatch(feature, text));
    if (prefixMatches.length === 1) {
      return { source, ...toPlace(prefixMatches[0], text) };
    }

    const choices = prefixMatches.length > 0 ? prefixMatches : features;
    return { source, candidates: choices.map((feature) => toPlace(feature, text)) };
  },

  async searchNearbyPlaces({ latitude, longitude, category, radiusMeters = MAX_POI_RADIUS_METERS }) {
    const categoryId = Object.hasOwn(POI_CATEGORY_IDS, category ?? "") ? POI_CATEGORY_IDS[category] : null;
    if (categoryId === null) {
      throw new Error(`ORS nearby-place search does not support category: ${category ?? "none"}`);
    }

    const apiKey = requireApiKey();
    const response = await fetch(`${ORS_API_ROOT}/openpoiservice/v0/pois`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        request: "pois",
        geometry: {
          geojson: { type: "Point", coordinates: [longitude, latitude] },
          buffer: Math.min(radiusMeters, MAX_POI_RADIUS_METERS),
        },
        filters: { category_ids: [categoryId] },
        limit: MAX_NEARBY_PLACES,
        sortby: "distance",
      }),
    });
    if (!response.ok) {
      throw new Error(`ORS nearby-place search failed (${response.status})`);
    }

    const data = await response.json();
    return {
      source: "HeiGIT OpenPOIService",
      places: (data.features ?? [])
        .filter((feature) => feature.geometry?.coordinates)
        .slice(0, MAX_NEARBY_PLACES)
        .map(({ geometry, properties }) => ({
          name: properties?.osm_tags?.name ?? `Unnamed ${category} stop`,
          latitude: geometry.coordinates[1],
          longitude: geometry.coordinates[0],
          providerPlaceId: `osm:${properties?.osm_type}:${properties?.osm_id}`,
        })),
    };
  },

  // Returns drive times in seconds between every pair of points; null is unroutable.
  async computeDurationMatrix(coordinates) {
    const apiKey = requireApiKey();
    const response = await fetch(`${ORS_API_ROOT}/openrouteservice/v2/matrix/driving-car`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ locations: coordinates, metrics: ["duration"] }),
    });
    if (!response.ok) {
      throw new Error(`ORS matrix failed (${response.status})`);
    }

    return (await response.json()).durations;
  },

  async computeRoute({ coordinates, profile = "driving-car" }) {
    const apiKey = requireApiKey();
    const response = await fetch(
      `${ORS_API_ROOT}/openrouteservice/v2/directions/${encodeURIComponent(profile)}/geojson`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ coordinates }),
      },
    );

    if (!response.ok) {
      throw new Error(`ORS routing failed (${response.status})`);
    }

    const data = await response.json();
    const route = data.features?.[0];
    if (!route?.properties?.summary) {
      throw new Error("ORS routing returned no route");
    }

    return {
      source: "HeiGIT OpenRouteService",
      distanceMeters: route.properties.summary.distance,
      durationSeconds: route.properties.summary.duration,
      geometry: route.geometry,
    };
  },
};

assertMapsAdapter(orsMapsAdapter);

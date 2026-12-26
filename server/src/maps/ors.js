import { haversineMeters } from "./distance.js";
import { assertMapsAdapter } from "./mapsAdapter.js";

const ORS_API_ROOT = process.env.ORS_API_BASE_URL ?? "https://api.heigit.org";
const DEFAULT_FOCUS_LAT = 47.5615;
const DEFAULT_FOCUS_LON = -52.7126;
const MAX_GEOCODE_CANDIDATES = 10;
const MAX_SUGGESTIONS = 5;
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

const POSTAL_CODE = /\b[a-z]\d[a-z] ?\d[a-z]\d\b/g;
const LOCAL_AREA = /\b(?:(?:st\.?|saint) john'?s|newfoundland(?: and labrador)?|nl|canada)\b/g;

// Only the text before the first comma is compared with place names, because
// provider labels leave out the local city ("Avalon Mall, NL, Canada"). Anything
// after it that is not the local area or a postal code (", Toronto") is kept in
// `elsewhere`, so a local place is never picked silently for another city.
function parseQuery(text) {
  const [name, ...rest] = normalizeName(text).split(",").map((part) => part.trim());
  if (!/\p{L}/u.test(name)) return { name: normalizeName(text), elsewhere: [] };
  return {
    name,
    elsewhere: rest
      .map((part) => part.replace(POSTAL_CODE, "").replace(LOCAL_AREA, "").trim())
      .filter(Boolean),
  };
}

function isInRequestedArea(feature, { elsewhere }) {
  const labelParts = normalizeName(feature.properties?.label).split(",").map((part) => part.trim());
  return elsewhere.every((area) => labelParts.includes(area));
}

function isExactMatch(feature, { name }) {
  return normalizeName(feature.properties?.name) === name ||
    normalizeName(feature.properties?.label).startsWith(`${name},`) ||
    normalizeName(feature.properties?.label) === name;
}

// Whole words only: "Memorial University" matches "Memorial University of ...",
// but "Avalon Mall" does not match "Avalon Mallard".
function isPrefixMatch(feature, query) {
  const name = normalizeName(feature.properties?.name);
  return name.startsWith(query.name) && !/^[\p{L}\p{N}]/u.test(name.slice(query.name.length));
}

function withoutRepeatedNames(places) {
  return places.filter(({ name }, index) => places.findIndex((place) => place.name === name) === index);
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

function mapFocus() {
  return [
    configuredNumber("MAPS_FOCUS_LON", DEFAULT_FOCUS_LON),
    configuredNumber("MAPS_FOCUS_LAT", DEFAULT_FOCUS_LAT),
  ];
}

// Every place lookup is limited to Canada and ranked around the focus point.
async function fetchPlaces(endpoint, text) {
  const apiKey = requireApiKey();
  const [longitude, latitude] = mapFocus();
  const url = new URL(`${ORS_API_ROOT}/pelias/v1/${endpoint}`);
  url.searchParams.set("text", text);
  url.searchParams.set("size", String(MAX_GEOCODE_CANDIDATES));
  url.searchParams.set("boundary.country", "CAN");
  url.searchParams.set("focus.point.lat", String(latitude));
  url.searchParams.set("focus.point.lon", String(longitude));

  const response = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!response.ok) {
    throw new Error(`ORS ${endpoint === "search" ? "geocoding" : endpoint} failed (${response.status})`);
  }
  return ((await response.json()).features ?? []).filter((feature) => feature.geometry?.coordinates);
}

export const orsMapsAdapter = {
  async geocodePlace(text) {
    const query = parseQuery(text);
    const geocodeText = query.name === "avalon mall" && query.elsewhere.length === 0
      ? "Avalon Mall, St. John's, Newfoundland and Labrador, Canada"
      : text;
    const features = await fetchPlaces("search", geocodeText);
    if (features.length === 0) {
      throw Object.assign(new Error("ORS geocoding returned no place"), { code: "NOT_FOUND" });
    }

    const source = "HeiGIT OpenRouteService";
    // The same name can exist in several cities, and the provider does not always
    // rank the local one first.
    const distanceToFocus = (feature) => haversineMeters(mapFocus(), feature.geometry.coordinates);
    const [exactMatch] = features
      .filter((feature) => isExactMatch(feature, query) && isInRequestedArea(feature, query))
      .sort((a, b) => distanceToFocus(a) - distanceToFocus(b));
    if (exactMatch) {
      return { source, ...toPlace(exactMatch, text) };
    }

    // A prefix match is only safe when it is the single one; otherwise the user
    // chooses, from the prefix matches if there are any.
    const nameMatches = features.filter((feature) => isPrefixMatch(feature, query));
    const areaMatches = nameMatches.filter((feature) => isInRequestedArea(feature, query));
    if (areaMatches.length === 1) {
      return { source, ...toPlace(areaMatches[0], text) };
    }

    const choices = [areaMatches, nameMatches, features].find((matches) => matches.length > 0);
    return { source, candidates: withoutRepeatedNames(choices.map((feature) => toPlace(feature, text))) };
  },

  async autocompletePlaces(text) {
    const features = await fetchPlaces("autocomplete", text);
    return {
      source: "HeiGIT OpenRouteService",
      places: withoutRepeatedNames(features.map((feature) => toPlace(feature, text))).slice(0, MAX_SUGGESTIONS),
    };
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

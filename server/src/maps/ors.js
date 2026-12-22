import { assertMapsAdapter } from "./mapsAdapter.js";

const ORS_API_ROOT = process.env.ORS_API_BASE_URL ?? "https://api.heigit.org";
const DEFAULT_FOCUS_LAT = 47.5615;
const DEFAULT_FOCUS_LON = -52.7126;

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

export const orsMapsAdapter = {
  async geocodePlace(text) {
    const apiKey = requireApiKey();
    const url = new URL(`${ORS_API_ROOT}/pelias/v1/search`);
    const geocodeText = /^avalon mall$/i.test(text.trim())
      ? "Avalon Mall, St. John's, Newfoundland and Labrador, Canada"
      : text;
    url.searchParams.set("text", geocodeText);
    url.searchParams.set("boundary.country", "CAN");
    url.searchParams.set("focus.point.lat", String(configuredNumber("MAPS_FOCUS_LAT", DEFAULT_FOCUS_LAT)));
    url.searchParams.set("focus.point.lon", String(configuredNumber("MAPS_FOCUS_LON", DEFAULT_FOCUS_LON)));

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!response.ok) {
      throw new Error(`ORS geocoding failed (${response.status})`);
    }

    const data = await response.json();
    const normalizedText = text.trim().toLowerCase();
    const feature =
      data.features?.find((candidate) =>
        candidate.properties?.name?.trim().toLowerCase() === normalizedText ||
        candidate.properties?.label?.trim().toLowerCase().startsWith(`${normalizedText},`),
      ) ?? data.features?.[0];
    if (!feature?.geometry?.coordinates) {
      throw new Error("ORS geocoding returned no place");
    }

    const [longitude, latitude] = feature.geometry.coordinates;
    return {
      source: "HeiGIT OpenRouteService",
      name: feature.properties?.label ?? feature.properties?.name ?? text,
      latitude,
      longitude,
      providerPlaceId: feature.properties?.gid ?? null,
    };
  },

  async searchNearbyPlaces() {
    throw new Error("ORS nearby-place search is not implemented in this adapter yet");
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

import { assertMapsAdapter } from "./mapsAdapter.js";

const ORS_BASE_URL = "https://api.openrouteservice.org";

function requireApiKey() {
  if (!process.env.ORS_API_KEY) {
    throw new Error("ORS_API_KEY is not configured");
  }

  return process.env.ORS_API_KEY;
}

export const orsMapsAdapter = {
  async geocodePlace(text) {
    const apiKey = requireApiKey();
    const url = new URL(`${ORS_BASE_URL}/geocode/search`);
    url.searchParams.set("api_key", apiKey);
    url.searchParams.set("text", text);

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`ORS geocoding failed (${response.status})`);
    }

    const data = await response.json();
    const feature = data.features?.[0];
    if (!feature?.geometry?.coordinates) {
      throw new Error("ORS geocoding returned no place");
    }

    const [longitude, latitude] = feature.geometry.coordinates;
    return {
      source: "OpenRouteService",
      name: feature.properties?.label ?? text,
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
      `${ORS_BASE_URL}/v2/directions/${encodeURIComponent(profile)}?api_key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coordinates }),
      },
    );

    if (!response.ok) {
      throw new Error(`ORS routing failed (${response.status})`);
    }

    const data = await response.json();
    const route = data.routes?.[0];
    if (!route?.summary) {
      throw new Error("ORS routing returned no route");
    }

    return {
      source: "OpenRouteService",
      distanceMeters: route.summary.distance,
      durationSeconds: route.summary.duration,
      geometry: route.geometry,
    };
  },
};

assertMapsAdapter(orsMapsAdapter);

import { assertMapsAdapter } from "./mapsAdapter.js";

const SIMULATED_SOURCE = "Simulated";

export const mockMapsAdapter = {
  async geocodePlace(text) {
    return {
      source: SIMULATED_SOURCE,
      name: `Simulated result for ${text}`,
      latitude: 47.5605,
      longitude: -52.7126,
      providerPlaceId: `simulated:${text.toLowerCase().replace(/\s+/g, "-")}`,
    };
  },

  async searchNearbyPlaces({ latitude, longitude, category }) {
    return {
      source: SIMULATED_SOURCE,
      places: [
        {
          name: `Simulated ${category ?? "point of interest"}`,
          latitude: latitude + 0.01,
          longitude: longitude + 0.01,
          providerPlaceId: "simulated-nearby-1",
        },
      ],
    };
  },

  async computeRoute({ coordinates }) {
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      throw new TypeError("A route requires at least two coordinates");
    }

    return {
      source: SIMULATED_SOURCE,
      distanceMeters: 1000,
      durationSeconds: 300,
      geometry: {
        type: "LineString",
        coordinates,
      },
    };
  },
};

assertMapsAdapter(mockMapsAdapter);

import { assertMapsAdapter } from "./mapsAdapter.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const SIMULATED_SOURCE = "Simulated";
const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const fixturesDirectory = resolve(moduleDirectory, "../../../evals/fixtures");

function readFixture(name) {
  const fixture = readFileSync(resolve(fixturesDirectory, name), "utf8");
  return JSON.parse(fixture.replace(/^\uFEFF/, ""));
}

function findAvalonFeature(text) {
  const geocode = readFixture("avalon-mall-geocode.json");
  if (!/avalon mall/i.test(text)) {
    return null;
  }

  return geocode.features?.find((feature) =>
    /avalon mall/i.test(feature.properties?.label ?? ""),
  ) ?? null;
}

export const mockMapsAdapter = {
  async geocodePlace(text) {
    const fixtureFeature = findAvalonFeature(text);
    if (fixtureFeature?.geometry?.coordinates) {
      const [longitude, latitude] = fixtureFeature.geometry.coordinates;
      return {
        source: `${SIMULATED_SOURCE} (Avalon fixture replay)`,
        name: fixtureFeature.properties?.label ?? `Simulated result for ${text}`,
        latitude,
        longitude,
        providerPlaceId: fixtureFeature.properties?.gid ?? "simulated-avalon-fixture",
      };
    }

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

    const routeFixture = readFixture("avalon-simple-route.json");
    const feature = routeFixture.features?.[0];
    if (feature?.properties?.summary) {
      return {
        source: `${SIMULATED_SOURCE} (Avalon fixture replay)`,
        distanceMeters: feature.properties.summary.distance,
        durationSeconds: feature.properties.summary.duration,
        geometry: feature.geometry,
      };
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

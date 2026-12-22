import { assertMapsAdapter } from "./mapsAdapter.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const SIMULATED_SOURCE = "Simulated";
const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const fixturesDirectory = resolve(moduleDirectory, "../../../evals/fixtures");

function haversineMeters([longitudeA, latitudeA], [longitudeB, latitudeB]) {
  const earthRadius = 6371000;
  const latitudeDelta = ((latitudeB - latitudeA) * Math.PI) / 180;
  const longitudeDelta = ((longitudeB - longitudeA) * Math.PI) / 180;
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos((latitudeA * Math.PI) / 180) *
      Math.cos((latitudeB * Math.PI) / 180) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(a));
}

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

export class MockMapsNotFoundError extends Error {
  constructor(query) {
    super(`Mock destination not found: ${query}`);
    this.name = "MockMapsNotFoundError";
    this.code = "NOT_FOUND";
  }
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

    throw new MockMapsNotFoundError(text);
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

    const isAvalonFixture =
      coordinates.length === 2 &&
      haversineMeters(coordinates[0], [-52.754352, 47.561377]) < 100 &&
      haversineMeters(coordinates[1], [-52.7126, 47.5605]) < 100;
    if (isAvalonFixture) {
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
    }

    let distanceMeters = 0;
    for (let index = 1; index < coordinates.length; index += 1) {
      distanceMeters += haversineMeters(coordinates[index - 1], coordinates[index]);
    }
    const durationSeconds = distanceMeters / 8.333333;

    return {
      source: `${SIMULATED_SOURCE} (deterministic straight-line estimate)`,
      distanceMeters,
      durationSeconds,
      geometry: {
        type: "LineString",
        coordinates,
      },
    };
  },
};

assertMapsAdapter(mockMapsAdapter);

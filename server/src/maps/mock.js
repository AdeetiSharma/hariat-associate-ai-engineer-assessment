import { haversineMeters } from "./distance.js";
import { assertMapsAdapter } from "./mapsAdapter.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const SIMULATED_SOURCE = "Simulated";
const MOCK_SPEED_METERS_PER_SECOND = 8.333333;
// Each category gets its own spot so simulated stops do not overlap.
const NEARBY_OFFSETS = {
  gas: [0.005, 0.005],
  pharmacy: [0.008, -0.005],
  coffee: [-0.004, 0.008],
};
const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const fixturesDirectory = resolve(moduleDirectory, "../../../evals/fixtures");

function readFixture(name) {
  const fixture = readFileSync(resolve(fixturesDirectory, name), "utf8");
  return JSON.parse(fixture.replace(/^\uFEFF/, ""));
}

function findAvalonFeature(text) {
  if (!/avalon mall/i.test(text)) {
    return null;
  }

  return readFixture("avalon-mall-geocode.json").features?.find((feature) =>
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

  async autocompletePlaces(text) {
    const isAvalonPrefix = "avalon mall".startsWith(text.trim().toLowerCase());
    if (!isAvalonPrefix && !findAvalonFeature(text)) return { source: SIMULATED_SOURCE, places: [] };

    const { source, ...place } = await mockMapsAdapter.geocodePlace("Avalon Mall");
    return { source, places: [place] };
  },

  async searchNearbyPlaces({ latitude, longitude, category }) {
    const [latitudeOffset, longitudeOffset] = NEARBY_OFFSETS[category] ?? [0.01, 0.01];
    return {
      source: SIMULATED_SOURCE,
      places: [
        {
          name: `Simulated ${category ?? "point of interest"}`,
          latitude: latitude + latitudeOffset,
          longitude: longitude + longitudeOffset,
          providerPlaceId: `simulated-nearby-${category ?? "place"}`,
        },
      ],
    };
  },

  async computeDurationMatrix(coordinates) {
    return coordinates.map((from) =>
      coordinates.map((to) => haversineMeters(from, to) / MOCK_SPEED_METERS_PER_SECOND));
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
    const durationSeconds = distanceMeters / MOCK_SPEED_METERS_PER_SECOND;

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

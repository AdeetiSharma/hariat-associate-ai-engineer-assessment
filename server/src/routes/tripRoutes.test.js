import express from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "../db/pool.js";
import { tripsRouter } from "./tripRoutes.js";

describe("trips API", () => {
  let server;
  let url;

  beforeAll(async () => {
    const app = express().use(express.json()).use(tripsRouter);
    await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    url = `http://127.0.0.1:${server.address().port}/`;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  function mockDatabase() {
    const rows = [];
    const query = vi.fn(async (sql, values) => {
      if (sql.includes("INSERT INTO stops")) {
        const [id, , position, place_name, latitude, longitude, source] = values;
        rows.push({ id, position, place_name, latitude, longitude, source });
      }
      if (sql.includes("FROM stops")) return { rows, rowCount: rows.length };
      if (sql.includes("WHERE id = $1") || sql.includes("ORDER BY created_at")) return { rows: [{ id: "trip" }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    vi.spyOn(pool, "query").mockImplementation(query);
    vi.spyOn(pool, "connect").mockResolvedValue({ query, release() {} });
    return { query, rows };
  }

  const save = (body) => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "key" },
    body: JSON.stringify(body),
  });
  const trip = {
    requestText: "Gas and coffee, then Avalon Mall",
    destination: { name: "Avalon Mall", latitude: 47.56, longitude: -52.75, source: "HeiGIT" },
  };

  it("saves stops in visiting order before the destination and lists them in history", async () => {
    mockDatabase();
    const response = await save({
      ...trip, stops: [{ name: "Irving", source: "POI" }, { name: "Jumping Bean", source: "POI" }],
    });
    expect(response.status).toBe(201);

    const { trips } = await (await fetch(url)).json();
    expect(trips[0].stops.map(({ position, place_name, source }) => [position, place_name, source])).toEqual([
      [0, "Irving", "POI"], [1, "Jumping Bean", "POI"], [2, "Avalon Mall", "HeiGIT"],
    ]);
  });

  it("never stores origin, route line or stop coordinates", async () => {
    const { query, rows } = mockDatabase();
    await save({
      ...trip,
      origin: { latitude: 11.111, longitude: 22.222 },
      stops: [{ name: "Irving", source: "POI", coordinates: { latitude: 33.333, longitude: 44.444 } }],
      route: { distanceMeters: 1, durationSeconds: 2, geometry: { coordinates: [[55.555, 66.666]] } },
    });

    expect(rows[0]).toMatchObject({ place_name: "Irving", latitude: null, longitude: null });
    expect(JSON.stringify(query.mock.calls)).not.toMatch(/11\.111|22\.222|33\.333|44\.444|55\.555|66\.666/);
  });

  it("still accepts trips without stops and rejects invalid ones", async () => {
    const { rows } = mockDatabase();
    expect((await save(trip)).status).toBe(201);
    expect(rows).toHaveLength(1);
    expect((await save({ ...trip, stops: [{ name: "No source" }] })).status).toBe(400);
  });
});

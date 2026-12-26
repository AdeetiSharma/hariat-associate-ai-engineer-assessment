import express from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mockMapsAdapter } from "../maps/mock.js";
import { orsMapsAdapter } from "../maps/ors.js";
import { mapsRouter } from "./mapsRoutes.js";

describe("POST /api/maps/geocode", () => {
  const originalProvider = process.env.MAPS_PROVIDER;
  let server;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (originalProvider === undefined) delete process.env.MAPS_PROVIDER;
    else process.env.MAPS_PROVIDER = originalProvider;
    await new Promise((resolve) => server.close(resolve));
  });

  it("returns 409 with suggestions when there is no exact match", async () => {
    process.env.MAPS_PROVIDER = "ors";
    const candidates = [{ name: "Avalon Street, NL, Canada", latitude: 47.5, longitude: -52.7, providerPlaceId: null }];
    vi.spyOn(orsMapsAdapter, "geocodePlace").mockResolvedValue({ source: "Test", candidates });
    const app = express().use(express.json()).use(mapsRouter);
    await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });

    const response = await fetch(`http://127.0.0.1:${server.address().port}/geocode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Avalon" }),
    });
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toContain("No exact match");
    expect(body.candidates).toEqual([{ ...candidates[0], source: "Test" }]);
  });
});

describe("GET /api/maps/autocomplete", () => {
  const originalProvider = process.env.MAPS_PROVIDER;
  let server;
  let baseUrl;

  beforeAll(async () => {
    process.env.MAPS_PROVIDER = "mock";
    await new Promise((resolve) => { server = express().use(mapsRouter).listen(0, "127.0.0.1", resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}/autocomplete`;
  });

  afterAll(async () => {
    if (originalProvider === undefined) delete process.env.MAPS_PROVIDER;
    else process.env.MAPS_PROVIDER = originalProvider;
    await new Promise((resolve) => server.close(resolve));
  });

  it("returns labelled suggestions with coordinates", async () => {
    const { suggestions } = await (await fetch(`${baseUrl}?text=ava`)).json();

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ name: "Avalon Mall, NL, Canada", latitude: 47.561377 });
    expect(suggestions[0].source).toContain("Simulated");
  });

  it("requires 3 characters and returns an empty list when nothing matches", async () => {
    expect((await fetch(`${baseUrl}?text=av`)).status).toBe(400);
    expect((await fetch(baseUrl)).status).toBe(400);
    expect(await (await fetch(`${baseUrl}?text=zzz`)).json()).toEqual({ suggestions: [] });
  });

  it("reports a provider failure", async () => {
    const spy = vi.spyOn(mockMapsAdapter, "autocompletePlaces").mockRejectedValue(new Error("down"));
    expect((await fetch(`${baseUrl}?text=ava`)).status).toBe(502);
    spy.mockRestore();
  });

  it("limits how often one client can ask", async () => {
    const statuses = [];
    for (let batch = 0; batch < 10; batch += 1) {
      const responses = await Promise.all(Array.from({ length: 10 }, () => fetch(`${baseUrl}?text=ava`)));
      statuses.push(...responses.map(({ status }) => status));
    }
    expect(statuses).toContain(200);
    expect(statuses).toContain(429);
  });
});

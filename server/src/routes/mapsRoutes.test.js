import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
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

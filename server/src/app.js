import cors from "cors";
import express from "express";
import "dotenv/config";
import { pool } from "./db/pool.js";
import { mapsRouter } from "./routes/mapsRoutes.js";
import { planRouter } from "./routes/planRoutes.js";
import { tripsRouter } from "./routes/tripRoutes.js";

export const app = express();

app.use(cors());
app.use(express.json());

app.use("/api/maps", mapsRouter);
app.use("/api/plan", planRouter);
app.use("/api/trips", tripsRouter);

app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.get("/health/database", async (_request, response) => {
  try {
    await pool.query("SELECT 1");
    response.json({ status: "ok", database: "connected" });
  } catch {
    response.status(503).json({ status: "error", database: "unreachable" });
  }
});

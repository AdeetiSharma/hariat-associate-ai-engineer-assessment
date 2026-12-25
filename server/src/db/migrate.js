import { pool } from "./pool.js";

let stopSourceReady = null;

// Databases created before stops had a source need the column added. This runs on
// first use, not at startup, so it also works if the database comes up later.
export function ensureStopSourceColumn() {
  stopSourceReady ??= pool
    .query("ALTER TABLE stops ADD COLUMN IF NOT EXISTS source TEXT")
    .catch((error) => {
      stopSourceReady = null;
      throw error;
    });
  return stopSourceReady;
}

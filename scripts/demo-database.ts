import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/db/database.ts";

/** Opens the demo database, or stops the program with a hint if it was not seeded. */
export function openDemoDatabase(): DatabaseSync {
  const path = "data/parcelwren.db";
  const db = existsSync(path) ? openDatabase(path) : null;

  // Also catches a database seeded before the service_status table existed.
  if (!db?.prepare("SELECT 1 FROM service_status").get()) {
    console.error("Demo data is missing or out of date. Run: npm run seed");
    process.exit(1);
  }
  return db;
}

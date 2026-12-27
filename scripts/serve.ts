import { existsSync } from "node:fs";
import { createApiServer } from "../src/api/server.ts";
import { openDatabase } from "../src/db/database.ts";

const path = "data/parcelwren.db";
const db = existsSync(path) ? openDatabase(path) : null;

// Also catches a database seeded before the service_status table existed.
if (!db?.prepare("SELECT 1 FROM service_status").get()) {
  console.error("Demo data is missing or out of date. Run: npm run seed");
  process.exit(1);
}

// The API has no sign-in yet, so it listens on this computer only.
const port = Number(process.env.PORT ?? 3000);
createApiServer(db).listen(port, "127.0.0.1", () => console.log(`API ready on http://127.0.0.1:${port}`));

import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/db/database.ts";
import { TABLES, seed } from "../src/db/seed.ts";

mkdirSync("data", { recursive: true });
const path = "data/parcelwren.db";

// Demo data is disposable: drop old tables so schema changes always apply.
const old = new DatabaseSync(path);
for (const table of TABLES) old.exec(`DROP TABLE IF EXISTS ${table}`);
old.close();

const db = openDatabase(path);
seed(db, new Date());
db.close();
console.log("Created data/parcelwren.db");

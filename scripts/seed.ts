import { mkdirSync } from "node:fs";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

mkdirSync("data", { recursive: true });
const db = openDatabase("data/parcelwren.db");
seed(db, new Date());
db.close();
console.log("Created data/parcelwren.db");

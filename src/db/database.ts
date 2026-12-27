import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const schema = readFileSync(resolve(import.meta.dirname, "schema.sql"), "utf8");

/** Opens a database file, or an in-memory one by default, and creates missing tables. */
export function openDatabase(path = ":memory:"): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schema);
  return db;
}

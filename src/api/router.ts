import type { DatabaseSync } from "node:sqlite";

export interface ApiResponse {
  status: number;
  body: unknown;
}

interface Collection {
  table: string;
  /** Column that names one item, or null if single items cannot be fetched. */
  id: string | null;
  /** Allowed query filters. A list limits the values; null accepts any value. */
  filters: Record<string, readonly string[] | null>;
}

// Table and column names in SQL come only from this list, never from the request.
const COLLECTIONS = new Map<string, Collection>([
  ["export-jobs", { table: "export_jobs", id: "id", filters: { status: ["queued", "processing", "completed", "failed"] } }],
  ["sync-jobs", { table: "sync_jobs", id: "id", filters: { status: ["pending", "running", "completed", "failed"] } }],
  ["api-requests", { table: "api_requests", id: "id", filters: { status: null } }],
  ["logs", {
    table: "logs",
    id: null,
    filters: {
      service: ["exports", "sync", "auth", "api", "dashboard"],
      level: ["info", "warn", "error"],
      ref_id: null,
    },
  }],
]);

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const ok = (body: unknown): ApiResponse => ({ status: 200, body });
const fail = (status: number, error: string, message: string): ApiResponse => ({ status, body: { error, message } });
const notFound = (message: string) => fail(404, "not_found", message);
const invalid = (message: string) => fail(400, "invalid_request", message);

/** Answers one GET request. Every customer query is limited to the account in the path. */
export function route(db: DatabaseSync, target: string): ApiResponse {
  let segments: string[];
  let query: URLSearchParams;
  try {
    const url = new URL(target, "http://localhost");
    segments = url.pathname.split("/").slice(1).map(decodeURIComponent);
    query = url.searchParams;
  } catch {
    return invalid("The URL is malformed");
  }

  const [root, accountId, resource, itemId] = segments;
  if (root === "service-status" && segments.length === 1) return serviceStatus(db, query);
  if (root !== "accounts" || !accountId || segments.length > 4) return notFound("Unknown path");

  const account = db.prepare("SELECT * FROM accounts WHERE id = ?").get(accountId);
  if (!account) return notFound(`Account ${accountId} does not exist`);

  const collection = COLLECTIONS.get(resource ?? "");
  if (collection && itemId === undefined) return list(db, collection, accountId, query);

  // Only lists take parameters. Ignoring one here would hide a mistake from the caller.
  const [unexpected] = query.keys();
  if (unexpected !== undefined) return invalid(`Unknown parameter: ${unexpected}`);

  if (resource === undefined) return ok(account);
  if (resource === "sso" && itemId === undefined) {
    const config = db.prepare("SELECT * FROM sso_configs WHERE account_id = ?").get(accountId);
    return config ? ok(config) : notFound(`SSO is not configured for ${accountId}`);
  }
  if (collection?.id && itemId) {
    const item = db
      .prepare(`SELECT * FROM ${collection.table} WHERE account_id = ? AND ${collection.id} = ?`)
      .get(accountId, itemId);
    return item ? ok(item) : notFound(`${itemId} does not exist in ${accountId}`);
  }
  return notFound("Unknown path");
}

/** Newest first. `has_more` tells the caller that older rows were left out. */
function list(db: DatabaseSync, collection: Collection, accountId: string, query: URLSearchParams): ApiResponse {
  const where = ["account_id = ?"];
  const values: string[] = [accountId];
  let limit = DEFAULT_LIMIT;

  for (const [name, value] of query) {
    if (query.getAll(name).length > 1) return invalid(`${name} may be given only once`);
    if (name === "limit") {
      limit = /^\d+$/.test(value) ? Number(value) : 0;
      if (limit < 1 || limit > MAX_LIMIT) return invalid(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
      continue;
    }
    if (!Object.hasOwn(collection.filters, name)) return invalid(`Unknown parameter: ${name}`);
    const allowed = collection.filters[name];
    if (allowed && !allowed.includes(value)) return invalid(`${name} must be one of: ${allowed.join(", ")}`);
    where.push(`${name} = ?`);
    values.push(value);
  }

  const rows = db
    .prepare(`SELECT * FROM ${collection.table} WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(...values, limit + 1);
  return ok({ data: rows.slice(0, limit), has_more: rows.length > limit });
}

/** Platform-wide health, the same for every customer. `?service=` narrows it to one service. */
function serviceStatus(db: DatabaseSync, query: URLSearchParams): ApiResponse {
  const names = [...query.keys()];
  const unexpected = names.find((name) => name !== "service");
  if (unexpected !== undefined) return invalid(`Unknown parameter: ${unexpected}`);
  if (names.length > 1) return invalid("service may be given only once");

  const rows = db.prepare("SELECT * FROM service_status ORDER BY service").all();
  const service = query.get("service");
  if (service === null) return ok({ data: rows });

  const match = rows.filter((row) => row.service === service);
  if (match.length > 0) return ok({ data: match });
  return invalid(`service must be one of: ${rows.map((row) => row.service).join(", ")}`);
}

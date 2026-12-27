import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApiServer } from "../src/api/server.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

const db = openDatabase();
seed(db, new Date("2027-01-15T10:00:00.000Z"));
const server = createApiServer(db);
let base = "";

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function get(path: string, status = 200): Promise<any> {
  const response = await fetch(base + path);
  const body = await response.json();
  assert.equal(response.status, status, `${path}: ${JSON.stringify(body)}`);
  return body;
}
const ids = (body: any) => body.data.map((row: any) => row.id);

test("returns one account", async () => {
  assert.deepEqual(await get("/accounts/acc_juniper"), { id: "acc_juniper", name: "Juniper & Oak", plan: "growth" });
});

test("scenario 1: finds the stuck export and the log that explains it", async () => {
  assert.deepEqual(ids(await get("/accounts/acc_juniper/export-jobs")), ["exp_1042", "exp_1038"]);
  assert.deepEqual(ids(await get("/accounts/acc_juniper/export-jobs?status=processing")), ["exp_1042"]);
  assert.equal((await get("/accounts/acc_juniper/export-jobs/exp_1042")).progress, 96);
  const logs = await get("/accounts/acc_juniper/logs?service=exports&level=error&ref_id=exp_1042");
  assert.deepEqual(logs.data.map((log: any) => log.error_code), ["ATTACHMENT_TIMEOUT"]);
});

test("scenario 2: returns SSO settings, or 404 when SSO is not set up", async () => {
  assert.equal((await get("/accounts/acc_harbor/sso")).entity_id, "urn:parcelwren:harbor-lane-toys");
  assert.match((await get("/accounts/acc_pixel/sso", 404)).message, /not configured/);
});

test("scenario 3: finds the waiting sync job", async () => {
  assert.deepEqual(ids(await get("/accounts/acc_northfern/sync-jobs?status=pending")), ["syn_2207"]);
  assert.equal((await get("/accounts/acc_northfern/sync-jobs/syn_2207")).records_synced, 0);
});

test("scenario 4: finds the rejected API requests", async () => {
  assert.deepEqual(ids(await get("/accounts/acc_pixel/api-requests?status=422")), ["req_7003", "req_7002"]);
  assert.match((await get("/accounts/acc_pixel/api-requests/req_7002")).request_body, /"1,5"/);
});

test("never returns rows of another account", async () => {
  for (const [resource, item] of [["export-jobs", "exp_1042"], ["sync-jobs", "syn_2208"], ["api-requests", "req_7002"]]) {
    await get(`/accounts/acc_harbor/${resource}/${item}`, 404);
    assert.deepEqual(await get(`/accounts/acc_harbor/${resource}`), { data: [], has_more: false });
  }
  const logs = await get("/accounts/acc_copper/logs");
  assert.ok(logs.data.every((log: any) => log.account_id === "acc_copper"));
  assert.deepEqual((await get("/accounts/acc_harbor/logs?ref_id=exp_1042")).data, []);
});

test("limit shortens a list and says that more rows exist", async () => {
  const first = await get("/accounts/acc_juniper/logs?limit=1");
  assert.equal(first.data[0].error_code, "ATTACHMENT_TIMEOUT");
  assert.equal(first.has_more, true);
  assert.equal((await get("/accounts/acc_juniper/logs?limit=3")).has_more, false);
});

test("rejects bad parameters instead of ignoring them", async () => {
  for (const query of ["status=stuck", "state=failed", "limit=0", "limit=201", "limit=x", "status=failed&status=queued", "constructor=x"]) {
    await get(`/accounts/acc_juniper/export-jobs?${query}`, 400);
  }
  await get("/accounts/acc_juniper?status=x", 400);
  await get("/accounts/%zz", 400);
});

test("treats SQL in a request as plain text", async () => {
  await get(`/accounts/${encodeURIComponent("' OR 1=1 --")}`, 404);
  const logs = await get(`/accounts/acc_juniper/logs?ref_id=${encodeURIComponent("' OR 1=1 --")}`);
  assert.deepEqual(logs.data, []);
});

test("unknown accounts and paths return 404", async () => {
  for (const path of ["/", "/accounts", "/accounts/acc_missing/logs", "/accounts/acc_juniper/users", "/accounts/acc_juniper/logs/1"]) {
    assert.equal((await get(path, 404)).error, "not_found");
  }
});

test("service status covers every service and shows no outage in the demo data", async () => {
  const { data } = await get("/service-status");
  assert.deepEqual(data.map((row: any) => row.service), ["api", "auth", "dashboard", "exports", "sync"]);
  assert.ok(data.every((row: any) => row.status === "operational"));
});

test("service status reports an incident for one service", async () => {
  db.exec("SAVEPOINT incident");
  try {
    db.exec("UPDATE service_status SET status = 'degraded', message = 'Exports are slow' WHERE service = 'exports'");
    const { data } = await get("/service-status?service=exports");
    assert.equal(data.length, 1);
    assert.equal(data[0].status, "degraded");
    assert.equal(data[0].message, "Exports are slow");
  } finally {
    db.exec("ROLLBACK TO incident; RELEASE incident");
  }
  await get("/service-status?service=billing", 400);
  await get("/service-status?name=exports", 400);
});

test("the API is read-only", async () => {
  const response = await fetch(`${base}/accounts/acc_juniper/export-jobs`, { method: "POST" });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
});

test("an unexpected failure returns 500 without internal details", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  t.mock.method(db, "prepare", () => {
    throw new Error("secret detail");
  });
  const body = await get("/service-status", 500);
  assert.equal(logged.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(body), /secret/);
});

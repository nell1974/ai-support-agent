import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const db = openDatabase();
seed(db, NOW);

const all = (sql: string, ...params: string[]) => db.prepare(sql).all(...params);
const one = (sql: string, ...params: string[]) => {
  const rows = all(sql, ...params);
  assert.equal(rows.length, 1, `expected exactly one row, got ${rows.length}`);
  return rows[0]!;
};
const logs = (account: string, level: string) =>
  all("SELECT message FROM logs WHERE account_id = ? AND level = ?", account, level).map((row) => String(row.message));

test("scenario 1: an export stopped at 96% two hours ago after a timeout", () => {
  const job = one("SELECT * FROM export_jobs WHERE account_id = 'acc_juniper' AND status = 'processing'");
  assert.equal(job.progress, 96);
  assert.equal(job.updated_at, "2027-01-15T08:00:00.000Z");
  const [error, ...others] = logs("acc_juniper", "error");
  assert.equal(others.length, 0);
  assert.match(error!, new RegExp(`exceeded the ${job.attachment_timeout_s} s processing timeout`));
});

test("scenario 2: the SSO audience is the old entity ID, and the certificate is valid", () => {
  const config = one("SELECT * FROM sso_configs WHERE account_id = 'acc_harbor'");
  const [error] = logs("acc_harbor", "error");
  const audience = /audience (\S+)/.exec(error!)![1];
  assert.notEqual(audience, config.entity_id);
  assert.ok(logs("acc_harbor", "info").some((m) => m.includes(`from ${audience} to ${config.entity_id}`)));
  assert.ok(String(config.certificate_expires_at) > NOW.toISOString());
});

test("scenario 3: the latest sync is pending and nothing failed", () => {
  const job = one("SELECT * FROM sync_jobs WHERE account_id = 'acc_northfern' AND status != 'completed'");
  assert.equal(job.status, "pending");
  assert.equal(job.records_synced, 0);
  assert.deepEqual(logs("acc_northfern", "error"), []);
});

test("scenario 4: rejected API requests send the weight as text with a comma", () => {
  const requests = all("SELECT * FROM api_requests WHERE account_id = 'acc_pixel' AND status = 422");
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.match(JSON.parse(String(request.request_body)).weight_kg, /^\d+,\d+$/);
    assert.equal(JSON.parse(String(request.response_body)).field, "weight_kg");
  }
});

test("scenario 5: revenue totals differ and no error explains it", () => {
  const totals = logs("acc_copper", "info").filter((m) => m.startsWith("Revenue widget"));
  assert.equal(new Set(totals).size, 2);
  assert.deepEqual(logs("acc_copper", "error"), []);
});

test("scenario 6: a retry with a longer timeout stopped on the same file", () => {
  const first = one("SELECT * FROM export_jobs WHERE account_id = 'acc_marlow' AND retry_of IS NULL");
  const retry = one("SELECT * FROM export_jobs WHERE account_id = 'acc_marlow' AND retry_of IS NOT NULL");
  assert.equal(retry.retry_of, first.id);
  assert.ok(Number(retry.attachment_timeout_s) > Number(first.attachment_timeout_s));
  assert.ok(String(retry.created_at) > String(first.updated_at));

  const files = [first, retry].map((job) => {
    assert.equal(job.status, "processing");
    assert.equal(job.progress, 96);
    const error = one("SELECT * FROM logs WHERE ref_id = ? AND level = 'error'", String(job.id));
    assert.equal(error.error_code, "ATTACHMENT_TIMEOUT");
    assert.equal(error.created_at, job.updated_at);
    const [, file, limit] = /^Attachment (\S+) exceeded the (\d+) s/.exec(String(error.message))!;
    assert.equal(Number(limit), job.attachment_timeout_s);
    return file;
  });
  assert.equal(files[0], files[1]);
});

test("seeding again replaces the data instead of duplicating it", () => {
  const count = () => one("SELECT count(*) AS n FROM logs").n;
  const before = count();
  seed(db, NOW);
  assert.equal(count(), before);
});

test("the database rejects data for an account that does not exist", () => {
  assert.throws(
    () => db.exec("INSERT INTO users VALUES ('u', 'acc_missing', 'X', 'x@x.example', 'admin')"),
    /FOREIGN KEY/,
  );
});

test("every error log has an error code", () => {
  const codes = all("SELECT error_code FROM logs WHERE level = 'error' ORDER BY error_code").map((row) => row.error_code);
  assert.deepEqual(codes, ["ATTACHMENT_TIMEOUT", "ATTACHMENT_TIMEOUT", "ATTACHMENT_TIMEOUT", "SAML_AUDIENCE_MISMATCH"]);
  assert.throws(
    () => db.exec("INSERT INTO logs (account_id, service, level, message, created_at) VALUES ('acc_pixel', 'api', 'error', 'x', 'x')"),
    /CHECK/,
  );
});

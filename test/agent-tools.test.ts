import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { ActionRefused, proposeRetry, runRetry } from "../src/agent/actions.ts";
import { type Customer, signIn } from "../src/agent/customer.ts";
import { TOOLS, runTool } from "../src/agent/tools.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
let db: DatabaseSync;
let maya: Customer;
let ines: Customer;

beforeEach(() => {
  db = openDatabase();
  seed(db, NOW);
  maya = signIn(db, "maya@juniper.example")!;
  ines = signIn(db, "ines@marlow.example")!;
});

const jobs = () => db.prepare("SELECT * FROM export_jobs ORDER BY id").all();

test("sign-in takes the account from the user's record", () => {
  assert.deepEqual(maya, { userId: "usr_maya", name: "Maya Lind", accountId: "acc_juniper", accountName: "Juniper & Oak" });
  assert.equal(signIn(db, "nobody@juniper.example"), undefined);
});

test("no tool lets the model choose an account", () => {
  for (const tool of TOOLS) {
    assert.doesNotMatch(JSON.stringify(tool.input_schema), /account/i, tool.name);
    assert.equal(tool.input_schema.additionalProperties, false, tool.name);
  }
});

test("tools return only the signed-in customer's rows, whatever the model asks for", () => {
  // Marlow's job and account, asked for while signed in as Juniper & Oak.
  const attempts: [string, Record<string, unknown>][] = [
    ["list_export_jobs", { account_id: "acc_marlow" }],
    ["get_logs", { service: "exports", ref_id: null, account_id: "acc_marlow" }],
    ["get_logs", { service: "exports", ref_id: "exp_1051" }],
    ["get_logs", { service: "exports", ref_id: "x&account_id=acc_marlow" }],
    ["get_logs", { service: "exports&ref_id=exp_1051", ref_id: null }],
    ["list_api_requests", { account_id: "acc_pixel" }],
    ["propose_export_retry", { export_id: "exp_1051" }],
    ["propose_export_retry", { export_id: "' OR 1=1 --" }],
  ];
  for (const [name, input] of attempts) {
    const { content, action } = runTool(db, maya, name, input);
    assert.doesNotMatch(content, /acc_marlow|glaze-photos|acc_pixel|req_700/, `${name} ${JSON.stringify(input)}`);
    assert.equal(action, undefined);
  }
  assert.match(runTool(db, maya, "list_export_jobs", {}).content, /exp_1042/);
});

test("logs explain the stuck export", () => {
  const { content, isError } = runTool(db, maya, "get_logs", { service: "exports", ref_id: "exp_1042" });
  assert.equal(isError, false);
  assert.match(content, /ATTACHMENT_TIMEOUT/);
});

test("rejected API requests come with what was sent and what was wrong", () => {
  const { content, isError } = runTool(db, signIn(db, "leo@pixel.example")!, "list_api_requests", {});
  assert.equal(isError, false);
  const { data } = JSON.parse(content) as { data: Record<string, unknown>[] };
  assert.deepEqual(data.map(({ id, status }) => [id, status]), [["req_7003", 422], ["req_7002", 422], ["req_7001", 200]]);
  assert.match(String(data[0]!.request_body), /"weight_kg":"0,8"/);
  assert.match(String(data[0]!.response_body), /must be a number/);
  assert.deepEqual(JSON.parse(runTool(db, maya, "list_api_requests", {}).content), { data: [], has_more: false });
});

test("bad tool calls become errors the model can read", () => {
  for (const [name, input] of [["get_logs", { service: "billing", ref_id: null }], ["get_logs", null], ["delete_account", {}]] as const) {
    assert.equal(runTool(db, maya, name, input).isError, true);
  }
});

test("proposing a retry describes it and changes nothing", () => {
  const before = jobs();
  const { content, action } = runTool(db, maya, "propose_export_retry", { export_id: "exp_1042" });
  assert.match(content, /^Not started/);
  assert.equal(action?.summary, "Start the products export exp_1042 again from the beginning, with 600 seconds allowed per attachment instead of 120.");
  assert.deepEqual(jobs(), before);
});

test("a confirmed retry adds one queued job and a log, and leaves the old job alone", () => {
  const before = jobs();
  const newId = runRetry(db, maya, proposeRetry(db, maya, "exp_1042"), NOW);
  const added = jobs().filter((job) => !before.some((old) => old.id === job.id));
  assert.deepEqual(added.map((job) => ({ ...job })), [{
    id: newId, account_id: "acc_juniper", kind: "products", status: "queued", progress: 0,
    attachment_timeout_s: 600, retry_of: "exp_1042", created_at: NOW.toISOString(), updated_at: NOW.toISOString(),
  }]);
  assert.equal(jobs().length, before.length + 1);
  assert.match(runTool(db, maya, "get_logs", { service: "exports", ref_id: newId }).content, /confirmed by usr_maya/);
});

test("scenario 6: neither the export nor its failed retry can be retried again", () => {
  assert.throws(() => proposeRetry(db, ines, "exp_1051"), /already retried as exp_1053/);
  assert.throws(() => proposeRetry(db, ines, "exp_1053"), /already a retry of exp_1051.*a person must investigate/);
});

test("a retry is refused when a longer timeout would not help", () => {
  assert.throws(() => proposeRetry(db, maya, "exp_1038"), /is completed/);
  db.exec("UPDATE export_jobs SET attachment_timeout_s = 600 WHERE id = 'exp_1042'");
  assert.throws(() => proposeRetry(db, maya, "exp_1042"), /Nothing shows/);
  db.exec("UPDATE export_jobs SET attachment_timeout_s = 120 WHERE id = 'exp_1042'; DELETE FROM logs WHERE ref_id = 'exp_1042'");
  assert.throws(() => proposeRetry(db, maya, "exp_1042"), /Nothing shows/);
});

test("the rules are checked again when the retry runs, so it cannot run twice", () => {
  const action = proposeRetry(db, maya, "exp_1042");
  runRetry(db, maya, action, NOW);
  const after = jobs();
  assert.throws(() => runRetry(db, maya, action, NOW), ActionRefused);
  assert.throws(() => runRetry(db, ines, action, NOW), /does not exist in this account/);
  assert.deepEqual(jobs(), after);
});

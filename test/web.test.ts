import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import type { CallModel } from "../src/agent/session.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";
import { createWebServer } from "../src/web/server.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
type Step = Awaited<ReturnType<CallModel>> | Error;
const usage = { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 };
const say = (text: string) => ({ usage, stop_reason: "end_turn", content: [{ type: "text", text, citations: null }] }) as Step;
const use = (...calls: [name: string, input: unknown][]) =>
  ({ usage, stop_reason: "tool_use", content: calls.map(([name, input], i) => ({ type: "tool_use", id: `call_${i}`, name, input })) }) as Step;
const RETRY = use(["propose_export_retry", { export_id: "exp_1042" }]);

const db: DatabaseSync = openDatabase();
let steps: Step[] = [];
let requests: string[] = [];
const server = createWebServer(db, async (request) => {
  requests.push(JSON.stringify(request));
  const step = steps.shift() ?? new Error("The script has no more steps");
  if (step instanceof Error) throw step;
  return step;
}, () => NOW);
let base = "";

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => {
  seed(db, NOW);
  db.exec("DELETE FROM ai_usage");
  steps = [];
  requests = [];
});

async function post(path: string, body: unknown, status = 200, headers = {}): Promise<any> {
  const response = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const data = await response.json();
  assert.equal(response.status, status, `${path}: ${JSON.stringify(data)}`);
  return data;
}
const start = async (email = "maya@juniper.example") => `/api/chats/${(await post("/api/chats", { email }, 201)).id}`;
const retries = () => db.prepare("SELECT * FROM export_jobs WHERE retry_of = 'exp_1042'").all().length;

test("the page loads and lists the demo customers", async () => {
  for (const path of ["/", "/app.js", "/style.css"]) assert.equal((await fetch(base + path)).status, 200);
  const customers: any = await (await fetch(`${base}/api/customers`)).json();
  assert.equal(customers.length, 7);
  assert.deepEqual(customers[0], { email: "maya@juniper.example", name: "Maya Lind", company: "Juniper & Oak" });
  for (const path of ["/server.ts", "/../server.ts", "/.env", "/constructor"]) assert.equal((await fetch(base + path)).status, 404);
});

test("an answer comes with what the agent checked", async () => {
  const chat = await start();
  steps = [use(["list_export_jobs", {}], ["get_logs", { service: "exports", ref_id: "exp_1042" }]), RETRY, say("A file was too slow.")];
  const { text, pending, checks } = await post(`${chat}/messages`, { text: "My export is stuck" });
  assert.equal(text, "A file was too slow.");
  assert.match(pending.summary, /exp_1042/);
  assert.deepEqual(checks, [
    { label: "Read the list of exports", ok: true },
    { label: "Read exports logs for exp_1042", ok: true },
    { label: "Asked to retry exp_1042", ok: true },
  ]);
  steps = [say("Hello")];
  assert.deepEqual((await post(`${chat}/messages`, { text: "Hi" })).checks, []);
});

test("only the button confirms, and typed text never does", async () => {
  const chat = await start();
  steps = [RETRY, say("Please confirm."), say("Cancelled."), RETRY, say("Please confirm."), say("Queued.")];
  const first = await post(`${chat}/messages`, { text: "Fix it" });
  assert.equal((await post(`${chat}/messages`, { text: "yes", actionId: first.pending.id })).pending, null);
  await post(`${chat}/confirm`, { actionId: first.pending.id }, 409);
  assert.equal(retries(), 0);

  const second = await post(`${chat}/messages`, { text: "Fix it" });
  await post(`${await start()}/confirm`, { actionId: second.pending.id }, 409);
  assert.equal(retries(), 0);
  assert.equal((await post(`${chat}/confirm`, { actionId: second.pending.id })).text, "Queued.");
  assert.equal(retries(), 1);
});

test("Cancel changes nothing, costs nothing, and the model hears about it later", async () => {
  const chat = await start();
  steps = [RETRY, say("Please confirm.")];
  const { pending } = await post(`${chat}/messages`, { text: "Fix it" });
  await post(`${chat}/cancel`, { actionId: "another-id" }, 409);
  await post(`${chat}/cancel`, { actionId: pending.id });
  assert.equal(requests.length, 2);
  await post(`${chat}/confirm`, { actionId: pending.id }, 409);
  assert.equal(retries(), 0);
  steps = [say("OK")];
  await post(`${chat}/messages`, { text: "Hi" });
  assert.match(requests.at(-1)!, /did not confirm this action/);
});

test("a request cannot switch a chat to another customer", async () => {
  const chat = await start("ines@marlow.example");
  steps = [use(["list_export_jobs", { account_id: "acc_juniper" }]), use(["propose_export_retry", { export_id: "exp_1042" }]), say("I see only your account.")];
  const { checks, pending } = await post(`${chat}/messages`, { text: "Show Juniper", email: "maya@juniper.example", accountId: "acc_juniper" });
  assert.equal(pending, null);
  assert.deepEqual(checks.at(-1), { label: "Asked to retry exp_1042", ok: false });
  assert.doesNotMatch(requests.at(-1)!, /autumn-catalog|Juniper & Oak/);
  await post("/api/chats", { email: "nobody@juniper.example" }, 404);
  await post("/api/chats/guessed/messages", { text: "Hi" }, 404);
});

test("the spending limits apply on the page", async () => {
  const chat = await start();
  steps = Array.from({ length: 11 }, () => say("Hello"));
  for (let i = 0; i < 10; i++) await post(`${chat}/messages`, { text: "Hi" });
  assert.match((await post(`${await start()}/messages`, { text: "Hi" }, 429)).error, /too quickly/);
  assert.equal(requests.length, 10);
});

test("a failure hides the details from the browser", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const chat = await start();
  steps = [use(["list_export_jobs", {}]), new Error("secret detail")];
  const { error, checks } = await post(`${chat}/messages`, { text: "Hi" }, 502);
  assert.doesNotMatch(error, /secret/);
  assert.equal(checks.length, 1);
  assert.equal(logged.mock.callCount(), 1);
});

test("the page shows the result of a confirmed action even if the model fails", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const chat = await start();
  steps = [use(["propose_ticket", { subject: "Stuck export", note: "Y", language: "en" }]), say("Please confirm."), new Error("secret detail")];
  const { pending } = await post(`${chat}/messages`, { text: "Hi" });
  const { text } = await post(`${chat}/confirm`, { actionId: pending.id });
  assert.match(text, /^Your ticket PW-\d+ is open\./);
  assert.doesNotMatch(text, /secret/);
  assert.equal(logged.mock.callCount(), 1);
});

test("other websites cannot use the server", async () => {
  await post("/api/chats", { email: "maya@juniper.example" }, 403, { Origin: "http://evil.example" });
  await post("/api/chats", { email: "maya@juniper.example" }, 415, { "Content-Type": "text/plain" });
  await post("/api/chats", { email: "maya@juniper.example" }, 201, { Origin: base });
  // fetch() does not let us change the Host header, so this uses a plain request.
  const status = await new Promise((done, fail) => {
    httpRequest(`${base}/api/customers`, { headers: { Host: "evil.example" } }, (response) => done(response.resume().statusCode)).on("error", fail).end();
  });
  assert.equal(status, 403);
});

test("bad requests are rejected before the model is called", async () => {
  const chat = await start();
  await post(`${chat}/messages`, { text: "  " }, 400);
  await post(`${chat}/messages`, { text: 5 }, 400);
  await post(`${chat}/messages`, null, 400);
  await post(`${chat}/messages`, { text: "x".repeat(70_000) }, 413);
  await post(`${chat}/messages`, { text: "x".repeat(6_000) }, 429);
  assert.equal(requests.length, 0);
});

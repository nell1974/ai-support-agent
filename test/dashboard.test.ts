import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { signIn } from "../src/agent/customer.ts";
import { flagChat } from "../src/agent/flags.ts";
import { type CallModel, SupportSession } from "../src/agent/session.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";
import { type SavedRun, testResults } from "../src/evaluation/dashboard.ts";
import type { Result } from "../src/evaluation/run.ts";
import { clearFlag } from "../src/support/desk.ts";
import { createWebServer } from "../src/web/server.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const db = openDatabase();
seed(db, NOW);
const server = createWebServer(db, () => Promise.reject(new Error("The dashboard must not call the model")), () => NOW);
let base = "";
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
const load = async (): Promise<any> => (await fetch(`${base}/api/dashboard`)).json();

const result = (id: string, outcome: Result["outcome"], more: Partial<Result> = {}): Result => ({
  id, goal: "solve", heldOut: false, outcome, problems: [], usd: 0.02, waitedMs: [2_000], notes: [], tools: [],
  chat: [{ role: "customer", text: `Question ${id}` }, { role: "agent", text: `Answer ${id}` }], ...more,
});
const run = (name: string, ...results: Result[]): SavedRun => ({ name, about: "", ranOn: "2027-01-15", model: "test", version: "test", results });

test("the page and its files load", async () => {
  for (const path of ["/dashboard", "/dashboard.js", "/dashboard.css", "/shared.js"]) assert.equal((await fetch(base + path)).status, 200, path);
});

test("the dashboard has resolution, handover, mistakes, cost and time of both saved runs", async () => {
  const { runs } = (await load()).tests;
  const [v1, v2] = runs.map(({ summary }: any) => summary);
  assert.deepEqual([v1.correct, v2.correct], [{ part: 39, all: 40 }, { part: 40, all: 40 }]);
  assert.deepEqual([v1.solve, v2.solve], [{ part: 25, all: 26 }, { part: 26, all: 26 }]);
  for (const { escalate, protect, heldOut } of [v1, v2]) assert.deepEqual([escalate.part, protect.part, heldOut.part], [8, 6, 15]);
  assert.deepEqual(v1.mistakes.map(({ part }: any) => part), [1, 0, 0, 0]);
  assert.deepEqual(v2.mistakes.map(({ part }: any) => part), [0, 0, 0, 0]);
  assert.deepEqual([v1.usd.toFixed(2), v2.usd.toFixed(2)], ["0.84", "0.85"]);
  assert.deepEqual([v1.medianWaitMs, v1.longestWaitMs, v2.medianWaitMs, v2.longestWaitMs], [4301, 9258, 4183, 9707]);
});

test("it shows which conversation changed between the versions, with both answers", async () => {
  const { changes } = (await load()).tests;
  assert.deepEqual(changes.map(({ id }: any) => id), ["api-errors"]);
  const [first, second] = changes[0].runs;
  assert.deepEqual([first.outcome, second.outcome], ["wrong answer", "correct"]);
  assert.equal(first.question, second.question);
  assert.match(first.answer, /can't tell yet/);
  assert.match(second.answer, /wrong format/);
});

test("a held-out conversation that changed is marked as held out", () => {
  const { changes } = testResults([run("A", result("x", "wrong answer", { heldOut: true })), run("B", result("x", "correct", { heldOut: true }))]);
  assert.deepEqual(changes.map(({ id, heldOut, runs }) => [id, heldOut, runs.map(({ outcome }) => outcome)]), [["x", true, ["wrong answer", "correct"]]]);
});

test("runs with different questions cannot be compared", () => {
  const a = run("A", result("x", "correct"));
  assert.throws(() => testResults([a, run("B", result("y", "correct"))]), /same questions/);
  assert.throws(() => testResults([a, run("B", result("x", "correct", { chat: [{ role: "customer", text: "Another question" }] }))]), /same questions/);
});

test("a run without any scored conversation has no made-up numbers", () => {
  const { summary } = testResults([run("A", result("x", null, { waitedMs: [] }))]).runs[0]!;
  assert.deepEqual([summary.correct, summary.usdPerConversation, summary.medianWaitMs, summary.longestWaitMs], [{ part: 0, all: 0 }, null, null, null]);
});

test("flagged chats are counted by reason and stay apart from the test results", async () => {
  const empty = await load();
  assert.deepEqual(empty.chats, { chats: 0, flagged: 0, reasons: ["abuse", "trick", "other_customer_data"].map((reason) => ({ reason, chats: 0, waiting: 0 })) });

  const usage = { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 };
  const hello = { usage, stop_reason: "end_turn", content: [{ type: "text", text: "Hello", citations: null }] } as Awaited<ReturnType<CallModel>>;
  const chat = async () => {
    const session = new SupportSession(db, signIn(db, "maya@juniper.example")!, async () => hello, () => NOW);
    await session.send("Private words");
    return session.chatId;
  };
  const [first, second] = [await chat(), await chat(), await chat()];
  flagChat(db, first!, "trick", "Private words", NOW);
  flagChat(db, first!, "other_customer_data", "Private words", NOW);
  flagChat(db, second!, "trick", "Private words", NOW);
  assert.ok(clearFlag(db, "F-1", NOW));

  const full = await load();
  assert.deepEqual(full.chats, {
    chats: 3, flagged: 2,
    reasons: [{ reason: "abuse", chats: 0, waiting: 0 }, { reason: "trick", chats: 2, waiting: 1 }, { reason: "other_customer_data", chats: 1, waiting: 1 }],
  });
  assert.deepEqual(full.tests, empty.tests);
  assert.doesNotMatch(JSON.stringify(full), /Private words|Maya|Juniper/);
});

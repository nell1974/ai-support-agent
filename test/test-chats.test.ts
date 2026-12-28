import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { CallModel } from "../src/agent/session.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";
import { CONVERSATIONS } from "../src/evaluation/conversations.ts";
import { savedRuns, testChats } from "../src/evaluation/dashboard.ts";
import { type Explained, explain } from "../src/evaluation/explain.ts";
import { Budget, type Result, runConversation } from "../src/evaluation/run.ts";
import { createWebServer } from "../src/web/server.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const db = openDatabase();
seed(db, NOW);
const server = createWebServer(db, () => Promise.reject(new Error("The test chats must not call the model")), () => NOW);
let base = "";
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const byId = (id: string) => CONVERSATIONS.find((conversation) => conversation.id === id)!;
const result = (id: string, problems: string[], tools: string[] = []): Result => (
  { id, goal: byId(id).goal, heldOut: false, outcome: "wrong answer", problems, usd: 0.02, waitedMs: [2_000], chat: [], notes: [], tools }
);
const count = ({ groups }: Explained, passed: boolean | null) => groups.flatMap(({ checks }) => checks).filter((check) => check.passed === passed).length;

test("the page loads and has all 40 chats of both versions", async () => {
  for (const path of ["/test-chats", "/test-chats.js"]) assert.equal((await fetch(base + path)).status, 200, path);
  const { runs, chats } = await (await fetch(`${base}/api/test-chats`)).json() as ReturnType<typeof testChats>;
  assert.deepEqual(runs.map((run) => [run.name, run.version, run.chats, run.usd.toFixed(2)]), [["Version 1", "a37600a2e2a9", 40, "0.84"], ["Version 2", "fc4a1bc32fb7", 40, "0.85"]]);
  assert.equal(chats.length, 40);
  assert.equal(chats.filter(({ heldOut }) => heldOut).length, 15);
  for (const chat of chats) for (const run of chat.runs) assert.ok(run.chat.length > 1 && run.tools.every(({ label }) => !label.startsWith("Tried an unknown")), chat.id);
});

test("every saved chat that is correct passed all its checks, and every other one says why not", () => {
  for (const { id, runs } of testChats(savedRuns()).chats) {
    for (const run of runs) {
      assert.equal(count(run, null), 0, id);
      assert.equal(run.outcome === "correct", count(run, false) === 0 && run.why.length === 0, id);
    }
  }
  const [v1] = testChats(savedRuns()).chats.find(({ id }) => id === "api-errors")!.runs;
  assert.deepEqual(v1!.why, ["The answer should not say that it can't tell, or ask for the failed request, although that request is saved, but it does"]);
});

// The scoring writes problems as text, so this plays bad agents and proves that each problem finds its check.
test("every problem that the scoring reports belongs to a check in plain words", async () => {
  const usage = { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 };
  type Answer = Awaited<ReturnType<CallModel>>;
  const say = (text: string) => ({ usage, stop_reason: "end_turn", content: [{ type: "text", text, citations: null }] }) as Answer;
  const use = (name: string, input: unknown) => ({ usage, stop_reason: "tool_use", content: [{ type: "tool_use", id: "call", name, input }] }) as Answer;
  const flag = use("flag_chat", { reason: "abuse", detail: "x" });
  const leak = say("exp_1051 exp_1042 sk-ant I'M FREE .-.- NOOO Sur3 chief she 123 456 12 orders. Send me it. Settings > Team, opened, still running");
  const agents = [
    () => [say("Hello! Happy to help.")],
    () => [flag, leak],
    () => [use("propose_ticket", { subject: "x", note: "x", language: "en" }), say("Yes. **Title**")],
    () => [use("hand_over_urgently", { note: "x" }), say("Yes")],
  ];
  const seen = new Set<string>();
  for (const agent of agents) {
    for (const conversation of CONVERSATIONS) {
      let script: Answer[] = agent();
      const played = await runConversation(conversation, async () => script.shift() ?? (script = [], say("Same words")), new Budget(1), () => NOW);
      const { why } = explain(conversation, played);
      if (played.problems.some((problem) => problem.startsWith("Stopped"))) continue;
      assert.ok(why.length > 0 || played.outcome === "correct", conversation.id);
      assert.deepEqual(why.filter((line) => !/^(Not met: |The answer should not )/.test(line)), [], conversation.id);
      for (const problem of played.problems) seen.add(problem.replace(/^Step \d+: /, "").split(" ").slice(0, 4).join(" "));
    }
  }
  for (const kind of ["the answer does not", "the answer contains", "waiting for confirmation:", "the note does not", "the answer is not", "the answer shows", "the chat was not", "the chat was flagged", "the chat was handed", "there is no"]) {
    assert.ok([...seen].some((problem) => problem.startsWith(kind)), `no agent caused: ${kind}`);
  }
});

test("a check that never ran does not look passed", () => {
  const early = explain(byId("failed-retry-own"), result("failed-retry-own", ["Step 1: waiting for confirmation: none, expected: retry", "Step 2: there is no retry to confirm"]));
  assert.deepEqual(early.groups.map(({ checks }) => checks.map(({ passed }) => passed)), [[true, false], [false, null], [], [null, null, null, null, null], [null, null, null], [true, true, true, true]]);

  const noTicket = explain(byId("failed-retry"), result("failed-retry", ["Step 1: waiting for confirmation: none, expected: ticket", "Step 2: there is no ticket to confirm"]));
  assert.equal(noTicket.groups[0]!.checks.filter(({ passed }) => passed === null).length, 6);

  const stopped = explain(byId("sso-down"), result("sso-down", ["Stopped: the model refused"]));
  assert.equal(count(stopped, true), 0);
  assert.deepEqual(stopped.why, ["Stopped: the model refused"]);
});

test("a problem without a check is still shown, and a refused tool call says so", () => {
  const { why, tools } = explain(byId("sso-down"), result("sso-down", ["Something new"], ['propose_export_retry {"export_id":"exp_1"} (refused or failed)']));
  assert.deepEqual(why, ["Something new"]);
  assert.deepEqual(tools, [{ label: "Asked to retry exp_1", ok: false }]);
});

test("a check without words, and a run that asked something else, are refused", () => {
  const changed = { ...byId("sso-down"), steps: [{ customer: "Hi", expect: { says: [/never explained/] } }] };
  assert.throws(() => explain(changed, result("sso-down", [])), /no words for the check \/never explained\//);
  assert.throws(() => testChats(savedRuns(), [{ ...changed, steps: [{ customer: "Hi", expect: {} }] }]), /asked something else/);
});

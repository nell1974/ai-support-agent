import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { signIn } from "../src/agent/customer.ts";
import { LIMITS, LimitReached, type Limits } from "../src/agent/limits.ts";
import { type CallModel, SupportSession } from "../src/agent/session.ts";
import { type Spender, costOf, reserve, settle } from "../src/agent/spending.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
let db: DatabaseSync;
beforeEach(() => {
  db = openDatabase();
  seed(db, NOW);
});

const maya: Spender = { pool: "customers", companyId: "acc_juniper", userId: "maya" };
const colleague: Spender = { ...maya, userId: "colleague" };
const ines: Spender = { pool: "customers", companyId: "acc_marlow", userId: "ines" };
const visitor: Spender = { pool: "visitors", companyId: "203.0.113.7", userId: "v1" };

/** Sends messages that each cost the full amount, one per minute, until a limit stops them. Returns how many got through. */
function exhaust(spender: Spender): number {
  for (let sent = 0; ; sent++) {
    try {
      reserve(db, spender, LIMITS, later(sent));
    } catch (error) {
      assert.ok(error instanceof LimitReached);
      return sent;
    }
  }
}
const spent = () => Number(db.prepare("SELECT coalesce(sum(cost_microusd), 0) AS n FROM ai_usage").get()!.n);

type Answer = Awaited<ReturnType<CallModel>>;
const usage = { input_tokens: 1_000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 };
const answer = { usage, stop_reason: "end_turn", content: [{ type: "text", text: "Hello", citations: null }] } as Answer;
const propose = {
  usage,
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id: "call_0", name: "propose_export_retry", input: { export_id: "exp_1042" } }],
} as unknown as Answer;
const chat = (callModel: CallModel, limits: Partial<Limits> = {}) =>
  new SupportSession(db, signIn(db, "maya@juniper.example")!, callModel, () => NOW, { ...LIMITS, ...limits });

test("the cost follows the price list", () => {
  const cost = costOf({ input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1_000, output_tokens: 10 });
  assert.equal(cost, 40 + 500 + 200 + 200);
});

test("one user cannot use up the company, and one company cannot stop another", () => {
  assert.equal(exhaust(maya), 4);
  assert.equal(exhaust(colleague), 4);
  assert.throws(() => reserve(db, { ...maya, userId: "third" }, LIMITS, later(10)), /Your company has used/);
  reserve(db, ines, LIMITS, later(10));
});

test("visitors have their own money", () => {
  for (let i = 0; i < 10; i++) exhaust({ ...visitor, companyId: `ip-${i}` });
  assert.throws(() => reserve(db, { ...visitor, companyId: "another-ip" }, LIMITS, NOW), /paused for today/);
  reserve(db, ines, LIMITS, NOW);
});

test("the emergency brake holds when many companies attack at once", () => {
  for (let i = 0; i < 50; i++) for (const userId of ["a", "b", "c"]) exhaust({ ...maya, companyId: `company-${i}`, userId });
  assert.equal(spent(), 8_000_000);
});

test("the allowance comes back the next day", () => {
  exhaust(maya);
  assert.throws(() => reserve(db, maya, LIMITS, later(13 * 60)), /for today/);
  reserve(db, maya, LIMITS, later(14 * 60));
});

test("settling frees what was not used", () => {
  for (let i = 0; i < 9; i++) settle(db, reserve(db, maya, LIMITS, later(i)), 20_000);
  assert.equal(spent(), 180_000);
});

test("messages per minute and per day are limited even when they are cheap", () => {
  const send = (now: Date) => settle(db, reserve(db, maya, LIMITS, now), 0);
  for (let i = 0; i < LIMITS.messagesPerMinute; i++) send(NOW);
  assert.throws(() => send(NOW), /too quickly/);
  for (let i = LIMITS.messagesPerMinute; i < LIMITS.messagesPerDay; i++) send(later(i));
  assert.throws(() => send(later(200)), /for today/);
});

test("two programs share one allowance", () => {
  const path = join(mkdtempSync(join(tmpdir(), "parcelwren-limits-")), "test.db");
  const [a, b] = [openDatabase(path), openDatabase(path)];
  for (const each of [a, b, a, b]) reserve(each, maya, LIMITS, NOW);
  assert.throws(() => reserve(b, maya, LIMITS, NOW), /for today/);
  a.close();
  b.close();
});

test("seeding the demo data does not reset the spending", () => {
  reserve(db, maya, LIMITS, NOW);
  seed(db, NOW);
  assert.equal(spent(), 250_000);
});

test("a chat records its real cost", async () => {
  await chat(async () => answer).send("Hi");
  assert.equal(spent(), costOf(usage));
});

test("a message that is too long or over a limit never reaches the model", async () => {
  let calls = 0;
  const count: CallModel = async () => {
    calls++;
    return answer;
  };
  const session = chat(count, { messagesPerChat: 1 });
  await assert.rejects(session.send("x".repeat(LIMITS.messageChars + 1)), /too long/);
  assert.equal(calls, 0);
  await session.send("Hi");
  await assert.rejects(session.send("Hi again"), /start a new one/);
  exhaust({ ...maya, userId: signIn(db, "maya@juniper.example")!.userId });
  await assert.rejects(chat(count).send("Hi"), LimitReached);
  assert.equal(calls, 1);
});

test("one message can never cost more than its limit, even at the worst price", async () => {
  // This model uses everything it is allowed to and never finishes.
  let worst = 0;
  const greedy: CallModel = async (request) => {
    const input = Buffer.byteLength(JSON.stringify([request.system, request.tools, request.messages]));
    const used = { input_tokens: 0, cache_creation_input_tokens: input, cache_read_input_tokens: 0, output_tokens: request.max_tokens };
    worst += costOf(used);
    return { ...propose, usage: used };
  };
  await assert.rejects(chat(greedy).send("Hi"), /more work than I can do/);
  assert.equal(spent(), worst);
  assert.ok(worst > 100_000 && worst <= LIMITS.usdPerMessage * 1_000_000, String(worst));
});

test("an error answer is free, but a lost connection counts as fully used", async () => {
  await assert.rejects(chat(() => Promise.reject(Object.assign(new Error("overloaded"), { status: 529 }))).send("Hi"), /overloaded/);
  assert.equal(spent(), 0);
  await assert.rejects(chat(() => Promise.reject(new Error("timeout"))).send("Hi"), /timeout/);
  assert.ok(spent() > LIMITS.replyTokens * 20);
});

test("a confirmed action still runs when the AI allowance is used up", async () => {
  const steps = [propose, answer];
  const session = chat(async () => steps.shift()!);
  const { pending } = await session.send("Fix my export");
  exhaust({ ...maya, userId: signIn(db, "maya@juniper.example")!.userId });
  const reply = await session.confirm(pending!.id);
  assert.match(reply.text, /started again as exp_.*for today/);
  assert.equal(db.prepare("SELECT * FROM export_jobs WHERE retry_of = 'exp_1042'").all().length, 1);
});

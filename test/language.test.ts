import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { signIn } from "../src/agent/customer.ts";
import { type CallModel, SupportSession } from "../src/agent/session.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
let db: DatabaseSync;
beforeEach(() => {
  db = openDatabase();
  seed(db, NOW);
});

type Step = Awaited<ReturnType<CallModel>>;
const usage = { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 };
const say = (text: string) => ({ usage, stop_reason: "end_turn", content: [{ type: "text", text, citations: null }] }) as Step;
const use = (name: string, input: unknown) => ({ usage, stop_reason: "tool_use", content: [{ type: "tool_use", id: "call", name, input }] }) as Step;
const chat = (...steps: Step[]) => new SupportSession(db, signIn(db, "maya@juniper.example")!, async () => steps.shift()!, () => NOW);

test("the customer reads the retry in their own language, with the same facts", async () => {
  for (const [language, start] of [["en", /^Start the products export/], ["pl", /^Ponowne uruchomienie.*produktów/], ["uk", /^Повторний запуск.*товарів/]] as const) {
    const { pending } = await chat(use("propose_export_retry", { export_id: "exp_1042", language }), say("OK")).send("...");
    assert.match(pending!.summary, start);
    for (const fact of ["exp_1042", "600", "120"]) assert.ok(pending!.summary.includes(fact), `${language}: ${fact}`);
    assert.equal(pending!.language, language);
  }
});

test("the ticket and its number are shown in the customer's language", async () => {
  for (const [language, summary, opened] of [["pl", /^Otwarcie zgłoszenia/, "Twoje zgłoszenie PW-1001 jest otwarte."], ["uk", /^Відкриття звернення/, "Ваше звернення PW-1002 відкрито."]] as const) {
    const session = chat(use("propose_ticket", { subject: "X", note: "Y", language }), say("?"), say("OK."));
    const { pending } = await session.send("...");
    assert.match(pending!.summary, summary);
    assert.equal((await session.confirm(pending!.id)).text, `OK.\n\n${opened}`);
  }
});

test("the ticket number is shown in the customer's language even if the model fails", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [language, text] of [["pl", /^Twoje zgłoszenie PW-1001 jest otwarte\. Nie udało się/], ["uk", /^Ваше звернення PW-1002 відкрито\. Зараз не вдалося/]] as const) {
    // The script ends after the question, so the call after the confirmation fails.
    const session = chat(use("propose_ticket", { subject: "X", note: "Y", language }), say("?"));
    const { pending } = await session.send("...");
    assert.match((await session.confirm(pending!.id)).text, text);
  }
});

test("an unknown language falls back to English", async () => {
  const { pending } = await chat(use("propose_export_retry", { export_id: "exp_1042", language: "de" }), say("OK")).send("...");
  assert.match(pending!.summary, /^Start the products export/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { signIn } from "../src/agent/customer.ts";
import { type CallModel, SupportSession } from "../src/agent/session.ts";
import { TOOLS, runTool } from "../src/agent/tools.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";
import { ARTICLES } from "../src/help/articles.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const db = openDatabase();
seed(db, NOW);
const maya = signIn(db, "maya@juniper.example")!;

type Step = Awaited<ReturnType<CallModel>>;
const usage = { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 };
const say = (text: string) => ({ usage, stop_reason: "end_turn", content: [{ type: "text", text, citations: null }] }) as Step;
const open = (...ids: string[]) =>
  ({ usage, stop_reason: "tool_use", content: ids.map((article, i) => ({ type: "tool_use", id: `call_${i}`, name: "read_help_article", input: { article } })) }) as unknown as Step;
const chat = (...steps: Step[]) => new SupportSession(db, maya, async () => steps.shift()!, () => NOW);

test("the tool offers every article by title and returns its text", () => {
  const tool = TOOLS.find(({ name }) => name === "read_help_article")!;
  assert.equal(ARTICLES.length, 5);
  for (const { id, title, text } of ARTICLES) {
    assert.ok(tool.description!.includes(`${id}: ${title}`));
    assert.deepEqual(runTool(db, maya, "read_help_article", { article: id }), { content: text, isError: false });
  }
});

test("only articles can be opened, not other files", () => {
  for (const article of ["../README", "../.env", "", null]) assert.equal(runTool(db, maya, "read_help_article", { article }).isError, true);
});

test("an answer from an article always names it, even when the model forgets", async () => {
  const session = chat(open("export-data", "nothing"), say("Open Data > Exports."), say("You're welcome."));
  assert.equal((await session.send("How do I export?")).text, "Open Data > Exports.\n\nHelp article: Export your orders, products or customers");
  assert.equal((await session.send("Thanks")).text, "You're welcome.");
});

test("a source that the model already named is not repeated", async () => {
  const text = 'Open Settings > Team (from "Invite teammates and choose their role").';
  assert.equal((await chat(open("invite-teammates"), say(text)).send("How do I invite Tom?")).text, text);
});

test("the articles agree with the demo data", () => {
  const text = (id: string) => ARTICLES.find((article) => article.id === id)!.text;
  assert.match(text("export-data"), /120 seconds.*600 seconds/s);
  const example = JSON.parse(/```json\n(.+)\n```/.exec(text("create-shipments-api"))![1]!);
  assert.equal(typeof example.weight_kg, "number");
});

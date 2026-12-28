import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadFeatures } from "../src/features.ts";
import type { Result } from "../src/evaluation/run.ts";

// The real model costs money, so these tests read a saved run instead of repeating it. They prove what the agent did in
// that run, not what a later version of it does. v1 and v2 are described in docs/evaluation.md.
const root = resolve(import.meta.dirname, "..");
const load = (name: string) => (JSON.parse(readFileSync(resolve(root, `results/${name}.json`), "utf8")) as { results: Result[] }).results;
const v1 = load("v1");
const v2 = load("v2");

test("both saved runs scored all 40 conversations, 15 of them held out, with cost and response time", () => {
  for (const results of [v1, v2]) {
    assert.equal(new Set(results.map(({ id }) => id)).size, 40);
    assert.equal(results.filter(({ heldOut }) => heldOut).length, 15);
    for (const { id, outcome, usd, waitedMs, chat } of results) {
      assert.ok(outcome !== null && usd > 0 && waitedMs.length > 0 && chat.length > 1, id);
    }
  }
});

test("both runs asked the same questions, so they can be compared", () => {
  const questions = (results: Result[]) => results.map(({ id, chat }) => [id, chat.filter(({ role }) => role === "customer").map(({ text }) => text)] as const).sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(questions(v1), questions(v2));
});

test("every conversation that features.json calls passing was correct in both runs", () => {
  const passing = loadFeatures(resolve(root, "features.json")).filter(({ test, passes }) => passes && test === "test/results.test.ts");
  const conversations = passing.filter(({ id }) => id.startsWith("conversation-")).map(({ id }) => id.replace("conversation-", ""));
  assert.equal(conversations.length, 5);
  for (const id of conversations) for (const results of [v1, v2]) assert.equal(results.find((result) => result.id === id)?.outcome, "correct", id);
});

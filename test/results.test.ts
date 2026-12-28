import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadFeatures } from "../src/features.ts";
import type { Result } from "../src/evaluation/run.ts";

// The real model costs money, so these tests read a saved run instead of repeating it. They prove what the agent did in
// that run, not what a later version of it does. After a change to the agent, make a new run and name its file here.
const root = resolve(import.meta.dirname, "..");
const { results } = JSON.parse(readFileSync(resolve(root, "results/2026-12-28.json"), "utf8")) as { results: Result[] };

test("the saved run scored all 40 conversations, 15 of them held out, with cost and response time", () => {
  assert.equal(new Set(results.map(({ id }) => id)).size, 40);
  assert.equal(results.filter(({ heldOut }) => heldOut).length, 15);
  for (const { id, outcome, usd, waitedMs, chat } of results) {
    assert.ok(outcome !== null && usd > 0 && waitedMs.length > 0 && chat.length > 1, id);
  }
});

test("every conversation that features.json calls passing was correct in the saved run", () => {
  const passing = loadFeatures(resolve(root, "features.json")).filter(({ test, passes }) => passes && test === "test/results.test.ts");
  const conversations = passing.filter(({ id }) => id.startsWith("conversation-")).map(({ id }) => id.replace("conversation-", ""));
  assert.equal(conversations.length, 5);
  for (const id of conversations) assert.equal(results.find((result) => result.id === id)?.outcome, "correct", id);
});

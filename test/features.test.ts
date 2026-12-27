import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { type Feature, findProblems, loadFeatures } from "../src/features.ts";

const root = resolve(import.meta.dirname, "..");
const base: Feature = {
  id: "example",
  milestone: 0,
  description: "Example",
  test: "test/features.test.ts",
  passes: true,
};

test("the project's own feature list has no problems", () => {
  const features = loadFeatures(resolve(root, "features.json"));
  assert.ok(features.length > 0);
  assert.deepEqual(findProblems(features, root), []);
});

test("a feature cannot pass without a test", () => {
  assert.deepEqual(findProblems([{ ...base, test: null }], root), [
    "example: marked as passing without a test",
  ]);
});

test("a feature cannot point to a missing test file", () => {
  assert.deepEqual(findProblems([{ ...base, test: "test/nope.test.ts" }], root), [
    "example: test file not found: test/nope.test.ts",
  ]);
});

test("an unfinished feature does not need a test yet", () => {
  assert.deepEqual(findProblems([{ ...base, test: null, passes: false }], root), []);
});

test("feature ids must be unique", () => {
  assert.deepEqual(findProblems([base, base], root), ["example: duplicate id"]);
});

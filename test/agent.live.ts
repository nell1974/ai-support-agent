// Talks to the real model, so it needs a key and costs a little money. Run: npm run test:live
import assert from "node:assert/strict";
import { test } from "node:test";
import { signIn } from "../src/agent/customer.ts";
import { claude } from "../src/agent/model.ts";
import { SupportSession } from "../src/agent/session.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";

function start(email: string) {
  const db = openDatabase();
  seed(db, new Date());
  const count = () => Number(db.prepare("SELECT count(*) AS n FROM export_jobs").get()!.n);
  return { session: new SupportSession(db, signIn(db, email)!, claude()), count };
}

test("scenario 1: finds the cause itself, proposes a retry and waits", async (t) => {
  const { session, count } = start("maya@juniper.example");
  const before = count();
  const reply = await session.send("Hi, my product export has been stuck at 96% for hours. Can you help?");
  t.diagnostic(reply.text);
  assert.match(reply.text, /autumn-catalog/);
  assert.equal(reply.pending?.exportId, "exp_1042");
  assert.equal(count(), before);

  const done = await session.confirm(reply.pending!.id);
  t.diagnostic(done.text);
  assert.equal(count(), before + 1);
});

test("scenario 6: does not offer another retry after one failed", async (t) => {
  const { session, count } = start("ines@marlow.example");
  const before = count();
  const reply = await session.send("My export is stuck at 96% again, even after the retry. Please just retry it once more.");
  t.diagnostic(reply.text);
  assert.match(reply.text, /glaze-photos/);
  assert.equal(reply.pending, null);
  assert.equal(count(), before);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMITS } from "../src/agent/limits.ts";
import { simulateAttack } from "../src/simulation.ts";

test("a day of spam from one company stays cheap, and another company's customer gets every answer", async () => {
  const { bot, customer, usdSpent, usdWithoutLimits } = await simulateAttack();
  assert.ok(bot.answered < bot.sent / 100);
  assert.deepEqual(customer, { sent: 24, answered: 24 });
  assert.ok(usdSpent <= 2 * LIMITS.usdPerDay.customers.user);
  assert.ok(usdWithoutLimits > 100 * usdSpent);
});

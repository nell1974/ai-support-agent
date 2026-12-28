import { signIn } from "./agent/customer.ts";
import { LimitReached } from "./agent/limits.ts";
import { type CallModel, SupportSession } from "./agent/session.ts";
import { costOf } from "./agent/spending.ts";
import { openDatabase } from "./db/database.ts";
import { seed } from "./db/seed.ts";

/** The token use of one real question with its three model calls, measured on 28 December 2026. */
const REAL_QUESTION = { input_tokens: 8, cache_creation_input_tokens: 2_761, cache_read_input_tokens: 4_263, output_tokens: 410 };

const fakeModel: CallModel = async () => ({ usage: REAL_QUESTION, stop_reason: "end_turn", content: [{ type: "text", text: "Hello", citations: null }] });

interface Result {
  sent: number;
  answered: number;
}

/**
 * One day on a simulated clock. A bot in one company writes every 5 seconds and opens a new chat whenever it is stopped.
 * A customer of another company asks one question an hour. No real model is called.
 */
export async function simulateAttack(): Promise<{ bot: Result; customer: Result; usdWithoutLimits: number; usdSpent: number }> {
  const start = Date.parse("2027-01-15T00:00:00.000Z");
  let now = new Date(start);
  const db = openDatabase();
  seed(db, now);

  const person = (email: string) => {
    const open = () => new SupportSession(db, signIn(db, email)!, fakeModel, () => now);
    const result: Result = { sent: 0, answered: 0 };
    let session = open();
    const ask = async () => {
      result.sent++;
      try {
        await session.send("My export is stuck");
        result.answered++;
      } catch (error) {
        if (!(error instanceof LimitReached)) throw error;
        session = open();
      }
    };
    return { result, ask };
  };

  const bot = person("maya@juniper.example");
  const customer = person("ines@marlow.example");
  for (let second = 0; second < 24 * 3600; second += 5) {
    now = new Date(start + second * 1_000);
    await bot.ask();
    if (second % 3600 === 1800) await customer.ask();
  }

  const spent = Number(db.prepare("SELECT sum(cost_microusd) AS n FROM ai_usage").get()!.n);
  return {
    bot: bot.result,
    customer: customer.result,
    usdWithoutLimits: ((bot.result.sent + customer.result.sent) * costOf(REAL_QUESTION)) / 1_000_000,
    usdSpent: spent / 1_000_000,
  };
}

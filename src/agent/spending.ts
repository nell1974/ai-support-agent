import type { DatabaseSync } from "node:sqlite";
import type Anthropic from "@anthropic-ai/sdk";
import { LimitReached, type Limits } from "./limits.ts";

/** Prices of Claude Opus 5.6 in dollars per million tokens, which equals millionths of a dollar per token. */
export const PRICE = { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 };

export type Usage = Pick<Anthropic.Usage, "input_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens" | "output_tokens">;

/** What one model call really cost, in millionths of a dollar. */
export function costOf(usage: Usage): number {
  return Math.ceil(
    usage.input_tokens * PRICE.input +
      (usage.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
      (usage.cache_read_input_tokens ?? 0) * PRICE.cacheRead +
      usage.output_tokens * PRICE.output,
  );
}

export interface Spender {
  pool: keyof Limits["usdPerDay"];
  companyId: string;
  userId: string;
}

export const micro = (usd: number) => Math.round(usd * 1_000_000);

/**
 * Sets aside the most a message may cost before any of it is spent, so chats that run at the same time
 * cannot overshoot a limit together. Returns the ID for settle(). If the program crashes in between,
 * the full amount stays counted.
 */
export function reserve(db: DatabaseSync, { pool, companyId, userId }: Spender, limits: Limits, now: Date): number {
  const today = `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;
  const minuteAgo = new Date(now.getTime() - 60_000).toISOString();
  const amount = micro(limits.usdPerMessage);
  const cap = limits.usdPerDay[pool];

  // IMMEDIATE takes the write lock first, so nobody else can reserve between the check and the insert.
  db.exec("BEGIN IMMEDIATE");
  try {
    const used = db
      .prepare(
        `SELECT coalesce(sum(cost_microusd), 0) AS everyone,
                coalesce(sum(cost_microusd) FILTER (WHERE company_id = :company), 0) AS company,
                coalesce(sum(cost_microusd) FILTER (WHERE company_id = :company AND user_id = :user), 0) AS user,
                count(*) FILTER (WHERE company_id = :company AND user_id = :user) AS messages
         FROM ai_usage WHERE pool = :pool AND created_at >= :today`,
      )
      .get({ company: companyId, user: userId, pool, today })!;
    const lastMinute = db
      .prepare("SELECT count(*) AS n FROM ai_usage WHERE pool = ? AND company_id = ? AND user_id = ? AND created_at > ?")
      .get(pool, companyId, userId, minuteAgo)!;

    const full = (spent: unknown, usd: number) => Number(spent) + amount > micro(usd);
    if (Number(lastMinute.n) >= limits.messagesPerMinute) throw new LimitReached("You are sending messages too quickly. Please wait a minute.");
    if (Number(used.messages) >= limits.messagesPerDay || full(used.user, cap.user)) {
      throw new LimitReached("You have used your AI support for today. It is available again after 00:00 UTC.");
    }
    if (full(used.company, cap.company)) {
      throw new LimitReached("Your company has used its AI support for today. It is available again after 00:00 UTC.");
    }
    if (full(used.everyone, cap.all)) throw new LimitReached("AI support is paused for today. It is available again after 00:00 UTC.");

    const { lastInsertRowid } = db
      .prepare("INSERT INTO ai_usage (pool, company_id, user_id, cost_microusd, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(pool, companyId, userId, amount, now.toISOString());
    db.exec("COMMIT");
    return Number(lastInsertRowid);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Replaces the reserved amount with the real cost, which frees the rest. */
export function settle(db: DatabaseSync, id: number, costMicrousd: number): void {
  db.prepare("UPDATE ai_usage SET cost_microusd = ? WHERE id = ?").run(costMicrousd, id);
}

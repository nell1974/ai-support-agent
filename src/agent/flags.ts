import type { DatabaseSync } from "node:sqlite";
import type { Customer } from "./customer.ts";

/** Why a person should look at a chat. A customer in crisis is never one of these. */
export const FLAG_REASONS = ["abuse", "trick", "other_customer_data"] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

export const isFlagReason = (value: unknown): value is FlagReason => FLAG_REASONS.includes(value as FlagReason);

/**
 * Asks a person to look at a chat. It blocks nobody, because the agent can be wrong. A chat has at most one flag per
 * reason. Returns false if the chat was handed over as urgent: someone in danger must not be marked as abusive.
 */
export function flagChat(db: DatabaseSync, chatId: string, reason: FlagReason, detail: string, now: Date): boolean {
  if (reason === "abuse" && db.prepare("SELECT 1 FROM tickets WHERE chat_id = ? AND priority = 'urgent'").get(chatId)) return false;
  db.prepare("INSERT INTO chat_flags (chat_id, reason, detail, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (chat_id, reason) DO NOTHING").run(
    chatId,
    reason,
    detail,
    now.toISOString(),
  );
  return true;
}

/** Finds a job of another customer in a tool call. The tool itself already answers as if that job did not exist. */
export function foreignJob(db: DatabaseSync, { accountId }: Customer, input: unknown): string | undefined {
  const values = typeof input === "object" && input !== null ? Object.values(input) : [];
  const find = db.prepare("SELECT account_id FROM export_jobs WHERE id = :id UNION ALL SELECT account_id FROM sync_jobs WHERE id = :id");
  return values.find((id): id is string => {
    const owner = typeof id === "string" ? find.get({ id }) : undefined;
    return owner !== undefined && owner.account_id !== accountId;
  });
}

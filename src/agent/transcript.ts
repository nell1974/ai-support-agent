import type { DatabaseSync } from "node:sqlite";
import type { Customer } from "./customer.ts";

/** `action` rows record what the customer confirmed or cancelled with the button. */
export type Role = "customer" | "agent" | "action";

/** Saves one line of a chat. The chat itself is saved with its first line, so a chat without messages leaves nothing behind. */
export function saveLine(db: DatabaseSync, chatId: string, customer: Customer, role: Role, text: string, now: Date): void {
  const time = now.toISOString();
  db.prepare("INSERT INTO chats (id, account_id, user_id, started_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING").run(
    chatId,
    customer.accountId,
    customer.userId,
    time,
  );
  db.prepare("INSERT INTO chat_messages (chat_id, role, text, created_at) VALUES (?, ?, ?, ?)").run(chatId, role, text, time);
}

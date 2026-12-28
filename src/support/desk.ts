import type { DatabaseSync } from "node:sqlite";
import { ticketNumber } from "../agent/tickets.ts";

/** The support team's side. It sees every customer, so nothing here may be reachable from a chat. */

export const TICKET_STATUSES = ["open", "in_progress", "solved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

const rowId = (number: string) => Number(/^PW-(\d+)$/i.exec(number)?.[1] ?? Number.NaN) - 1000;
const text = (value: unknown) => String(value);

/** Unsolved tickets: urgent ones first, then the oldest. */
export function ticketQueue(db: DatabaseSync) {
  return db
    .prepare(
      `SELECT t.id, t.status, t.priority, t.subject, t.created_at, u.name, a.name AS company
       FROM tickets t JOIN users u ON u.id = t.user_id JOIN accounts a ON a.id = t.account_id
       WHERE t.status != 'solved' ORDER BY t.priority = 'urgent' DESC, t.id`,
    )
    .all()
    .map((row) => ({
      number: ticketNumber(row.id), status: text(row.status), priority: text(row.priority), subject: text(row.subject),
      createdAt: text(row.created_at), name: text(row.name), company: text(row.company),
    }));
}

/** Everything a person needs to take over: the note, what was checked and the whole chat. */
export function ticketDetails(db: DatabaseSync, number: string) {
  const row = db.prepare("SELECT * FROM tickets WHERE id = ?").get(rowId(number) || 0);
  if (!row) return undefined;
  return {
    number: ticketNumber(row.id), status: text(row.status), priority: text(row.priority), subject: text(row.subject),
    note: text(row.note), checks: text(row.checks), chat: chatLines(db, text(row.chat_id)),
  };
}

export function chatLines(db: DatabaseSync, chatId: string) {
  return db
    .prepare("SELECT role, text, created_at FROM chat_messages WHERE chat_id = ? ORDER BY id")
    .all(chatId)
    .map((row) => ({ role: text(row.role), text: text(row.text), createdAt: text(row.created_at) }));
}

/** Returns false if the ticket does not exist. */
export function setTicketStatus(db: DatabaseSync, number: string, status: TicketStatus, now: Date): boolean {
  return db.prepare("UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?").run(status, now.toISOString(), rowId(number) || 0).changes === 1;
}

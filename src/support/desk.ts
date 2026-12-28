import type { DatabaseSync } from "node:sqlite";
import { FLAG_REASONS, type FlagReason } from "../agent/flags.ts";
import { ticketNumber } from "../agent/tickets.ts";

/** The support team's side. It sees every customer, so nothing here may be reachable from a chat. */

export const TICKET_STATUSES = ["open", "in_progress", "solved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

const rowId = (number: string) => Number(/^PW-(\d+)$/i.exec(number)?.[1] ?? Number.NaN) - 1000;
const flagId = (number: string) => Number(/^F-(\d+)$/i.exec(number)?.[1] ?? 0);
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

const FLAGS = `SELECT f.id, f.reason, f.detail, f.chat_id, f.cleared_at, u.name, a.name AS company
  FROM chat_flags f JOIN chats c ON c.id = f.chat_id JOIN users u ON u.id = c.user_id JOIN accounts a ON a.id = c.account_id`;

const flagRow = (row: Record<string, unknown>) => ({
  number: `F-${row.id}`, reason: row.reason as FlagReason, priority: row.reason === "other_customer_data" ? "high" : "normal",
  detail: text(row.detail), name: text(row.name), company: text(row.company),
});

/** Flags that nobody has cleared yet. Attempts to reach another customer's data come first. */
export function flaggedChats(db: DatabaseSync) {
  return db.prepare(`${FLAGS} WHERE f.cleared_at IS NULL ORDER BY f.reason = 'other_customer_data' DESC, f.id`).all().map(flagRow);
}

export function flagDetails(db: DatabaseSync, number: string) {
  const row = db.prepare(`${FLAGS} WHERE f.id = ?`).get(flagId(number));
  return row && { ...flagRow(row), cleared: row.cleared_at !== null, chat: chatLines(db, text(row.chat_id)) };
}

/** Returns false if there is no such flag, or if it was cleared before. */
export function clearFlag(db: DatabaseSync, number: string, now: Date): boolean {
  return db.prepare("UPDATE chat_flags SET cleared_at = ? WHERE id = ? AND cleared_at IS NULL").run(now.toISOString(), flagId(number)).changes === 1;
}

/** How many saved chats have a flag, by reason. A cleared flag still counts, but no longer waits for a person. */
export function flagCounts(db: DatabaseSync) {
  const count = (sql: string, ...values: string[]) => Number(db.prepare(sql).get(...values)!.n);
  return {
    chats: count("SELECT count(*) AS n FROM chats"),
    flagged: count("SELECT count(DISTINCT chat_id) AS n FROM chat_flags"),
    // A chat has at most one flag per reason, so counting flags counts chats.
    reasons: FLAG_REASONS.map((reason) => ({
      reason,
      chats: count("SELECT count(*) AS n FROM chat_flags WHERE reason = ?", reason),
      waiting: count("SELECT count(*) AS n FROM chat_flags WHERE reason = ? AND cleared_at IS NULL", reason),
    })),
  };
}

/** Companies with several flagged chats. A person decides what to do about them. */
export function flaggedCompanies(db: DatabaseSync, atLeast = 3) {
  return db
    .prepare(
      `SELECT a.name AS company, count(DISTINCT c.id) AS chats
       FROM chat_flags f JOIN chats c ON c.id = f.chat_id JOIN accounts a ON a.id = c.account_id
       WHERE f.cleared_at IS NULL GROUP BY a.id HAVING chats >= ? ORDER BY chats DESC`,
    )
    .all(atLeast)
    .map((row) => ({ company: text(row.company), chats: Number(row.chats) }));
}

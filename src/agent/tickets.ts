import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ActionRefused, type TicketAction } from "./actions.ts";
import type { Customer } from "./customer.ts";
import { type Language, TEXTS } from "./language.ts";

/** More unsolved tickets than this would let one customer flood the support team. */
export const MAX_UNSOLVED_TICKETS = 3;
const SUBJECT_CHARS = 120;

export const ticketNumber = (id: unknown) => `PW-${1000 + Number(id)}`;

/** Describes a ticket that waits for the customer. Creates nothing. */
export function proposeTicket(db: DatabaseSync, customer: Customer, subject: string, note: string, language: Language = "en"): TicketAction {
  const plainSubject = subject.replace(/\s+/g, " ").trim().slice(0, SUBJECT_CHARS);
  if (!plainSubject || !note.trim()) throw new ActionRefused("A ticket needs a subject and a note for the support team.");
  checkRoom(db, customer);
  return Object.freeze({
    type: "ticket",
    id: randomUUID(),
    subject: plainSubject,
    note: note.trim(),
    summary: TEXTS[language].ticket(plainSubject),
    language,
  });
}

export interface NewTicket {
  chatId: string;
  subject: string;
  /** For the support team only. The customer never sees it. */
  note: string;
  /** What the agent really checked, written by code. */
  checks: string;
}

/** Opens a ticket and returns its number. Call this only after the customer confirmed. */
export function openTicket(db: DatabaseSync, customer: Customer, ticket: NewTicket, now: Date): string {
  checkRoom(db, customer);
  return insert(db, customer, ticket, "normal", now);
}

/**
 * Hands a chat over at once, without a confirmation, because someone may be in danger. The limit on tickets does
 * not apply either. A chat has at most one urgent ticket.
 */
export function openUrgentTicket(db: DatabaseSync, customer: Customer, ticket: Omit<NewTicket, "subject">, now: Date): string {
  const existing = db.prepare("SELECT id FROM tickets WHERE chat_id = ? AND priority = 'urgent'").get(ticket.chatId);
  return existing ? ticketNumber(existing.id) : insert(db, customer, { ...ticket, subject: "A person will read this chat" }, "urgent", now);
}

/** What a customer may know about their own tickets. The note for the support team is left out. */
export function ticketsOf(db: DatabaseSync, customer: Customer) {
  return db
    .prepare("SELECT id, status, subject, created_at, updated_at FROM tickets WHERE account_id = ? AND user_id = ? ORDER BY id DESC LIMIT 20")
    .all(customer.accountId, customer.userId)
    .map(({ id, ...rest }) => ({ number: ticketNumber(id), ...rest }));
}

function checkRoom(db: DatabaseSync, { accountId, userId }: Customer): void {
  const { n } = db.prepare("SELECT count(*) AS n FROM tickets WHERE account_id = ? AND user_id = ? AND status != 'solved'").get(accountId, userId)!;
  if (Number(n) >= MAX_UNSOLVED_TICKETS) {
    throw new ActionRefused(`The customer already has ${n} unsolved tickets. The support team must solve one before a new one can be opened.`);
  }
}

function insert(db: DatabaseSync, customer: Customer, ticket: NewTicket, priority: "normal" | "urgent", now: Date): string {
  const time = now.toISOString();
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO tickets (account_id, user_id, chat_id, status, priority, subject, note, checks, created_at, updated_at)
       VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
    )
    .run(customer.accountId, customer.userId, ticket.chatId, priority, ticket.subject, ticket.note, ticket.checks, time, time);
  return ticketNumber(lastInsertRowid);
}

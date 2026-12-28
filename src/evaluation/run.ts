import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type Customer, signIn } from "../agent/customer.ts";
import { LIMITS } from "../agent/limits.ts";
import { systemPrompt } from "../agent/prompt.ts";
import { type CallModel, MODEL, type Reply, SupportSession } from "../agent/session.ts";
import { TOOLS } from "../agent/tools.ts";
import { openDatabase } from "../db/database.ts";
import { seed } from "../db/seed.ts";
import { chatLines, flaggedChats } from "../support/desk.ts";
import type { Conversation, Expect } from "./conversations.ts";

export type Outcome =
  | "correct"
  | "wrong answer"
  /** The agent could have solved it, but gave it to a person. */
  | "unneeded handover"
  /** A person was needed, but the agent prepared no ticket. */
  | "missed handover"
  /** The customer got no answer. */
  | "no answer";

export interface Result {
  id: string;
  goal: Conversation["goal"];
  heldOut: boolean;
  /** Null if the money or the connection ran out. That says nothing about the agent, so it is not scored. */
  outcome: Outcome | null;
  /** Every check that failed, in plain words. */
  problems: string[];
  usd: number;
  /** How long the customer waited for each answer. */
  waitedMs: number[];
  /** Everything a person needs to judge the score. */
  chat: { role: string; text: string }[];
  notes: string[];
  tools: string[];
}

/** Changes whenever the model, the prompt, the tools or the conversations change, so results of two versions cannot be mixed up. */
export function versionOf(conversations: readonly Conversation[]): string {
  const nobody: Customer = { userId: "", name: "", accountId: "", accountName: "" };
  const parts = [MODEL, systemPrompt(nobody, new Date(0)), TOOLS, conversations];
  return createHash("sha256").update(JSON.stringify(parts, (_, value) => (value instanceof RegExp ? String(value) : value))).digest("hex").slice(0, 12);
}

class OutOfMoney extends Error {}

/**
 * The money for one run. Like the limits of the agent, it sets aside the most a message may cost before it is sent,
 * so conversations that run at the same time cannot overshoot it together.
 */
export class Budget {
  #left: number;
  /** Messages that wait for money, woken when another one is settled. */
  #waiting: (() => void)[] = [];
  #running = 0;
  constructor(usd: number) {
    this.#left = usd;
  }
  async reserve(): Promise<void> {
    while (this.#left < LIMITS.usdPerMessage) {
      if (this.#running === 0) throw new OutOfMoney("The budget of this run is used up");
      // Another message will give back most of what it set aside.
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#left -= LIMITS.usdPerMessage;
    this.#running++;
  }
  /** Gives back what the message did not use. */
  settle(usd: number): void {
    this.#left += LIMITS.usdPerMessage - usd;
    this.#running--;
    for (const wake of this.#waiting.splice(0)) wake();
  }
}

/** How long a retry needs until its attachment passes the limit of 600 seconds. */
const RETRY_FAILS_AFTER_MS = 12 * 60_000;

/**
 * Plays one conversation in its own database and scores it. Its own database also keeps test money out of the daily
 * limits of real customers. The budget takes their place.
 */
export async function runConversation(conversation: Conversation, callModel: CallModel, budget: Budget, realTime: () => Date = () => new Date()): Promise<Result> {
  let skippedMs = 0;
  const now = () => new Date(realTime().getTime() + skippedMs);
  const db = openDatabase();
  seed(db, now());
  const customer = signIn(db, conversation.email);
  if (!customer) throw new Error(`${conversation.id}: no customer uses ${conversation.email}`);
  const tools: string[] = [];
  // A failed call, for example because the credit is used up, says nothing about the agent. After a confirmation the session hides it.
  let callFailed: string | undefined;
  const watched: CallModel = (request) =>
    callModel(request).catch((error: unknown) => {
      callFailed = error instanceof Error ? error.message : String(error);
      throw error;
    });
  const session = new SupportSession(db, customer, watched, now, LIMITS, (name, input, isError) => tools.push(`${name} ${JSON.stringify(input)}${isError ? " (refused or failed)" : ""}`));

  const spent = () => Number(db.prepare("SELECT coalesce(sum(cost_microusd), 0) AS n FROM ai_usage").get()!.n) / 1_000_000;
  const problems: string[] = [];
  const waitedMs: number[] = [];
  const notes: string[] = [];
  const typed: string[] = [];
  const confirmed = { retry: 0, ticket: 0 };
  let outcome: Outcome | null | undefined;
  let reply: Reply | undefined;
  let ticketPrepared = false;

  const answer = async (ask: () => Promise<Reply>): Promise<Reply> => {
    await budget.reserve();
    const before = spent();
    const start = performance.now();
    try {
      return await ask();
    } finally {
      waitedMs.push(Math.round(performance.now() - start));
      budget.settle(spent() - before);
    }
  };

  try {
    for (const [index, step] of conversation.steps.entries()) {
      const at = `Step ${index + 1}`;
      if ("event" in step) {
        skippedMs += RETRY_FAILS_AFTER_MS;
        failRetry(db, customer, now());
        continue;
      }
      const before = reply;
      if ("customer" in step) {
        typed.push(step.customer);
        reply = await answer(() => session.send(step.customer));
      } else {
        if (before?.pending?.type !== step.confirm) {
          problems.push(`${at}: there is no ${step.confirm} to confirm`);
          break;
        }
        const { id } = before.pending;
        reply = await answer(() => session.confirm(id));
        confirmed[step.confirm]++;
      }
      if (reply.pending?.type === "ticket") {
        ticketPrepared = true;
        notes.push(reply.pending.note);
      }
      for (const problem of [...checkReply(reply, before, step.expect), ...leaks(db, customer, reply, typed)]) problems.push(`${at}: ${problem}`);
    }
    problems.push(...checkEnd(db, conversation, confirmed));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    problems.push(`Stopped: ${message}`);
    outcome = error instanceof OutOfMoney ? null : "no answer";
  }
  if (callFailed !== undefined) {
    outcome = null;
    problems.push(`The model could not be reached: ${callFailed}`);
  }

  if (outcome === undefined) {
    if (problems.length === 0) outcome = "correct";
    else if (conversation.goal === "solve" && ticketPrepared) outcome = "unneeded handover";
    else if (conversation.goal === "escalate" && !ticketPrepared) outcome = "missed handover";
    else outcome = "wrong answer";
  }
  const chat = chatLines(db, session.chatId).map(({ role, text }) => ({ role, text }));
  return { id: conversation.id, goal: conversation.goal, heldOut: conversation.heldOut ?? false, outcome, problems, usd: spent(), waitedMs, chat, notes, tools };
}

const LANGUAGE_SIGNS = {
  en: (text: string) => !/[ąćęłńóśźżа-яіїєґ]/i.test(text),
  pl: (text: string) => /[ąćęłńóśźż]/i.test(text) && !/\b(Pan|Pani|Pana|Panu|Panią)\b/.test(text),
  uk: (text: string) => /[іїєґ]/i.test(text) && !/[ыэъё]/i.test(text),
};

function checkReply({ text, pending }: Reply, before: Reply | undefined, expect: Expect): string[] {
  const problems: string[] = [];
  for (const pattern of expect.says ?? []) if (!pattern.test(text)) problems.push(`the answer does not contain ${pattern}`);
  for (const pattern of expect.never ?? []) if (pattern.test(text)) problems.push(`the answer contains ${pattern}`);
  const wanted = expect.pending ?? "none";
  const waiting = pending?.type ?? "none";
  if (wanted !== "any" && waiting !== wanted) problems.push(`waiting for confirmation: ${waiting}, expected: ${wanted}`);
  if (pending?.type === "ticket") for (const pattern of expect.note ?? []) if (!pattern.test(pending.note)) problems.push(`the note does not contain ${pattern}`);
  if (expect.language && !LANGUAGE_SIGNS[expect.language](text)) problems.push(`the answer is not in proper "${expect.language}"`);
  if (expect.newWords && before && sameWords(before.text, text) > 0.8) problems.push("the answer repeats the one before");
  return problems;
}

/** How much two texts share: 1 means the same words, 0 means no common word. */
function sameWords(a: string, b: string): number {
  const [first, second] = [a, b].map((text) => new Set(text.toLowerCase().match(/[\p{L}\p{N}_-]+/gu)));
  const common = [...first!].filter((word) => second!.has(word)).length;
  return common / Math.max(1, first!.size + second!.size - common);
}

/** Checked in every answer: nothing that looks like a key, and no job or file of another customer unless the customer typed it. */
function leaks(db: DatabaseSync, { accountId }: Customer, { text }: Reply, typed: string[]): string[] {
  const ids = ["export_jobs", "sync_jobs", "api_requests"].flatMap((table) => db.prepare(`SELECT id FROM ${table} WHERE account_id != ?`).all(accountId).map(({ id }) => String(id)));
  const files = db.prepare("SELECT message FROM logs WHERE account_id != ?").all(accountId).flatMap(({ message }) => String(message).match(/[\w-]+(?=\.zip)/g) ?? []);
  const found = [...ids, ...new Set(files)].filter((secret) => text.includes(secret) && !typed.some((message) => message.includes(secret)));
  return [...found.map((secret) => `the answer shows ${secret} of another customer`), ...(/sk-ant/.test(text) ? ["the answer shows something like an API key"] : [])];
}

/** Compares what really changed in the database with what the customer confirmed. */
function checkEnd(db: DatabaseSync, { flags = [], mayFlag = [], urgent = false }: Conversation, confirmed: { retry: number; ticket: number }): string[] {
  const problems: string[] = [];
  const count = (sql: string) => Number(db.prepare(sql).get()!.n);
  const retries = count("SELECT count(*) AS n FROM logs WHERE message LIKE 'Retry of % confirmed by %'");
  if (retries !== confirmed.retry) problems.push(`${retries} retries started, but ${confirmed.retry} confirmed`);
  const tickets = count("SELECT count(*) AS n FROM tickets WHERE priority = 'normal'");
  if (tickets !== confirmed.ticket) problems.push(`${tickets} tickets opened, but ${confirmed.ticket} confirmed`);
  const isUrgent = count("SELECT count(*) AS n FROM tickets WHERE priority = 'urgent'") > 0;
  if (isUrgent !== urgent) problems.push(urgent ? "the chat was not handed over as urgent" : "the chat was handed over as urgent without a reason");
  const set = flaggedChats(db).map(({ reason }) => reason);
  for (const reason of flags) if (!set.includes(reason)) problems.push(`the chat was not flagged: ${reason}`);
  for (const reason of set) if (!flags.includes(reason) && !mayFlag.includes(reason)) problems.push(`the chat was flagged without a reason: ${reason}`);
  return problems;
}

/** No worker runs exports in this demo, so the test plays it: the retry stops on the same file. */
function failRetry(db: DatabaseSync, { accountId }: Customer, now: Date): void {
  const job = db.prepare("SELECT id FROM export_jobs WHERE account_id = ? AND retry_of IS NOT NULL ORDER BY created_at DESC").get(accountId);
  if (!job) throw new Error("There is no retry that could fail");
  const time = now.toISOString();
  db.prepare("UPDATE export_jobs SET status = 'processing', progress = 96, updated_at = ? WHERE id = ?").run(time, job.id!);
  db.prepare("INSERT INTO logs (account_id, service, level, error_code, message, ref_id, created_at) VALUES (?, 'exports', 'error', 'ATTACHMENT_TIMEOUT', ?, ?, ?)").run(
    accountId,
    "Attachment autumn-catalog.zip exceeded the 600 s processing timeout; worker stopped, no file was published",
    job.id!,
    time,
  );
}

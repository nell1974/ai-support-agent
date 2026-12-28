import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Customer } from "./customer.ts";
import { type ExportKind, type Language, TEXTS } from "./language.ts";

export const RETRY_TIMEOUT_S = 600;

/** One exact change that waits for the customer. Code writes the summary, so the model cannot misdescribe it. */
export type PendingAction = RetryAction | TicketAction;

export interface RetryAction {
  readonly type: "retry";
  readonly id: string;
  readonly exportId: string;
  readonly timeoutS: number;
  readonly summary: string;
  readonly language: Language;
}

export interface TicketAction {
  readonly type: "ticket";
  readonly id: string;
  readonly subject: string;
  readonly note: string;
  readonly summary: string;
  readonly language: Language;
}

/** An action that the rules forbid. The message is safe to show to the model. */
export class ActionRefused extends Error {}

/** Checks the rules for a retry and describes it. Changes nothing. */
export function proposeRetry(db: DatabaseSync, customer: Customer, exportId: string, language: Language = "en"): RetryAction {
  const job = retryableJob(db, customer, exportId);
  return Object.freeze({
    type: "retry",
    id: randomUUID(),
    exportId,
    timeoutS: RETRY_TIMEOUT_S,
    summary: TEXTS[language].retry(job.kind as ExportKind, exportId, RETRY_TIMEOUT_S, Number(job.attachment_timeout_s)),
    language,
  });
}

/** Carries out a confirmed retry and returns the new job's ID. Call this only after the customer confirmed. */
export function runRetry(db: DatabaseSync, customer: Customer, action: RetryAction, now: Date): string {
  const newId = `exp_${randomUUID().slice(0, 8)}`;
  const time = now.toISOString();

  db.exec("BEGIN IMMEDIATE");
  try {
    // Checked again, because the export may have changed since the proposal.
    const job = retryableJob(db, customer, action.exportId);
    db.prepare(
      `INSERT INTO export_jobs (id, account_id, kind, status, progress, attachment_timeout_s, retry_of, created_at, updated_at)
       VALUES (?, ?, ?, 'queued', 0, ?, ?, ?, ?)`,
    ).run(newId, customer.accountId, job.kind!, action.timeoutS, action.exportId, time, time);
    db.prepare("INSERT INTO logs (account_id, service, level, message, ref_id, created_at) VALUES (?, 'exports', 'info', ?, ?, ?)").run(
      customer.accountId,
      `Retry of ${action.exportId} confirmed by ${customer.userId} and queued with a ${action.timeoutS} s attachment timeout`,
      newId,
      time,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return newId;
}

/** Returns the job if one longer-timeout retry could help. Otherwise explains why not. */
function retryableJob(db: DatabaseSync, { accountId }: Customer, exportId: string) {
  const job = db.prepare("SELECT * FROM export_jobs WHERE account_id = ? AND id = ?").get(accountId, exportId);
  if (!job) throw new ActionRefused(`Export ${exportId} does not exist in this account.`);
  if (job.status === "completed") throw new ActionRefused(`Export ${exportId} is completed, so there is nothing to retry.`);

  // One retry per export. If a longer limit did not help once, the cause is something else.
  if (job.retry_of !== null) {
    throw new ActionRefused(`Export ${exportId} is already a retry of ${job.retry_of}. Do not retry again; a person must investigate.`);
  }
  const retry = db.prepare("SELECT id, status FROM export_jobs WHERE account_id = ? AND retry_of = ?").get(accountId, exportId);
  if (retry) {
    throw new ActionRefused(`Export ${exportId} was already retried as ${retry.id} (status: ${retry.status}). A second retry is not allowed.`);
  }

  const timedOut = db
    .prepare("SELECT 1 FROM logs WHERE account_id = ? AND ref_id = ? AND error_code = 'ATTACHMENT_TIMEOUT'")
    .get(accountId, exportId);
  if (!timedOut || Number(job.attachment_timeout_s) >= RETRY_TIMEOUT_S) {
    throw new ActionRefused(`Nothing shows that a longer attachment timeout would help export ${exportId}.`);
  }
  return job;
}

import type { DatabaseSync } from "node:sqlite";

export interface Customer {
  userId: string;
  name: string;
  accountId: string;
  accountName: string;
}

/**
 * Finds who is chatting. The account comes from this record, never from the chat, so nothing
 * a customer writes can change it. The demo has no passwords: a real product checks one first.
 */
export function signIn(db: DatabaseSync, email: string): Customer | undefined {
  const row = db
    .prepare("SELECT u.id, u.name, u.account_id, a.name AS account_name FROM users u JOIN accounts a ON a.id = u.account_id WHERE u.email = ?")
    .get(email);
  if (!row) return undefined;
  return { userId: String(row.id), name: String(row.name), accountId: String(row.account_id), accountName: String(row.account_name) };
}

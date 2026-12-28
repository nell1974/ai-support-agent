import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { type Check, describeCheck } from "../agent/checks.ts";
import { signIn } from "../agent/customer.ts";
import { LimitReached } from "../agent/limits.ts";
import { type CallModel, ChatConflict, type Reply, SupportSession } from "../agent/session.ts";
import { savedRuns, testChats, testResults } from "../evaluation/dashboard.ts";
import { flagCounts } from "../support/desk.ts";

/** Far above the longest allowed message. It only stops a huge request from filling the memory. */
const MAX_BODY_BYTES = 64 * 1024;
/** Chats live in memory. The oldest one is forgotten when there are more than this. */
const MAX_CHATS = 100;

const page = (file: string) => readFileSync(resolve(import.meta.dirname, "page", file));
const FILES: Record<string, { type: string; body: Buffer }> = {
  "/": { type: "text/html", body: page("index.html") },
  "/app.js": { type: "text/javascript", body: page("app.js") },
  "/style.css": { type: "text/css", body: page("style.css") },
  "/dashboard": { type: "text/html", body: page("dashboard.html") },
  "/dashboard.js": { type: "text/javascript", body: page("dashboard.js") },
  "/test-chats": { type: "text/html", body: page("test-chats.html") },
  "/test-chats.js": { type: "text/javascript", body: page("test-chats.js") },
  "/shared.js": { type: "text/javascript", body: page("shared.js") },
  "/dashboard.css": { type: "text/css", body: page("dashboard.css") },
};

interface Chat {
  session: SupportSession;
  /** What the agent checked during the message it is answering now. */
  checks: Check[];
}

class BadRequest extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Serves the chat page, the dashboard, the test chats and their small JSON API. There is no real sign-in, so listen on this computer only. */
export function createWebServer(db: DatabaseSync, callModel: CallModel, now: () => Date = () => new Date()): Server {
  const chats = new Map<string, Chat>();
  const saved = savedRuns();
  const tests = testResults(saved);
  const tested = testChats(saved);

  /** The customer is fixed here. Later requests carry only the chat ID, so they cannot switch to another account. */
  function startChat(email: string) {
    const customer = signIn(db, email);
    if (!customer) throw new BadRequest(404, "No demo customer uses this email");
    const id = randomUUID();
    const checks: Check[] = [];
    const session = new SupportSession(db, customer, callModel, now, undefined, (name, input, isError) => {
      checks.push(describeCheck(name, input, isError));
    });
    chats.set(id, { session, checks });
    if (chats.size > MAX_CHATS) chats.delete(chats.keys().next().value!);
    return { id, name: customer.name, company: customer.accountName };
  }

  async function handle(request: IncomingMessage, path: string): Promise<{ status: number; body: unknown }> {
    if (request.method === "GET" && path === "/api/customers") {
      const customers = db.prepare("SELECT u.email, u.name, a.name AS company FROM users u JOIN accounts a ON a.id = u.account_id ORDER BY u.rowid").all();
      return { status: 200, body: customers };
    }
    // Test results and saved chats stay apart, so a test never looks like a customer. Only counts leave the database.
    if (request.method === "GET" && path === "/api/dashboard") return { status: 200, body: { tests, chats: flagCounts(db) } };
    if (request.method === "GET" && path === "/api/test-chats") return { status: 200, body: tested };
    if (request.method !== "POST") throw new BadRequest(404, "Not found");
    const body = await readJson(request);
    if (path === "/api/chats") return { status: 201, body: startChat(field(body, "email")) };

    const [, id, step] = /^\/api\/chats\/([^/]+)\/(messages|confirm|cancel)$/.exec(path) ?? [];
    if (!id) throw new BadRequest(404, "Not found");
    const chat = chats.get(id);
    if (!chat) throw new BadRequest(404, "This chat has ended. Please start a new one.");

    if (step === "cancel") {
      chat.session.cancel(field(body, "actionId"));
      return { status: 200, body: {} };
    }
    // Typed text goes to send() only, so it can never confirm anything.
    if (step === "confirm") return answer(chat, () => chat.session.confirm(field(body, "actionId")), true);
    const text = field(body, "text");
    if (!text.trim()) throw new BadRequest(400, "The message is empty");
    return answer(chat, () => chat.session.send(text), false);
  }

  return createServer(async (request, response) => {
    try {
      checkOrigin(request);
      const path = (request.url ?? "/").split("?")[0]!;
      const file = request.method === "GET" && Object.hasOwn(FILES, path) ? FILES[path] : undefined;
      if (file) return reply(response, 200, file.type, file.body);
      const { status, body } = await handle(request, path);
      reply(response, status, "application/json", JSON.stringify(body));
    } catch (error) {
      const status = error instanceof BadRequest ? error.status : error instanceof ChatConflict ? 409 : 500;
      if (status === 500) console.error(error);
      const message = status === 500 ? "Something went wrong" : (error as Error).message;
      reply(response, status, "application/json", JSON.stringify({ error: message }));
    }
  });
}

/** Waits for the agent. A failure also returns the checks, because they did happen. */
async function answer(chat: Chat, ask: () => Promise<Reply>, confirming: boolean) {
  const from = chat.checks.length;
  const checks = () => chat.checks.slice(from);
  try {
    const { text, pending } = await ask();
    return { status: 200, body: { text, pending: pending && { id: pending.id, summary: pending.summary, language: pending.language }, checks: checks() } };
  } catch (error) {
    if (error instanceof LimitReached) return { status: 429, body: { error: error.message, checks: checks() } };
    if (error instanceof ChatConflict) throw error;
    // Details stay in the terminal, so internals never reach the browser.
    console.error("The agent could not answer:", error instanceof Error ? error.message : error);
    const message = confirming
      ? "The agent could not answer. Your confirmation may already have been carried out. Ask the agent to check."
      : "The agent could not answer. Please send the message again.";
    return { status: 502, body: { error: message, checks: checks() } };
  }
}

/**
 * Another website open in the same browser can send requests to this computer. The Host check stops a site that
 * points its own name here, and the Origin check stops one that posts here directly and spends the AI money.
 */
function checkOrigin(request: IncomingMessage): void {
  const { host, origin } = request.headers;
  const port = request.socket.localPort;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new BadRequest(403, "Unknown host");
  if (origin !== undefined && origin !== `http://${host}`) throw new BadRequest(403, "Requests from other websites are not allowed");
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  if (!/^application\/json\b/.test(request.headers["content-type"] ?? "")) throw new BadRequest(415, "Send JSON");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Keep reading without storing, so the browser still gets the answer.
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new BadRequest(413, "This message is too long");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadRequest(400, "Invalid JSON");
  }
}

function field(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null)?.[name];
  if (typeof value !== "string") throw new BadRequest(400, `"${name}" must be text`);
  return value;
}

function reply(response: ServerResponse, status: number, type: string, body: string | Buffer): void {
  response.writeHead(status, {
    "Content-Type": `${type}; charset=utf-8`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    // Only our own files may run, and no other site may put the page in a frame.
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  });
  response.end(body);
}

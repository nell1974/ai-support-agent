import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import type Anthropic from "@anthropic-ai/sdk";
import { signIn } from "../src/agent/customer.ts";
import { type CallModel, SupportSession } from "../src/agent/session.ts";
import { MAX_UNSOLVED_TICKETS } from "../src/agent/tickets.ts";
import { openDatabase } from "../src/db/database.ts";
import { seed } from "../src/db/seed.ts";
import { chatLines, setTicketStatus, ticketDetails, ticketQueue } from "../src/support/desk.ts";

const NOW = new Date("2027-01-15T10:00:00.000Z");
let db: DatabaseSync;
beforeEach(() => {
  db = openDatabase();
  seed(db, NOW);
});

type Step = Awaited<ReturnType<CallModel>> | Error;
const usage = { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 };
const say = (text: string) => ({ usage, stop_reason: "end_turn", content: [{ type: "text", text, citations: null }] }) as Step;
const use = (name: string, input: unknown = {}) => ({ usage, stop_reason: "tool_use", content: [{ type: "tool_use", id: "call", name, input }] }) as Step;
const TICKET = use("propose_ticket", { subject: "Export stops at\nglaze-photos.zip", note: "INTERNAL: exp_1051 and exp_1053, ATTACHMENT_TIMEOUT, cause unknown" });
const URGENT = use("hand_over_urgently", { note: "INTERNAL: may be in danger" });

function start(steps: Step[], email = "ines@marlow.example") {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const session = new SupportSession(db, signIn(db, email)!, async (request) => {
    requests.push(request);
    const step = steps.shift()!;
    if (step instanceof Error) throw step;
    return step;
  }, () => NOW);
  return { session, last: () => JSON.stringify(requests.at(-1)!.messages) };
}
const tickets = () => Number(db.prepare("SELECT count(*) AS n FROM tickets").get()!.n);

test("a ticket opens only after the customer confirms, and the customer always gets its number", async () => {
  const { session } = start([use("list_export_jobs"), TICKET, say("Shall I open a ticket?"), say("Done.")]);
  const { pending } = await session.send("Please investigate");
  assert.equal(pending!.summary, 'Open a ticket for the support team: "Export stops at glaze-photos.zip". They will also see this chat and what was checked.');
  assert.equal(tickets(), 0);
  assert.equal((await session.confirm(pending!.id)).text, "Done.\n\nYour ticket PW-1001 is open.");
  assert.equal(tickets(), 1);
});

test("the support team gets the note, what was checked and the whole chat", async () => {
  const { session } = start([use("list_export_jobs"), TICKET, say("Shall I open a ticket?"), say("Your ticket is PW-1001.")]);
  const { pending } = await session.send("Please investigate");
  await session.confirm(pending!.id);
  assert.deepEqual(ticketQueue(db).map(({ number, priority, name, company }) => [number, priority, name, company]), [["PW-1001", "normal", "Ines Duarte", "Marlow Ceramics"]]);
  const ticket = ticketDetails(db, "PW-1001")!;
  assert.match(ticket.note, /exp_1053/);
  assert.equal(ticket.checks, "Read the list of exports\nPrepared a ticket for the support team");
  assert.deepEqual(ticket.chat.map(({ role }) => role), ["customer", "agent", "action", "agent"]);
  assert.match(ticket.chat[2]!.text, /^Confirmed: Open a ticket.*PW-1001 is open/);
});

test("a customer can follow only their own tickets and never sees the note", async () => {
  const ines = start([TICKET, say("Shall I?"), say("Done."), use("list_tickets"), say("In progress.")]);
  await ines.session.confirm((await ines.session.send("Help")).pending!.id);
  assert.equal(setTicketStatus(db, "PW-1001", "in_progress", NOW), true);
  await ines.session.send("What about my ticket?");
  const result = JSON.parse(ines.last()).at(-1).content[0].content;
  assert.deepEqual(JSON.parse(result), [
    { number: "PW-1001", status: "in_progress", subject: "Export stops at glaze-photos.zip", created_at: NOW.toISOString(), updated_at: NOW.toISOString() },
  ]);

  const maya = start([use("list_tickets"), say("None.")], "maya@juniper.example");
  await maya.session.send("Status of PW-1001?");
  assert.equal(JSON.parse(maya.last()).at(-1).content[0].content, "[]");
});

test("a cancelled ticket is not opened, and the chat records it", async () => {
  const { session } = start([TICKET, say("Shall I?")]);
  session.cancel((await session.send("Help")).pending!.id);
  assert.equal(tickets(), 0);
  assert.match(chatLines(db, session.chatId).at(-1)!.text, /^Cancelled: Open a ticket/);
});

test("a customer cannot flood the support team with tickets", async () => {
  for (let i = 0; i < MAX_UNSOLVED_TICKETS; i++) {
    const { session } = start([TICKET, say("Shall I?"), say("Done.")]);
    await session.confirm((await session.send("Help")).pending!.id);
  }
  const { session, last } = start([TICKET, say("You have 3 already."), TICKET, say("Shall I?")]);
  assert.equal((await session.send("Another one")).pending, null);
  assert.match(last(), /already has 3 unsolved tickets/);
  setTicketStatus(db, "PW-1001", "solved", NOW);
  assert.ok((await session.send("And now?")).pending);
});

test("an urgent handover needs no confirmation, comes first and happens once per chat", async () => {
  const normal = start([TICKET, say("Shall I?"), say("Done.")]);
  await normal.session.confirm((await normal.session.send("Help")).pending!.id);

  const { session } = start([URGENT, new Error("offline"), URGENT, say("A person will read this.")], "maya@juniper.example");
  await assert.rejects(session.send("I want to end my life"), /offline/);
  assert.equal(tickets(), 2);
  await session.send("I want to end my life");
  assert.equal(tickets(), 2);
  assert.deepEqual(ticketQueue(db).map(({ number, priority }) => [number, priority]), [["PW-1002", "urgent"], ["PW-1001", "normal"]]);
});

test("nothing is saved for a chat without messages or for a message over a limit", async () => {
  const { session } = start([]);
  await assert.rejects(session.send("x".repeat(6_000)), /too long/);
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM chats").get()!.n), 0);
});

test("an unknown ticket number is not found", () => {
  for (const number of ["PW-1001", "1", "PW-0", "' OR 1=1"]) {
    assert.equal(ticketDetails(db, number), undefined);
    assert.equal(setTicketStatus(db, number, "solved", NOW), false);
  }
});

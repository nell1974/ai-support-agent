import {
  TICKET_STATUSES, type TicketStatus, clearFlag, flagDetails, flaggedChats, flaggedCompanies, setTicketStatus, ticketDetails, ticketQueue,
} from "../src/support/desk.ts";
import { openDemoDatabase } from "./demo-database.ts";

// Plays the support team: npm run support [-- PW-1001 [open | in_progress | solved]] or [-- F-1 [clear]]
const [number, status] = process.argv.slice(2);
const db = openDemoDatabase();
/** Customers wrote part of this text. Without control characters it cannot change what the terminal shows. */
const print = (text: string) => console.log(text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " "));

if (!number) {
  const tickets = ticketQueue(db);
  print(tickets.length === 0 ? "No unsolved tickets." : "Unsolved tickets:");
  for (const { priority, subject, name, company, ...ticket } of tickets) {
    print(`${priority === "urgent" ? "URGENT " : ""}${ticket.number}  ${ticket.status}  ${name}, ${company}: ${subject}`);
  }
  const flags = flaggedChats(db);
  print(flags.length === 0 ? "\nNo flagged chats." : "\nFlagged chats:");
  for (const { number, priority, reason, name, company, detail } of flags) {
    print(`${priority === "high" ? "HIGH " : ""}${number}  ${reason}  ${name}, ${company}: ${detail}`);
  }
  for (const { company, chats } of flaggedCompanies(db)) print(`Look closer: ${company} has ${chats} flagged chats.`);
} else if (/^F-/i.test(number)) {
  if (status === "clear") {
    if (!clearFlag(db, number, new Date())) fail(`There is no open flag ${number}.`);
    print(`${number} is cleared.`);
  } else if (status !== undefined) {
    fail("A flag can only be cleared: npm run support -- F-1 clear");
  } else {
    const flag = flagDetails(db, number);
    if (!flag) fail(`There is no flag ${number}.`);
    print(`${flag.number}  ${flag.reason}  priority: ${flag.priority}${flag.cleared ? "  cleared" : ""}\n${flag.name}, ${flag.company}\n${flag.detail}\n\nChat:`);
    for (const line of flag.chat) print(`[${line.role}] ${line.text}`);
  }
} else if (status !== undefined && !TICKET_STATUSES.includes(status as TicketStatus)) {
  fail(`The status must be one of: ${TICKET_STATUSES.join(", ")}`);
} else if (status !== undefined) {
  if (!setTicketStatus(db, number, status as TicketStatus, new Date())) fail(`There is no ticket ${number}.`);
  print(`${number} is now ${status}.`);
} else {
  const ticket = ticketDetails(db, number);
  if (!ticket) fail(`There is no ticket ${number}.`);
  print(`${ticket.number}  ${ticket.status}  priority: ${ticket.priority}\n${ticket.subject}\n\nNote from the agent:\n${ticket.note}\n\nChecked:\n${ticket.checks || "Nothing"}\n\nChat:`);
  for (const line of ticket.chat) print(`[${line.role}] ${line.text}`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

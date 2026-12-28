import { TICKET_STATUSES, type TicketStatus, setTicketStatus, ticketDetails, ticketQueue } from "../src/support/desk.ts";
import { openDemoDatabase } from "./demo-database.ts";

// Plays the support team: npm run support [-- PW-1001 [open | in_progress | solved]]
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

import { signIn } from "../src/agent/customer.ts";
import { LimitReached } from "../src/agent/limits.ts";
import { claude } from "../src/agent/model.ts";
import { type Reply, SupportSession } from "../src/agent/session.ts";
import { openDemoDatabase } from "./demo-database.ts";
import { type ChatMessage, MessageReader } from "./message-reader.ts";

const email = process.argv[2] ?? "maya@juniper.example";
const db = openDemoDatabase();
const customer = signIn(db, email);
if (!customer) {
  console.error(`No demo customer uses ${email}. The addresses are in src/db/seed.ts.`);
  process.exit(1);
}

if (!process.env.ANTHROPIC_API_KEY) console.warn("No ANTHROPIC_API_KEY found. See \"Chat in the terminal\" in README.md.");

const session = new SupportSession(db, customer, claude());
const reader = new MessageReader(process.stdin, process.stdout);
console.log(`Signed in as ${customer.name}, ${customer.accountName}. Press Ctrl+C to leave.\n`);

let pending: Reply["pending"] = null;
let message: ChatMessage | null;
while ((message = await reader.next())) {
  // Only an exact "yes" typed under the action counts. Anything else, such as a paste, is a normal message and cancels it.
  const confirmed: Reply["pending"] = pending && message.canConfirm && message.text.toLowerCase() === "yes" ? pending : null;
  pending = null;
  try {
    const reply: Reply = await (confirmed ? session.confirm(confirmed.id) : session.send(message.text));
    console.log(`\nAgent: ${reply.text}\n`);
    pending = reply.pending;
    if (pending) console.log(`[Confirm] ${pending.summary}\nType "yes" to start it. Anything else cancels it.\n`);
  } catch (error) {
    if (error instanceof LimitReached) {
      console.log(`\n[Limit] ${error.message}\n`);
      continue;
    }
    console.error(`\nThe agent could not answer: ${error instanceof Error ? error.message : error}\n`);
    if (confirmed) console.error("Your confirmation may already have been carried out. Ask the agent about the export to check.\n");
  }
}

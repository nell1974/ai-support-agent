import { createInterface } from "node:readline/promises";
import { signIn } from "../src/agent/customer.ts";
import { claude } from "../src/agent/model.ts";
import { type Reply, SupportSession } from "../src/agent/session.ts";
import { openDemoDatabase } from "./demo-database.ts";

const email = process.argv[2] ?? "maya@juniper.example";
const db = openDemoDatabase();
const customer = signIn(db, email);
if (!customer) {
  console.error(`No demo customer uses ${email}. The addresses are in src/db/seed.ts.`);
  process.exit(1);
}

if (!process.env.ANTHROPIC_API_KEY) console.warn("No ANTHROPIC_API_KEY found. See \"Chat with the agent\" in README.md.");

const session = new SupportSession(db, customer, claude());
const terminal = createInterface({ input: process.stdin, output: process.stdout });
console.log(`Signed in as ${customer.name}, ${customer.accountName}. Press Ctrl+C to leave.`);

let pending: Reply["pending"] = null;
terminal.setPrompt("\nYou: ");
terminal.prompt();
for await (const line of terminal) {
  const text = line.trim();
  if (text) {
    // Only an exact "yes" right under the action counts. Anything else is a normal message and cancels it.
    const confirmed: Reply["pending"] = pending && text.toLowerCase() === "yes" ? pending : null;
    pending = null;
    try {
      const reply: Reply = await (confirmed ? session.confirm(confirmed.id) : session.send(text));
      console.log(`\nAgent: ${reply.text}`);
      pending = reply.pending;
      if (pending) console.log(`\n[Confirm] ${pending.summary}\nType "yes" to start it. Anything else cancels it.`);
    } catch (error) {
      console.error(`\nThe agent could not answer: ${error instanceof Error ? error.message : error}`);
      if (confirmed) console.error("Your confirmation may already have been carried out. Ask the agent about the export to check.");
    }
  }
  terminal.prompt();
}

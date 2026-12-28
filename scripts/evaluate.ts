// Plays the scored conversations with the real model, so it needs a key and costs money. It never spends more than --budget.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { claude } from "../src/agent/model.ts";
import { CONVERSATIONS } from "../src/evaluation/conversations.ts";
import { report } from "../src/evaluation/report.ts";
import { Budget, type Result, runConversation, versionOf } from "../src/evaluation/run.ts";

const { values } = parseArgs({ options: { budget: { type: "string" }, only: { type: "string" }, file: { type: "string", default: "data/evaluation.json" } } });
const stop = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const usd = Number(values.budget);
if (!(usd > 0)) stop('Say how many dollars this run may cost, for example: npm run evaluate -- --budget 0.50 --only export-stuck,sso-down');
const only = values.only?.split(",");
const unknown = only?.find((id) => !CONVERSATIONS.some((conversation) => conversation.id === id));
if (unknown) stop(`There is no conversation "${unknown}".`);

// Finished conversations are kept, so a run that stopped can go on without paying for them again.
const version = versionOf(CONVERSATIONS);
let results: Result[] = [];
if (existsSync(values.file)) {
  const saved = JSON.parse(readFileSync(values.file, "utf8")) as { version: string; results: Result[] };
  if (saved.version !== version) stop(`${values.file} belongs to another version of the agent or the conversations. Choose another file with --file.`);
  results = saved.results;
}

const waiting = CONVERSATIONS.filter(({ id }) => (!only || only.includes(id)) && !results.some((result) => result.id === id && result.outcome !== null));
const budget = new Budget(usd);
const callModel = claude();
let spent = 0;
let stopped = false;

async function playNext(): Promise<void> {
  const conversation = waiting.shift();
  if (!conversation || stopped) return;
  const result = await runConversation(conversation, callModel, budget);
  spent += result.usd;
  results = [...results.filter(({ id }) => id !== conversation.id), result];
  writeFileSync(values.file, `${JSON.stringify({ version, results }, null, 2)}\n`);
  console.log(`${result.id}: ${result.outcome ?? "not scored"}, $${result.usd.toFixed(3)}`);
  // Out of money or no connection: the next conversation would stop too.
  if (result.outcome === null) stopped = true;
  return playNext();
}
// A few at a time saves minutes. More would risk the rate limits of the API and slow down the answers that are timed.
await Promise.all(Array.from({ length: 4 }, playNext));
console.log(`\nThis run cost $${spent.toFixed(3)}.\n\n${report(results, CONVERSATIONS.length)}`);

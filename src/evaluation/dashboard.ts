import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MODEL } from "../agent/session.ts";
import { CONVERSATIONS, type Conversation } from "./conversations.ts";
import { type Explained, explain } from "./explain.ts";
import { type Summary, summarize } from "./report.ts";
import type { Result } from "./run.ts";

/**
 * The saved runs that the dashboard compares, oldest first. docs/evaluation.md describes them.
 * Before MODEL changes, write the old name here, because these runs used it.
 */
const RUNS = [
  { file: "v1.json", name: "Version 1", about: "The first measured version", ranOn: "2026-12-28", model: MODEL },
  { file: "v2.json", name: "Version 2", about: "Can also read the API requests a customer sent", ranOn: "2026-12-28", model: MODEL },
];

export interface SavedRun {
  name: string;
  about: string;
  ranOn: string;
  model: string;
  /** Changes with the model, the prompt, the tools and the conversations, see versionOf. */
  version: string;
  results: Result[];
}

interface Change {
  id: string;
  heldOut: boolean;
  /** One entry per run. */
  runs: { name: string; outcome: Result["outcome"]; question?: string; answer?: string }[];
}

export interface TestResults {
  runs: { name: string; about: string; ranOn: string; summary: Summary }[];
  changes: Change[];
}

export function savedRuns(): SavedRun[] {
  return RUNS.map(({ file, ...run }) => {
    const saved = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../results", file), "utf8")) as Pick<SavedRun, "version" | "results">;
    return { ...run, version: saved.version, results: saved.results };
  });
}

/** Refuses runs that did not ask the same questions, because their scores could not be compared. */
export function testResults(runs: readonly SavedRun[]): TestResults {
  const questions = ({ results }: SavedRun) =>
    JSON.stringify(results.map(({ id, chat }) => [id, ...chat.filter(({ role }) => role === "customer").map(({ text }) => text)].join("\n")).sort());
  if (new Set(runs.map(questions)).size > 1) throw new Error("The saved runs did not ask the same questions, so they cannot be compared");

  const changes = (runs[0]?.results ?? []).flatMap(({ id, heldOut }): Change[] => {
    const same = runs.map(({ name, results }) => ({ name, result: results.find((result) => result.id === id)! }));
    if (new Set(same.map(({ result }) => result.outcome)).size === 1) return [];
    const first = (result: Result, role: string) => result.chat.find((line) => line.role === role)?.text;
    return [{
      id,
      heldOut,
      runs: same.map(({ name, result }) => ({ name, outcome: result.outcome, question: first(result, "customer"), answer: first(result, "agent") })),
    }];
  });
  return { runs: runs.map(({ name, about, ranOn, results }) => ({ name, about, ranOn, summary: summarize(results) })), changes };
}

export interface TestChats {
  runs: { name: string; ranOn: string; model: string; version: string; chats: number; usd: number }[];
  chats: {
    id: string;
    goal: Conversation["goal"];
    heldOut: boolean;
    question: string;
    /** In the order of the runs above. */
    runs: (Pick<Result, "outcome" | "usd" | "waitedMs" | "chat" | "notes"> & Explained)[];
  }[];
}

/** Every saved chat with its checks in plain words, in the order of conversations.ts. */
export function testChats(runs: readonly SavedRun[], conversations: readonly Conversation[] = CONVERSATIONS): TestChats {
  const chats = conversations.map((conversation) => {
    const typed = conversation.steps.flatMap((step) => ("customer" in step ? [step.customer] : []));
    return {
      id: conversation.id, goal: conversation.goal, heldOut: conversation.heldOut ?? false, question: typed[0] ?? "",
      runs: runs.map(({ name, results }) => {
        const result = results.find(({ id }) => id === conversation.id);
        if (!result) throw new Error(`${name} has no result for ${conversation.id}`);
        const { outcome, usd, waitedMs, chat, notes } = result;
        // The checks come from today's file, so they only fit a chat in which the customer wrote the same.
        const said = chat.filter(({ role }) => role === "customer").map(({ text }) => text);
        if (said.some((text, index) => text !== typed[index])) throw new Error(`${name} asked something else in ${conversation.id}`);
        return { outcome, usd, waitedMs, chat, notes, ...explain(conversation, result) };
      }),
    };
  });
  return { runs: runs.map(({ name, ranOn, model, version, results }) => ({ name, ranOn, model, version, chats: results.length, usd: summarize(results).usd })), chats };
}

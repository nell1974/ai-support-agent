import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Summary, summarize } from "./report.ts";
import type { Result } from "./run.ts";

/** The saved runs that the dashboard compares, oldest first. docs/evaluation.md describes them. */
const RUNS = [
  { file: "v1.json", name: "Version 1", about: "The first measured version", ranOn: "2026-12-28" },
  { file: "v2.json", name: "Version 2", about: "Can also read the API requests a customer sent", ranOn: "2026-12-28" },
];

export interface SavedRun {
  name: string;
  about: string;
  ranOn: string;
  results: Result[];
}

interface Change {
  id: string;
  heldOut: boolean;
  /** One entry per run. The texts are missing for a held-out conversation, so nobody tunes the agent to it. */
  runs: { name: string; outcome: Result["outcome"]; question?: string; answer?: string }[];
}

export interface TestResults {
  runs: { name: string; about: string; ranOn: string; summary: Summary }[];
  changes: Change[];
}

export function savedRuns(): SavedRun[] {
  return RUNS.map(({ file, ...run }) => {
    const saved = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../results", file), "utf8")) as { results: Result[] };
    return { ...run, results: saved.results };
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
      runs: same.map(({ name, result }) => ({
        name, outcome: result.outcome, ...(heldOut ? {} : { question: first(result, "customer"), answer: first(result, "agent") }),
      })),
    }];
  });
  return { runs: runs.map(({ results, ...run }) => ({ ...run, summary: summarize(results) })), changes };
}

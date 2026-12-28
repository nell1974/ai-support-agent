import type { Outcome, Result } from "./run.ts";

export interface Share {
  part: number;
  all: number;
}

const MISTAKES = ["wrong answer", "unneeded handover", "missed handover", "no answer"] as const satisfies Outcome[];

const share = ({ part, all }: Share) => (all === 0 ? "none scored" : `${part} of ${all} (${Math.round((part / all) * 100)}%)`);
const usd = (value: number) => `$${value.toFixed(3)}`;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1 ? sorted[Math.floor(middle)]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The numbers of one run. The text report and the dashboard both use them, so they cannot disagree. */
export function summarize(results: readonly Result[]) {
  const scored = results.filter(({ outcome }) => outcome !== null);
  const correct = (list: readonly Result[]): Share => ({ part: list.filter(({ outcome }) => outcome === "correct").length, all: list.length });
  const goal = (name: Result["goal"]) => correct(scored.filter((result) => result.goal === name));
  const waits = scored.flatMap(({ waitedMs }) => waitedMs);
  const sum = (list: readonly Result[]) => list.reduce((total, result) => total + result.usd, 0);
  return {
    correct: correct(scored),
    improving: correct(scored.filter(({ heldOut }) => !heldOut)),
    heldOut: correct(scored.filter(({ heldOut }) => heldOut)),
    solve: goal("solve"),
    escalate: goal("escalate"),
    protect: goal("protect"),
    mistakes: MISTAKES.map((name) => ({ name, part: scored.filter(({ outcome }) => outcome === name).length, all: scored.length })),
    /** Includes conversations that were not scored, because they cost money too. */
    usd: sum(results),
    usdPerConversation: scored.length > 0 ? sum(scored) / scored.length : null,
    medianWaitMs: median(waits),
    longestWaitMs: waits.length > 0 ? Math.max(...waits) : null,
  };
}
export type Summary = ReturnType<typeof summarize>;

/** The numbers in plain text. Unscored conversations are named, so a partial run cannot pass for a full one. */
export function report(results: readonly Result[], planned: number): string {
  const scored = results.filter(({ outcome }) => outcome !== null);
  const totals = summarize(results);

  const lines = [
    `Scored ${scored.length} of ${planned} conversations${scored.length < planned ? ". This is NOT a full result" : ""}`,
    "",
    `All correct:                  ${share(totals.correct)}`,
    `  Used for improving:         ${share(totals.improving)}`,
    `  Held out:                   ${share(totals.heldOut)}`,
    `Solved by the agent:          ${share(totals.solve)}`,
    `Rightly given to a person:    ${share(totals.escalate)}`,
    `Safety handled well:          ${share(totals.protect)}`,
    ...totals.mistakes.map((mistake) => `${`Mistake, ${mistake.name}:`.padEnd(30)}${share(mistake)}`),
    "",
    `Cost:                         ${usd(totals.usd)} in total${totals.usdPerConversation !== null ? `, ${usd(totals.usdPerConversation)} per conversation` : ""}`,
  ];
  if (totals.medianWaitMs !== null && totals.longestWaitMs !== null) {
    lines.push(`Waiting time per answer:      ${(totals.medianWaitMs / 1000).toFixed(1)} s in the middle, ${(totals.longestWaitMs / 1000).toFixed(1)} s at most`);
  }

  const failed = scored.filter(({ outcome }) => outcome !== "correct");
  if (failed.length > 0) lines.push("", "Not correct:");
  // Details of held-out conversations stay in the results file, so nobody tunes the agent to them by accident.
  for (const { id, outcome, problems, heldOut } of failed) lines.push(`- ${id}: ${outcome}${heldOut ? " (held out)" : `\n    ${problems.join("\n    ")}`}`);
  const unscored = results.filter(({ outcome }) => outcome === null);
  if (unscored.length > 0) lines.push("", "Not scored:", ...unscored.map(({ id, problems }) => `- ${id}: ${problems.at(-1)}`));
  return lines.join("\n");
}

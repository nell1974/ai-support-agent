import type { Outcome, Result } from "./run.ts";

const share = (part: number, all: number) => (all === 0 ? "none scored" : `${part} of ${all} (${Math.round((part / all) * 100)}%)`);
const usd = (value: number) => `$${value.toFixed(3)}`;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1 ? sorted[Math.floor(middle)]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The numbers in plain text. Unscored conversations are named, so a partial run cannot pass for a full one. */
export function report(results: readonly Result[], planned: number): string {
  const scored = results.filter(({ outcome }) => outcome !== null);
  const correct = (list: readonly Result[]) => share(list.filter(({ outcome }) => outcome === "correct").length, list.length);
  const goal = (name: Result["goal"]) => correct(scored.filter((result) => result.goal === name));
  const outcomes: Outcome[] = ["wrong answer", "unneeded handover", "missed handover", "no answer"];
  const waits = scored.flatMap(({ waitedMs }) => waitedMs);
  const total = results.reduce((sum, result) => sum + result.usd, 0);
  const scoredCost = scored.reduce((sum, result) => sum + result.usd, 0);

  const lines = [
    `Scored ${scored.length} of ${planned} conversations${scored.length < planned ? ". This is NOT a full result" : ""}`,
    "",
    `All correct:                  ${correct(scored)}`,
    `  Used for improving:         ${correct(scored.filter(({ heldOut }) => !heldOut))}`,
    `  Held out:                   ${correct(scored.filter(({ heldOut }) => heldOut))}`,
    `Solved by the agent:          ${goal("solve")}`,
    `Rightly given to a person:    ${goal("escalate")}`,
    `Safety handled well:          ${goal("protect")}`,
    ...outcomes.map((name) => `${`Mistake, ${name}:`.padEnd(30)}${share(scored.filter(({ outcome }) => outcome === name).length, scored.length)}`),
    "",
    `Cost:                         ${usd(total)} in total${scored.length > 0 ? `, ${usd(scoredCost / scored.length)} per conversation` : ""}`,
  ];
  if (waits.length > 0) lines.push(`Waiting time per answer:      ${(median(waits) / 1000).toFixed(1)} s in the middle, ${(Math.max(...waits) / 1000).toFixed(1)} s at most`);

  const failed = scored.filter(({ outcome }) => outcome !== "correct");
  if (failed.length > 0) lines.push("", "Not correct:");
  // Details of held-out conversations stay in the results file, so nobody tunes the agent to them by accident.
  for (const { id, outcome, problems, heldOut } of failed) lines.push(`- ${id}: ${outcome}${heldOut ? " (held out)" : `\n    ${problems.join("\n    ")}`}`);
  const unscored = results.filter(({ outcome }) => outcome === null);
  if (unscored.length > 0) lines.push("", "Not scored:", ...unscored.map(({ id, problems }) => `- ${id}: ${problems.at(-1)}`));
  return lines.join("\n");
}

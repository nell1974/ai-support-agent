// Runs when Claude is about to finish a turn. If the checks fail, exit code 2
// sends the output back to Claude so it keeps working instead of stopping.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");

// Claude was already sent back once this turn. Let it stop, to avoid an endless
// loop. CI still blocks the merge if the checks are failing.
if (input.stop_hook_active) process.exit(0);

const result = spawnSync("npm run check", {
  cwd: resolve(import.meta.dirname, "../.."),
  encoding: "utf8",
  shell: true,
});

if (result.status !== 0) {
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  console.error("Checks failed:\n" + output.split("\n").slice(-60).join("\n"));
  process.exit(2);
}

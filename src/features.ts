import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface Feature {
  id: string;
  milestone: number;
  description: string;
  /** Test file that proves the feature works, or null if not written yet. */
  test: string | null;
  passes: boolean;
}

export function loadFeatures(path: string): Feature[] {
  return JSON.parse(readFileSync(path, "utf8")) as Feature[];
}

/** Returns every problem found. An empty list means the feature list is honest. */
export function findProblems(features: Feature[], root: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const feature of features) {
    if (seen.has(feature.id)) problems.push(`${feature.id}: duplicate id`);
    seen.add(feature.id);

    if (!feature.passes) continue;
    if (feature.test === null) {
      problems.push(`${feature.id}: marked as passing without a test`);
    } else if (!existsSync(resolve(root, feature.test))) {
      problems.push(`${feature.id}: test file not found: ${feature.test}`);
    }
  }
  return problems;
}

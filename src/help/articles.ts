import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

export interface Article {
  /** The file name without .md. */
  id: string;
  title: string;
  text: string;
}

const folder = resolve(import.meta.dirname, "../../articles");

/** All help articles for customers. The first line of each file is its title. */
export const ARTICLES: readonly Article[] = readdirSync(folder)
  .filter((file) => file.endsWith(".md"))
  .sort()
  .map((file) => {
    const text = readFileSync(resolve(folder, file), "utf8").replaceAll("\r\n", "\n");
    const title = /^# (.+)\n/.exec(text)?.[1];
    if (!title) throw new Error(`articles/${file} must start with "# Title"`);
    return { id: file.slice(0, -3), title, text };
  });

export const findArticle = (id: unknown): Article | undefined => ARTICLES.find((article) => article.id === id);

/** Adds the title of every article that was opened but not named, so an answer from the help center always shows its source. */
export function cite(answer: string, opened: readonly Article[]): string {
  const missing = opened.filter(({ title }) => !answer.includes(title));
  if (missing.length === 0) return answer;
  return `${answer}\n\n${missing.map(({ title }) => `Help article: ${title}`).join("\n")}`;
}

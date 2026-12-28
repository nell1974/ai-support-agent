import type { DatabaseSync } from "node:sqlite";
import type Anthropic from "@anthropic-ai/sdk";
import { route } from "../api/router.ts";
import { ARTICLES, findArticle } from "../help/articles.ts";
import { ActionRefused, type PendingAction, proposeRetry } from "./actions.ts";
import type { Customer } from "./customer.ts";

export interface ToolOutcome {
  content: string;
  isError: boolean;
  /** Set when the tool prepared a change that now waits for the customer. */
  action?: PendingAction;
}

const schema = (properties: Record<string, unknown> = {}) => ({
  type: "object" as const,
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

// No tool takes an account. The signed-in customer decides it, so the model has nothing to get wrong.
export const TOOLS: Anthropic.Tool[] = [
  {
    name: "list_export_jobs",
    description:
      "Lists the customer's export jobs, newest first. A job can say 'processing' although its worker has stopped, " +
      "so compare updated_at with the current time and read the job's logs. retry_of names the job that a retry repeats.",
    strict: true,
    input_schema: schema(),
  },
  {
    name: "get_logs",
    description:
      "Returns the customer's logs for one service, newest first. Pass a job ID as ref_id to see only that job's logs, " +
      "or null for all logs of the service. Error logs contain the cause of a failure.",
    strict: true,
    input_schema: schema({
      service: { type: "string", enum: ["exports", "sync", "auth", "api", "dashboard"] },
      ref_id: { type: ["string", "null"], description: "A job ID such as exp_1000, or null" },
    }),
  },
  {
    name: "check_service_status",
    description: "Returns the platform-wide health of every Parcelwren service. Use it to rule an incident in or out.",
    strict: true,
    input_schema: schema(),
  },
  {
    name: "propose_export_retry",
    description:
      "Prepares a retry of one export with a longer attachment timeout. It does not start the retry: the customer sees the exact " +
      "action and must confirm it first. Use it only after the logs show an attachment timeout. It is refused if the export was already retried.",
    strict: true,
    input_schema: schema({ export_id: { type: "string", description: "ID of the stuck export job" } }),
  },
  {
    name: "read_help_article",
    description:
      "Returns one help article. Read it before you explain how to do something in Parcelwren. These are all the articles:\n" +
      ARTICLES.map(({ id, title }) => `- ${id}: ${title}`).join("\n"),
    strict: true,
    input_schema: schema({ article: { type: "string", enum: ARTICLES.map(({ id }) => id) } }),
  },
];

/** Runs one tool for the signed-in customer. A failure becomes an answer that the model can react to. */
export function runTool(db: DatabaseSync, customer: Customer, name: string, input: unknown): ToolOutcome {
  const args = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const account = `/accounts/${encodeURIComponent(customer.accountId)}`;

  switch (name) {
    case "list_export_jobs":
      return read(db, `${account}/export-jobs`);
    case "get_logs": {
      const query = new URLSearchParams({ service: String(args.service) });
      if (typeof args.ref_id === "string") query.set("ref_id", args.ref_id);
      return read(db, `${account}/logs?${query}`);
    }
    case "check_service_status":
      return read(db, "/service-status");
    case "propose_export_retry":
      try {
        const action = proposeRetry(db, customer, String(args.export_id));
        return { content: `Not started. Waiting for the customer to confirm: ${action.summary}`, isError: false, action };
      } catch (error) {
        if (error instanceof ActionRefused) return { content: error.message, isError: true };
        throw error;
      }
    case "read_help_article": {
      const article = findArticle(args.article);
      return article ? { content: article.text, isError: false } : { content: "This help article does not exist.", isError: true };
    }
    default:
      return { content: `Unknown tool: ${name}`, isError: true };
  }
}

/** Uses the same router as the HTTP API, so both follow the same checks. */
function read(db: DatabaseSync, target: string): ToolOutcome {
  const { status, body } = route(db, target);
  return { content: JSON.stringify(body), isError: status !== 200 };
}

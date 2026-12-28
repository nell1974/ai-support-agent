import { findArticle } from "../help/articles.ts";

/** One line in the side panel. */
export interface Check {
  label: string;
  /** False when the tool gave an error, for example because the rules forbid a retry. */
  ok: boolean;
}

/** Describes a tool call in plain words. Code writes the text, so the panel shows what really ran, not what the model says. */
export function describeCheck(name: string, input: unknown, isError: boolean): Check {
  const args = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  return { label: label(name, args), ok: !isError };
}

function label(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "list_export_jobs":
      return "Read the list of exports";
    case "get_logs":
      return typeof args.ref_id === "string" ? `Read ${args.service} logs for ${args.ref_id}` : `Read all ${args.service} logs`;
    case "list_api_requests":
      return "Read the list of API requests";
    case "check_service_status":
      return "Checked the service status";
    case "propose_export_retry":
      return `Asked to retry ${args.export_id}`;
    case "read_help_article":
      return `Read the help article ${findArticle(args.article)?.title ?? args.article}`;
    case "propose_ticket":
      return "Prepared a ticket for the support team";
    case "list_tickets":
      return "Read the customer's tickets";
    case "hand_over_urgently":
      return "Handed the chat over to a person at once";
    case "flag_chat":
      return `Flagged the chat for a person to review: ${String(args.reason).replaceAll("_", " ")}`;
    default:
      return `Tried an unknown tool: ${name}`;
  }
}

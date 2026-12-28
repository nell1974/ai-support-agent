import Anthropic from "@anthropic-ai/sdk";
import type { CallModel } from "./session.ts";

/** Connects to the Claude API. The key comes from the environment and is never part of a request the model can read. */
export function claude(): CallModel {
  // No automatic retries: a repeated call could be billed twice without the spending limits seeing it.
  const client = new Anthropic({ maxRetries: 0, timeout: 60_000 });
  return (request) => client.messages.create(request);
}

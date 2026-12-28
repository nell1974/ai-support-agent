import Anthropic from "@anthropic-ai/sdk";
import type { CallModel } from "./session.ts";

/** Connects to the Claude API. The key comes from the environment and is never part of a request the model can read. */
export function claude(): CallModel {
  const client = new Anthropic();
  return (request) => client.messages.create(request);
}

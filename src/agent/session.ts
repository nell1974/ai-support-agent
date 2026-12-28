import type { DatabaseSync } from "node:sqlite";
import type Anthropic from "@anthropic-ai/sdk";
import { ActionRefused, type PendingAction, runRetry } from "./actions.ts";
import type { Customer } from "./customer.ts";
import { systemPrompt } from "./prompt.ts";
import { TOOLS, runTool } from "./tools.ts";

export const MODEL = "claude-opus-5-6";
/** Stops a conversation turn that keeps calling tools without reaching an answer. */
export const MAX_MODEL_CALLS = 10;

/** The one thing the agent needs from the model API. Tests pass a scripted version. */
export type CallModel = (request: Anthropic.MessageCreateParamsNonStreaming) => Promise<Pick<Anthropic.Message, "content" | "stop_reason">>;

export interface Reply {
  text: string;
  /** A change that waits for the customer. Show its summary and pass its ID to confirm(). */
  pending: PendingAction | null;
}

/** One conversation with one signed-in customer. */
export class SupportSession {
  readonly #db: DatabaseSync;
  readonly #customer: Customer;
  readonly #callModel: CallModel;
  readonly #now: () => Date;
  readonly #system: string;
  #messages: Anthropic.MessageParam[] = [];
  /** Facts for the model about confirmed or cancelled actions, sent with the next message. */
  #notes: string[] = [];
  #pending: PendingAction | null = null;
  #busy = false;

  constructor(db: DatabaseSync, customer: Customer, callModel: CallModel, now: () => Date = () => new Date()) {
    this.#db = db;
    this.#customer = customer;
    this.#callModel = callModel;
    this.#now = now;
    this.#system = systemPrompt(customer, now());
  }

  /** Answers a chat message. Any message cancels a waiting action, because only confirm() may start one. */
  send(text: string): Promise<Reply> {
    return this.#exclusive(() => {
      if (this.#pending) {
        this.#notes.push(`The customer did not confirm this action, so it was cancelled: ${this.#pending.summary}`);
        this.#pending = null;
      }
      return this.#turn(text);
    });
  }

  /** Runs the waiting action. Call this from the app's confirm control only, never because of the model's output. */
  confirm(actionId: string): Promise<Reply> {
    return this.#exclusive(() => {
      const action = this.#pending;
      if (!action || action.id !== actionId) throw new Error("This action is not waiting for confirmation");
      this.#pending = null;
      try {
        const newId = runRetry(this.#db, this.#customer, action, this.#now());
        this.#notes.push(`The customer confirmed the action and it was carried out. The new export job is ${newId} and its status is queued.`);
      } catch (error) {
        if (!(error instanceof ActionRefused)) throw error;
        this.#notes.push(`The customer confirmed the action, but nothing was changed: ${error.message}`);
      }
      return this.#turn("I confirm this action.");
    });
  }

  /** Two turns at once would mix up the conversation and the waiting action. */
  async #exclusive(work: () => Promise<Reply>): Promise<Reply> {
    if (this.#busy) throw new Error("The agent is still answering the previous message");
    this.#busy = true;
    try {
      return await work();
    } finally {
      this.#busy = false;
    }
  }

  async #turn(text: string): Promise<Reply> {
    const start = this.#messages.length;
    this.#messages.push({ role: "user", content: text });
    if (this.#notes.length > 0) this.#messages.push({ role: "system", content: this.#notes.join("\n") });
    try {
      const reply = await this.#answer();
      this.#notes = [];
      return reply;
    } catch (error) {
      // Forget the unfinished turn, so the customer can send the message again. The notes stay for that turn.
      this.#messages.length = start;
      this.#pending = null;
      throw error;
    }
  }

  async #answer(): Promise<Reply> {
    for (let call = 0; call < MAX_MODEL_CALLS; call++) {
      const { content, stop_reason } = await this.#callModel({
        model: MODEL,
        max_tokens: 16_000,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: this.#system,
        tools: TOOLS,
        messages: [...this.#messages],
      });

      // Any other reason, such as a refusal or a cut-off answer, can leave a half-written tool call.
      if (stop_reason !== "end_turn" && stop_reason !== "tool_use") throw new Error(`The model stopped early: ${stop_reason}`);
      this.#messages.push({ role: "assistant", content });

      if (stop_reason === "end_turn") {
        const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n").trim();
        if (!text) throw new Error("The model gave an empty answer");
        return { text, pending: this.#pending };
      }
      const results = content.flatMap((block) => (block.type === "tool_use" ? [this.#useTool(block)] : []));
      this.#messages.push({ role: "user", content: results });
    }
    throw new Error(`No answer after ${MAX_MODEL_CALLS} model calls`);
  }

  #useTool({ id, name, input }: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
    const { content, isError, action } = runTool(this.#db, this.#customer, name, input);
    if (action && this.#pending) {
      return { type: "tool_result", tool_use_id: id, content: "Another action is already waiting for the customer.", is_error: true };
    }
    if (action) this.#pending = action;
    return { type: "tool_result", tool_use_id: id, content, is_error: isError };
  }
}

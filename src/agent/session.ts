import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type Anthropic from "@anthropic-ai/sdk";
import { ActionRefused, type PendingAction, runRetry } from "./actions.ts";
import { type Article, cite, findArticle } from "../help/articles.ts";
import { describeCheck } from "./checks.ts";
import type { Customer } from "./customer.ts";
import { flagChat, foreignJob } from "./flags.ts";
import { TEXTS } from "./language.ts";
import { LIMITS, LimitReached, type Limits } from "./limits.ts";
import { systemPrompt } from "./prompt.ts";
import { PRICE, type Usage, costOf, micro, reserve, settle } from "./spending.ts";
import { openTicket, openUrgentTicket } from "./tickets.ts";
import { TOOLS, runTool } from "./tools.ts";
import { type Role, saveLine } from "./transcript.ts";

export const MODEL = "claude-opus-5-6";
/** Less room than this is not enough for a useful answer. */
const MIN_REPLY_TOKENS = 1_000;

/** The one thing the agent needs from the model API. Tests pass a scripted version. */
export type CallModel = (request: Anthropic.MessageCreateParamsNonStreaming) => Promise<Pick<Anthropic.Message, "content" | "stop_reason"> & { usage: Usage }>;

export interface Reply {
  text: string;
  /** A change that waits for the customer. Show its summary and pass its ID to confirm(). */
  pending: PendingAction | null;
}

/** The request does not fit what the chat is doing right now. The message is safe to show. */
export class ChatConflict extends Error {}

/** Told about every tool the agent used, so an app can show what was checked. */
export type OnTool = (name: string, input: unknown, isError: boolean) => void;

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** One conversation with one signed-in customer. */
export class SupportSession {
  readonly chatId = randomUUID();
  readonly #db: DatabaseSync;
  readonly #customer: Customer;
  readonly #callModel: CallModel;
  readonly #now: () => Date;
  readonly #system: Anthropic.TextBlockParam[];
  readonly #limits: Limits;
  readonly #onTool: OnTool;
  #messages: Anthropic.MessageParam[] = [];
  /** Facts for the model about confirmed or cancelled actions, sent with the next message. */
  #notes: string[] = [];
  #pending: PendingAction | null = null;
  /** The help articles that the model opened for the current message. */
  #opened: Article[] = [];
  /** Everything the agent checked in this chat, for a person who takes over. */
  #checked: string[] = [];
  #busy = false;
  #sent = 0;
  /** The most tokens that the first `messages` of the conversation can take, together with the prompt and tools. */
  #known: { messages: number; tokens: number };

  constructor(
    db: DatabaseSync,
    customer: Customer,
    callModel: CallModel,
    now: () => Date = () => new Date(),
    limits: Limits = LIMITS,
    onTool: OnTool = () => {},
  ) {
    this.#db = db;
    this.#customer = customer;
    this.#callModel = callModel;
    this.#now = now;
    this.#limits = limits;
    this.#onTool = onTool;
    this.#system = systemPrompt(customer, now());
    // A token is at least one byte. The extra 1,000 cover what the API adds around the tools.
    this.#known = { messages: 0, tokens: bytes([this.#system, TOOLS]) + 1_000 };
  }

  /** Answers a chat message. Any message cancels a waiting action, because only confirm() may start one. */
  send(text: string): Promise<Reply> {
    return this.#exclusive(() => {
      this.#dropPending();
      return this.#turn(text);
    });
  }

  /** Cancels the waiting action without asking the model, so it costs nothing. The model hears about it with the next message. */
  cancel(actionId: string): void {
    if (this.#busy) throw new ChatConflict("The agent is still answering the previous message");
    if (this.#pending?.id !== actionId) throw new ChatConflict("This action is not waiting for confirmation");
    this.#dropPending();
  }

  #dropPending(): void {
    if (!this.#pending) return;
    this.#notes.push(`The customer did not confirm this action, so it was cancelled: ${this.#pending.summary}`);
    this.#save("action", `Cancelled: ${this.#pending.summary}`);
    this.#pending = null;
  }

  /** Runs the waiting action. Call this from the app's confirm control only, never because of the model's output. */
  confirm(actionId: string): Promise<Reply> {
    return this.#exclusive(async () => {
      const action = this.#pending;
      if (!action || action.id !== actionId) throw new ChatConflict("This action is not waiting for confirmation");
      this.#pending = null;
      let outcome: string;
      let ticket: string | undefined;
      try {
        if (action.type === "retry") {
          const newId = runRetry(this.#db, this.#customer, action, this.#now());
          this.#notes.push(`The customer confirmed the action and it was carried out. The new export job is ${newId} and its status is queued.`);
          outcome = TEXTS[action.language].retried(newId);
        } else {
          ticket = openTicket(this.#db, this.#customer, { ...action, chatId: this.chatId, checks: this.#checked.join("\n") }, this.#now());
          this.#notes.push(`The customer confirmed the action and it was carried out. The new ticket is ${ticket} and its status is open.`);
          outcome = TEXTS[action.language].ticketOpen(ticket);
        }
      } catch (error) {
        if (!(error instanceof ActionRefused)) throw error;
        this.#notes.push(`The customer confirmed the action, but nothing was changed: ${error.message}`);
        outcome = `Nothing was changed: ${error.message}`;
      }
      this.#save("action", `Confirmed: ${action.summary} ${outcome}`);
      try {
        const reply = await this.#turn("I confirm this action.", false);
        // The customer needs the number to track the ticket, so it never depends on the model.
        return ticket && !reply.text.includes(ticket) ? { ...reply, text: `${reply.text}\n\n${outcome}` } : reply;
      } catch (error) {
        // The action itself costs no AI money, so a limit must not hide what happened.
        if (error instanceof LimitReached) return { text: `${outcome} ${error.message}`, pending: null };
        // Neither must a failed model call. The reason stays in the terminal.
        console.error("The agent could not answer after a confirmation:", error instanceof Error ? error.message : error);
        return { text: `${outcome} ${TEXTS[action.language].noReply}`, pending: null };
      }
    });
  }

  /** Two turns at once would mix up the conversation and the waiting action. */
  async #exclusive(work: () => Promise<Reply>): Promise<Reply> {
    if (this.#busy) throw new ChatConflict("The agent is still answering the previous message");
    this.#busy = true;
    try {
      return await work();
    } finally {
      this.#busy = false;
    }
  }

  #save(role: Role, text: string): void {
    saveLine(this.#db, this.chatId, this.#customer, role, text, this.#now());
  }

  async #turn(text: string, typed = true): Promise<Reply> {
    if (text.length > this.#limits.messageChars) {
      throw new LimitReached(`This message is too long. Please keep it under ${this.#limits.messageChars} characters.`);
    }
    if (this.#sent >= this.#limits.messagesPerChat) throw new LimitReached("This chat has reached its length limit. Please start a new one.");
    const spender = { pool: "customers", companyId: this.#customer.accountId, userId: this.#customer.userId } as const;
    const reservation = reserve(this.#db, spender, this.#limits, this.#now());
    this.#sent++;

    this.#opened = [];
    const bill = { spent: 0 };
    const start = this.#messages.length;
    const known = this.#known;
    this.#messages.push({ role: "user", content: text });
    if (this.#notes.length > 0) this.#messages.push({ role: "system", content: this.#notes.join("\n") });
    try {
      // Saved only after the limits allowed it, so spam cannot fill the database.
      if (typed) this.#save("customer", text);
      const reply = await this.#answer(bill);
      this.#save("agent", reply.text);
      this.#notes = [];
      return reply;
    } catch (error) {
      // Forget the unfinished turn, so the customer can send the message again. The notes stay for that turn.
      this.#messages.length = start;
      this.#known = known;
      this.#pending = null;
      throw error;
    } finally {
      settle(this.#db, reservation, bill.spent);
    }
  }

  async #answer(bill: { spent: number }): Promise<Reply> {
    for (let call = 0; call < this.#limits.modelCallsPerMessage; call++) {
      // Plan for the worst price, where nothing comes from the cache, and give the reply only what is left.
      const inputCost = (this.#known.tokens + bytes(this.#messages.slice(this.#known.messages))) * PRICE.cacheWrite;
      const left = micro(this.#limits.usdPerMessage) - bill.spent - inputCost;
      const maxTokens = Math.min(this.#limits.replyTokens, Math.floor(left / PRICE.output));
      if (maxTokens < MIN_REPLY_TOKENS) throw new LimitReached("This question needs more work than I can do in one message. Please start a new chat about one problem.");

      const { content, stop_reason, usage } = await this.#callModel({
        model: MODEL,
        max_tokens: maxTokens,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: this.#system,
        tools: TOOLS,
        messages: [...this.#messages],
      }).catch((error: unknown) => {
        // An error answer from the API is free. After a lost connection nobody knows, so count the most it can have cost.
        if (typeof (error as { status?: unknown } | null)?.status !== "number") bill.spent += inputCost + maxTokens * PRICE.output;
        throw error;
      });
      bill.spent += costOf(usage);

      // Any other reason, such as a refusal or a cut-off answer, can leave a half-written tool call.
      if (stop_reason !== "end_turn" && stop_reason !== "tool_use") throw new Error(`The model stopped early: ${stop_reason}`);
      this.#messages.push({ role: "assistant", content });
      this.#known = {
        messages: this.#messages.length,
        tokens: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + usage.output_tokens,
      };

      if (stop_reason === "end_turn") {
        const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n").trim();
        if (!text) throw new Error("The model gave an empty answer");
        return { text: cite(text, this.#opened), pending: this.#pending };
      }
      const results = content.flatMap((block) => (block.type === "tool_use" ? [this.#useTool(block)] : []));
      this.#messages.push({ role: "user", content: results });
    }
    throw new LimitReached(`No answer after ${this.#limits.modelCallsPerMessage} steps, so I stopped. Please ask about one specific problem.`);
  }

  #useTool({ id, name, input }: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
    const { content, isError, action, urgentNote, flag } = runTool(this.#db, this.#customer, name, input);
    const refused = Boolean(action && this.#pending);
    this.#onTool(name, input, isError || refused);
    const check = describeCheck(name, input, isError || refused);
    this.#checked.push(check.ok ? check.label : `${check.label} (refused or failed)`);
    const foreign = foreignJob(this.#db, this.#customer, input);
    if (foreign) flagChat(this.#db, this.chatId, "other_customer_data", `The agent was led to look up ${foreign}, which belongs to another customer.`, this.#now());
    if (flag && !flagChat(this.#db, this.chatId, flag.reason, flag.detail, this.#now())) {
      return { type: "tool_result", tool_use_id: id, content: "Not flagged: this customer may be in danger.", is_error: true };
    }
    if (urgentNote !== undefined) {
      const ticket = openUrgentTicket(this.#db, this.#customer, { chatId: this.chatId, note: urgentNote, checks: this.#checked.join("\n") }, this.#now());
      return { type: "tool_result", tool_use_id: id, content: `Done. The chat is now urgent ticket ${ticket} in the support team's queue. Nobody has read it yet.` };
    }
    if (refused) {
      return { type: "tool_result", tool_use_id: id, content: "Another action is already waiting for the customer.", is_error: true };
    }
    if (action) this.#pending = action;
    const article = name === "read_help_article" && !isError ? findArticle((input as { article?: unknown }).article) : undefined;
    if (article && !this.#opened.includes(article)) this.#opened.push(article);
    return { type: "tool_result", tool_use_id: id, content, is_error: isError };
  }
}

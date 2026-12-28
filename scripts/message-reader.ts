import { createInterface, type Interface } from "node:readline";

/** The lines of one paste arrive almost at once. A pause this long means the message is complete. */
const PASTE_GAP_MS = 150;

export interface ChatMessage {
  text: string;
  /** True for a single line entered after the prompt appeared. Only such a line may confirm an action. */
  canConfirm: boolean;
}

/** Reads chat messages from a terminal. A paste of many lines is one message. */
export class MessageReader {
  readonly #terminal: Interface;
  #lines: string[] = [];
  /** Something was entered before the prompt, so the customer had not seen what it asks. */
  #early = false;
  #deliver: ((message: ChatMessage | null) => void) | null = null;
  #timer: NodeJS.Timeout | undefined;
  #closed = false;

  constructor(input: NodeJS.ReadableStream, output: NodeJS.WritableStream, terminal?: boolean) {
    // The prompt is a single row on purpose. With a line break in it, readline erases the row above, which cut off replies.
    this.#terminal = createInterface({ input, output, terminal, prompt: "You: " });
    this.#terminal.on("line", (line) => {
      this.#lines.push(line);
      this.#wait();
    });
    this.#terminal.on("SIGINT", () => {
      this.#lines = [];
      this.#terminal.close();
    });
    this.#terminal.on("close", () => {
      this.#closed = true;
      this.#finish();
    });
  }

  /** Shows the prompt and waits for the next message. Returns null when the customer leaves. */
  next(): Promise<ChatMessage | null> {
    this.#early = this.#lines.length > 0 || this.#terminal.line !== "";
    return new Promise((resolve) => {
      this.#deliver = resolve;
      if (this.#closed) return this.#finish();
      this.#terminal.prompt(true);
      if (this.#lines.length > 0) this.#wait();
    });
  }

  #wait(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      // A paste often ends without a line break. Its last line then stays in the input until Enter is pressed.
      if (this.#terminal.line === "") this.#finish();
    }, PASTE_GAP_MS);
  }

  #finish(): void {
    clearTimeout(this.#timer);
    if (!this.#deliver) return;
    const text = this.#lines.join("\n").trim();
    const canConfirm = this.#lines.length === 1 && !this.#early;
    this.#lines = [];
    this.#early = false;
    if (!text && !this.#closed) return this.#terminal.prompt();
    const deliver = this.#deliver;
    this.#deliver = null;
    deliver(text ? { text, canConfirm } : null);
  }
}

import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { MessageReader } from "../scripts/message-reader.ts";

let input: PassThrough;
let screen: string;
let output: PassThrough;
let reader: MessageReader;
beforeEach(() => {
  input = new PassThrough();
  output = Object.assign(new PassThrough(), { columns: 80 });
  screen = "";
  output.on("data", (data) => (screen += data));
  reader = new MessageReader(input, output, true);
});
afterEach(() => input.end());

test("a paste of many lines is one message that cannot confirm", async () => {
  const next = reader.next();
  input.write("# Persona\r\r- rule one\ryes\r");
  assert.deepEqual(await next, { text: "# Persona\n\n- rule one\nyes", canConfirm: false });
});

test("the last line of a paste waits for Enter instead of becoming its own message", async () => {
  const next = reader.next();
  input.write("first\ryes");
  await sleep(300);
  input.write("\r");
  assert.deepEqual(await next, { text: "first\nyes", canConfirm: false });
});

test("one line typed after the prompt can confirm", async () => {
  const next = reader.next();
  input.write("yes\r");
  assert.deepEqual(await next, { text: "yes", canConfirm: true });
});

test("input from before the prompt cannot confirm, finished or not", async () => {
  for (const [before, after] of [["yes\r", ""], ["ye", "s\r"]] as const) {
    input.write(before);
    await sleep(20);
    const next = reader.next();
    input.write(after);
    assert.deepEqual(await next, { text: "yes", canConfirm: false });
  }
});

test("empty lines are not sent", async () => {
  const next = reader.next();
  input.write("\r");
  await sleep(300);
  input.write("hello\r");
  assert.equal((await next)?.text, "hello");
});

test("the prompt never erases the row above it, which cut off replies", async () => {
  for (const line of ["one", "two", "three"]) {
    // Entered before the prompt, so no Enter moves the cursor off the prompt's row before the reply.
    input.write(`${line}\r`);
    await sleep(20);
    await reader.next();
    output.write("Agent: the last row of a reply\n");
  }
  void reader.next();
  await sleep(20);
  assert.doesNotMatch(screen, /\x1b\[\d*A/);
});

test("Ctrl+C ends the chat without sending what was entered", async () => {
  const next = reader.next();
  input.write("half a paste\r\x03");
  assert.equal(await next, null);
  assert.equal(await reader.next(), null);
});

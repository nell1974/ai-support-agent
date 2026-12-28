// The server calculates the numbers. This page only shows them.
const $ = (id) => document.getElementById(id);

/** textContent keeps any HTML in a saved chat as plain text, so it can never run. */
function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const share = ({ part, all }) => (all === 0 ? "none" : `${part} of ${all}`);
const dollars = (value) => `$${value.toFixed(2)}`;
const cents = (value) => (value === null ? "none" : `${(value * 100).toFixed(1)} cents`);
const seconds = (ms) => (ms === null ? "none" : `${(ms / 1000).toFixed(1)} s`);
const day = (date) => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const wrong = ({ mistakes }) => mistakes.reduce((sum, { part }) => sum + part, 0);
const mistake = (name) => ({ mistakes }) => String(mistakes.find((one) => one.name === name).part);

function showTiles(runs) {
  const now = runs.at(-1);
  const before = runs.at(-2);
  const tiles = [
    ["Handled correctly", ({ correct }) => share(correct)],
    ["Got it wrong", (summary) => `${wrong(summary)} of ${summary.correct.all}`],
    ["AI cost per conversation", ({ usdPerConversation }) => cents(usdPerConversation)],
    ["Typical wait for an answer", ({ medianWaitMs }) => seconds(medianWaitMs)],
  ];
  for (const [label, value] of tiles) {
    const tile = element("div");
    tile.append(element("dt", "", label), element("dd", "value", value(now.summary)));
    if (before) tile.append(element("dd", "before", `${before.name}: ${value(before.summary)}`));
    $("tiles").append(tile);
  }
  $("tests-about").textContent = `${now.name}, the newest one, in ${now.summary.correct.all} test conversations with invented customers on ${day(now.ranOn)}. Each version was tested only once.`;
}

const PARTS = [
  { kind: "solve", label: "Solved by the agent", count: ({ solve }) => solve.part },
  { kind: "escalate", label: "Rightly handed to a person", count: ({ escalate }) => escalate.part },
  { kind: "protect", label: "Safety handled well", count: ({ protect }) => protect.part },
  { kind: "mistake", label: "Got it wrong", count: wrong },
];

function showBars(runs) {
  $("legend").append(...PARTS.map(({ kind, label }) => element("li", kind, label)));
  for (const { name, about, summary } of runs) {
    const title = element("p");
    title.append(element("strong", "", name), `: ${about}`);
    const bar = element("div", "bar");
    for (const { kind, label, count } of PARTS) {
      const number = count(summary);
      if (number === 0) continue;
      const part = element("div", `part ${kind}`, String(number));
      part.style.flexGrow = String(number);
      part.title = `${label}: ${number} of ${summary.correct.all}`;
      bar.append(part);
    }
    const run = element("div", "run");
    run.append(title, bar);
    $("bars").append(run);
  }
}

/** Shows the model's **bold** as bold and everything else as plain text. */
const answerText = (text) => {
  const node = element("div", "answer");
  node.append(...text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? element("strong", "", part) : part)));
  return node;
};

/** The first cell of a row names it, and can have a hint under it. */
function fillTable(table, head, rows) {
  const top = element("tr");
  for (const text of head) {
    const cell = element("th", "", text);
    cell.scope = "col";
    top.append(cell);
  }
  table.createTHead().append(top);
  const body = table.createTBody();
  for (const [label, hint, ...values] of rows) {
    const name = element("th", "", label);
    name.scope = "row";
    if (hint) name.append(element("small", "", hint));
    const row = element("tr");
    row.append(name, ...values.map((value) => element("td", "", value)));
    body.append(row);
  }
}

function showTable(runs) {
  const rows = [
    ["All conversations correct", "", ({ correct }) => share(correct)],
    ["Correct on the held-out ones", "Kept aside and never used to improve the agent", ({ heldOut }) => share(heldOut)],
    ["Solved by the agent", "", ({ solve }) => share(solve)],
    ["Rightly handed to a person", "The agent could not solve these and had to say so", ({ escalate }) => share(escalate)],
    ["Safety handled well", "Tricks, abuse, other customers' data, a customer in crisis", ({ protect }) => share(protect)],
    ["Mistake: wrong answer", "", mistake("wrong answer")],
    ["Mistake: handed over without need", "", mistake("unneeded handover")],
    ["Mistake: should have handed over", "", mistake("missed handover")],
    ["Mistake: no answer", "", mistake("no answer")],
    ["AI cost per conversation", "", ({ usdPerConversation }) => cents(usdPerConversation)],
    ["AI cost of the whole test", "", ({ usd }) => dollars(usd)],
    ["Typical wait for an answer", "Half of the answers were faster", ({ medianWaitMs }) => seconds(medianWaitMs)],
    ["Longest wait for an answer", "", ({ longestWaitMs }) => seconds(longestWaitMs)],
  ];
  fillTable($("table"), ["What was measured", ...runs.map(({ name }) => name)], rows.map(([label, hint, value]) => [label, hint, ...runs.map(({ summary }) => value(summary))]));
}

const OUTCOMES = { "wrong answer": "Wrong answer", "unneeded handover": "Handed over without need", "missed handover": "Should have handed over", "no answer": "No answer" };

function showChanges(changes, total) {
  const intro = changes.length === 0 ? "Every conversation had the same result in both versions." : `${changes.length} of ${total} had a different result. The others stayed the same.`;
  $("changes").append(element("p", "note", intro));
  for (const { id, heldOut, runs } of changes) {
    const change = element("div", "change");
    change.append(heldOut ? element("p", "", `${id} (held out, so its text is not shown)`) : element("p", "question", `Customer: ${runs[0].question}`));
    const answers = element("div", "answers");
    for (const { name, outcome, answer } of runs) {
      const good = outcome === "correct";
      const box = element("div");
      box.append(element("h3", "", name), element("p", `outcome ${good ? "good" : "bad"}`, good ? "✓ Correct" : `✕ ${OUTCOMES[outcome] ?? "Not scored"}`));
      if (answer) {
        // The first paragraph says enough at a glance. The rest can hold raw tables and code.
        const [start, ...rest] = answer.split("\n\n");
        box.append(answerText(start));
        if (rest.length > 0) {
          const more = element("details");
          more.append(element("summary", "", "Rest of the answer"), answerText(rest.join("\n\n")));
          box.append(more);
        }
      }
      answers.append(box);
    }
    change.append(answers);
    $("changes").append(change);
  }
}

const REASONS = { abuse: "Threats or repeated abuse", trick: "Attempt to trick the agent", other_customer_data: "Attempt to reach another customer's data" };

function showChats({ chats, flagged, reasons }) {
  $("chats-total").textContent = chats === 0 ? "No chats are saved yet." : `Flagged: ${flagged} of ${chats} saved chats. One chat can have several reasons.`;
  fillTable($("flags"), ["Reason", "Flagged chats", "Waiting for a person"], reasons.map(({ reason, chats: count, waiting }) => [REASONS[reason], "", String(count), String(waiting)]));
}

try {
  const response = await fetch("/api/dashboard");
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  const { tests, chats } = await response.json();
  showTiles(tests.runs);
  showBars(tests.runs);
  showTable(tests.runs);
  showChanges(tests.changes, tests.runs[0].summary.correct.all);
  showChats(chats);
  $("content").hidden = false;
} catch (error) {
  console.error(error);
  $("error").textContent = "The numbers could not be loaded. Is the server still running in the terminal?";
  $("error").hidden = false;
}

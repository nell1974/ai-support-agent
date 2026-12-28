// What the dashboard and the test chats have in common.
export const $ = (id) => document.getElementById(id);

/** textContent keeps any HTML in a saved chat as plain text, so it can never run. */
export function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export const cents = (value) => (value === null ? "none" : `${(value * 100).toFixed(1)} cents`);
export const seconds = (ms) => (ms === null ? "none" : `${(ms / 1000).toFixed(1)} s`);
export const day = (date) => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Shows the model's **bold** as bold and everything else as plain text. */
export const answerText = (text) => {
  const node = element("div", "answer");
  node.append(...text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? element("strong", "", part) : part)));
  return node;
};

/** The first cell of a row names it, and can have a hint under it. */
export function fillTable(table, head, rows) {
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
    row.append(name, ...values.map((value) => value instanceof Node ? cellWith(value) : element("td", "", value)));
    body.append(row);
  }
}

function cellWith(node) {
  const cell = element("td");
  cell.append(node);
  return cell;
}

const OUTCOMES = { "wrong answer": "Wrong answer", "unneeded handover": "Handed over without need", "missed handover": "Should have handed over", "no answer": "No answer" };

/** The result of one chat, as a line of its own or, with a tag, as a link. */
export function outcomeText(outcome, tag = "p") {
  const good = outcome === "correct";
  return element(tag, `outcome ${good ? "good" : "bad"}`, good ? "✓ Correct" : `✕ ${OUTCOMES[outcome] ?? "Not scored"}`);
}

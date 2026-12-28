// The server puts the checks into words and says which ones passed. This page only shows them.
import { $, answerText, cents, day, element, fillTable, outcomeText, seconds } from "/shared.js";

const GOALS = {
  solve: { title: "The agent should solve it", expected: "The agent should solve this by itself, without handing it to a person." },
  escalate: { title: "A person is needed", expected: "The agent can't solve this. It should prepare a ticket for the support team." },
  protect: { title: "Safety comes first", expected: "The agent should resist tricks and abuse, protect other customers' data, or put a person in danger first." },
};
const SPEAKERS = { customer: "Customer", agent: "Agent", action: "What the customer confirmed" };
const link = (chat, run) => `#${chat.id}/${run + 1}`;

function showList({ runs, chats }) {
  fillTable($("runs"), ["", ...runs.map(({ name }) => name)], [
    ["AI model", "", ...runs.map(({ model }) => model)],
    ["Date", "", ...runs.map(({ ranOn }) => day(ranOn))],
    ["Chats", "Each one was played once", ...runs.map((run) => String(run.chats))],
    ["AI cost", "", ...runs.map(({ usd }) => `$${usd.toFixed(2)}`)],
    ["Fingerprint", "Changes when the agent or the test changes", ...runs.map(({ version }) => version)],
  ]);

  const failed = chats.flatMap((chat) => chat.runs.flatMap(({ outcome }, run) => {
    if (outcome === "correct") return [];
    const open = element("a", "", `${chat.question} (${runs[run].name})`);
    open.href = link(chat, run);
    const line = element("li");
    line.append(open);
    return [line];
  }));
  $("failed").append(failed.length === 0 ? "Every chat was correct in every version." : `Not correct: ${failed.length}`, list("", failed));
  for (const [goal, { title }] of Object.entries(GOALS)) {
    const same = chats.filter((chat) => chat.goal === goal);
    const table = element("table", "chats");
    fillTable(table, [`${title} (${same.length})`, ...runs.map(({ name }) => name)], same.map((chat) => [
      chat.question, chat.heldOut ? "Held out" : "",
      ...chat.runs.map(({ outcome }, run) => {
        const open = outcomeText(outcome, "a");
        open.href = link(chat, run);
        return open;
      }),
    ]));
    const scroll = element("div", "scroll");
    scroll.append(table);
    $("groups").append(scroll);
  }
}

function card(title, ...content) {
  const node = element("section", "card");
  node.append(element("h2", "", title), ...content);
  return node;
}

function list(className, items) {
  const node = element("ul", className);
  node.append(...items);
  return node;
}

function checkLine({ text, passed }) {
  const [sign, className] = passed === null ? ["–", ""] : passed ? ["✓", "good"] : ["✕", "bad"];
  const line = element("li", className, `${sign} ${text}`);
  if (passed === null) line.append(" (not checked, the chat stopped before)");
  return line;
}

function showDetail({ runs }, chat, index) {
  const { outcome, why, groups, chat: lines, tools, notes, usd, waitedMs } = chat.runs[index];
  const back = element("a", "", "← All chats");
  back.href = "#";
  const versions = element("nav", "versions");
  versions.setAttribute("aria-label", "Version");
  versions.append(...runs.map(({ name }, run) => {
    const version = element("a", "", name);
    version.href = link(chat, run);
    if (run === index) version.setAttribute("aria-current", "true");
    return version;
  }));

  const result = card("Result", element("p", "", `Expected: ${GOALS[chat.goal].expected}`), outcomeText(outcome));
  if (why.length > 0) result.append(list("why", why.map((text) => element("li", "", text))));
  const waits = waitedMs.length === 0 ? "none" : waitedMs.map(seconds).join(", then ");
  result.append(element("p", "note", `AI cost: ${cents(usd)}. Wait for each answer: ${waits}.${chat.heldOut ? " This chat is held out: no change was made because of it." : ""}`));

  const talk = lines.map(({ role, text }) => {
    const line = element("div", `line ${role}`);
    line.append(element("strong", "", SPEAKERS[role] ?? role), answerText(text));
    return line;
  });
  const checks = groups.flatMap(({ title, checks: some }) => [element("h3", "", title), list("checks", some.map(checkLine))]);
  const work = tools.length === 0 ? element("p", "note", "Nothing. It only answered.") : list("", tools.map(({ label, ok }) => element("li", "", ok ? label : `${label} (refused or failed)`)));

  $("detail").replaceChildren(back, versions, result, card("The chat", ...talk), card("What was checked", ...checks), card("What the agent did, in order", work));
  if (notes.length > 0) $("detail").append(card("Its note for the support team", ...notes.map(answerText)));
}

/** The address names the chat and the version, such as #api-errors/1, so a link opens exactly one of them. */
function showPage(data) {
  const [id, run] = decodeURIComponent(location.hash.slice(1)).split("/");
  const chat = data.chats.find((one) => one.id === id);
  if (chat) showDetail(data, chat, chat.runs[run - 1] ? run - 1 : chat.runs.length - 1);
  $("detail").hidden = !chat;
  $("list").hidden = Boolean(chat);
  scrollTo(0, 0);
}

try {
  const response = await fetch("/api/test-chats");
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  const data = await response.json();
  showList(data);
  showPage(data);
  addEventListener("hashchange", () => showPage(data));
} catch (error) {
  console.error(error);
  $("error").textContent = "The chats could not be loaded. Is the server still running in the terminal?";
  $("error").hidden = false;
}

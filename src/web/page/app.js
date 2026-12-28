// The page only shows what the server sends. All rules and limits are checked on the server.
const $ = (id) => document.getElementById(id);
const messages = $("messages");
let chatId = null;
/** The Confirm / Cancel box that is waiting, if any. */
let waiting = null;

const LABELS = {
  en: { confirm: "Confirm", cancel: "Cancel", confirmed: "Confirmed", cancelled: "Cancelled. Nothing was changed.", replaced: "Cancelled, because you wrote a message instead." },
  pl: { confirm: "Potwierdź", cancel: "Anuluj", confirmed: "Potwierdzono", cancelled: "Anulowano. Nic nie zostało zmienione.", replaced: "Anulowano, bo zamiast tego wysłano wiadomość." },
  uk: { confirm: "Підтвердити", cancel: "Скасувати", confirmed: "Підтверджено", cancelled: "Скасовано. Нічого не змінено.", replaced: "Скасовано, бо замість цього надіслано повідомлення." },
};

/** textContent keeps any HTML in a message as plain text, so it can never run. */
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function show(className, text) {
  const node = element("div", className, text);
  messages.append(node);
  node.scrollIntoView({ block: "end" });
  return node;
}

/** Shows the model's **bold** as bold. It builds text nodes only, so everything else stays plain text. */
function showAgent(text) {
  const parts = text.split(/\*\*(.+?)\*\*/);
  show("message agent", "").append(...parts.map((part, i) => (i % 2 ? element("strong", "", part) : part)));
  messages.lastChild.scrollIntoView({ block: "end" });
}

async function api(path, body) {
  const options = body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    return { ok: false, data: { error: "The server does not answer. Is it still running in the terminal?" } };
  }
  return { ok: response.ok, data: await response.json() };
}

function setBusy(busy) {
  for (const control of document.querySelectorAll("button, select, textarea")) control.disabled = busy;
  if (!busy) $("text").focus();
}

/** Replaces the buttons with one of the LABELS above. */
function closeAction(result) {
  waiting?.box.querySelector(".buttons").replaceWith(element("strong", "", waiting.labels[result]));
  waiting = null;
}

function showAction({ id, summary, language }) {
  const labels = LABELS[language];
  const box = show("action", "");
  const buttons = element("div", "buttons", "");
  const confirm = element("button", "confirm", labels.confirm);
  const cancel = element("button", "", labels.cancel);
  buttons.append(confirm, cancel);
  box.append(element("p", "", summary), buttons);
  box.scrollIntoView({ block: "end" });
  waiting = { box, labels };

  confirm.onclick = () => {
    closeAction("confirmed");
    ask("confirm", { actionId: id });
  };
  cancel.onclick = async () => {
    setBusy(true);
    const { ok, data } = await api(`/api/chats/${chatId}/cancel`, { actionId: id });
    if (ok) closeAction("cancelled");
    else show("message error", data.error);
    setBusy(false);
  };
}

function showChecks(checks = []) {
  for (const { label, ok } of checks) {
    $("checks").append(element("li", ok ? "" : "refused", ok ? label : `${label} (refused or failed)`));
  }
  $("no-checks").hidden = $("checks").children.length > 0;
}

/** Sends one step to the agent and shows the result. */
async function ask(step, body) {
  setBusy(true);
  const thinking = show("message info", "The agent is checking…");
  const { ok, data } = await api(`/api/chats/${chatId}/${step}`, body);
  thinking.remove();
  showChecks(data.checks);
  if (ok) showAgent(data.text);
  else show("message error", data.error);
  setBusy(false);
  if (data.pending) showAction(data.pending);
}

async function startChat() {
  setBusy(true);
  chatId = null;
  waiting = null;
  messages.replaceChildren();
  $("checks").replaceChildren();
  showChecks();
  const { ok, data } = await api("/api/chats", { email: $("customer").value });
  setBusy(false);
  if (!ok) return show("message error", data.error);
  chatId = data.id;
  show("message info", `You are chatting as ${data.name} from ${data.company}.`);
}

$("form").onsubmit = (event) => {
  event.preventDefault();
  const text = $("text").value.trim();
  if (!text || !chatId || $("send").disabled) return;
  $("text").value = "";
  closeAction("replaced");
  show("message customer", text);
  ask("messages", { text });
};
$("text").onkeydown = (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  $("form").requestSubmit();
};
$("customer").onchange = startChat;
$("new-chat").onclick = startChat;

const { ok, data } = await api("/api/customers");
if (ok) {
  $("customer").append(...data.map(({ email, name, company }) => new Option(`${name}, ${company}`, email)));
  await startChat();
} else {
  show("message error", data.error);
}

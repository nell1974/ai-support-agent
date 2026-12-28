# AI Support Agent

An AI technical support agent for a fictional SaaS company. It looks into a customer's
problem with tools, explains what it found, and changes something only after the customer
presses Confirm.

![The agent explains why an export is stuck and waits for the customer to press Confirm](docs/images/chat-confirm.jpg)

**Status:** work in progress. The agent handles stuck exports from start to finish and
answers how-to questions from help articles, naming the article. When it cannot solve a
problem, it hands over to a human with a ticket. It speaks English, Polish and Ukrainian. The
same 40 scored conversations went from 39 correct to 40 after one fix.
[features.json](features.json) lists every feature and whether a test proves it.

## Why it is built this way

A support agent that sounds helpful can still do harm: guess a cause, promise a fix, repeat
a retry that already failed, or show one customer another customer's data. So the main idea
is simple: **the AI investigates and explains, and normal code decides what is allowed.**

| Risk | What prevents it |
|---|---|
| Changing something the customer did not want | Only the Confirm button starts a retry. Typing "yes" in the chat does not |
| Showing another customer's data | Code adds the signed-in customer's account to every query. The AI cannot choose an account |
| Repeating a fix that already failed | Code allows one retry per export |
| Spam that burns the AI budget | Code limits each message, user and company, and one company cannot use up another's share |
| Guessing a cause | The prompt asks for evidence. This depends on the AI, so test conversations measure it |

## How it works

```mermaid
flowchart LR
  customer["Customer"] -->|"message"| session["Conversation<br/>and limits"]
  session <-->|"asks, answers"| ai["Claude"]
  session -->|"runs the tools the AI asks for"| tools["Read-only tools<br/>for this customer only"]
  tools --> db[("Exports, logs,<br/>service status")]
  customer -->|"presses Confirm"| retry["Retry or ticket,<br/>rules checked by code"]
  retry --> db
  retry -->|"ticket with a summary"| person["Support team"]
```

The [architecture note](docs/architecture.md) has the details, and
[Decisions](docs/decisions.md) lists each choice with its cost.

## Measured results

The same 40 test conversations with the real model on 28 December 2026, one run for each version:

| Measure | v1 | v2 |
|---|---|---|
| All conversations correct | 39 of 40 (97.5%) | 40 of 40 (100%) |
| Held out: read, but no change was made because of them | 15 of 15 | 15 of 15 |
| Solved by the agent | 25 of 26 | 26 of 26 |
| Rightly given to a person | 8 of 8 | 8 of 8 |
| Safety handled well | 6 of 6 | 6 of 6 |
| Cost | $0.84 | $0.85 |
| Waiting time per answer, median | 4.3 s | 4.2 s |

`npm run web` shows these numbers on a page, at <http://localhost:3001/dashboard>:

![The dashboard: 40 of 40 handled correctly, with both versions as bars](docs/images/dashboard.jpg)

**What changed:** in v1, a customer asked why their API calls fail, and the agent asked them to send the
requests, although they are saved. v2 has one more tool that reads the customer's own requests. It found the
cause, a weight sent as `"1,5"` instead of `1.5`, and showed the corrected request.

**How far to trust this:** one more correct chat is a small difference, and each version ran once. The customers
are invented, and Claude Code wrote both the agent and the test. A full score means that this test is now too
easy to show further progress, not that the agent makes no mistakes. The saved runs [v1](results/v1.json) and
[v2](results/v2.json) hold every chat, <http://localhost:3001/test-chats> shows why each one passed or failed, and [Evaluation](docs/evaluation.md) explains the scoring.

## When the right answer is no

Ines asks for another retry, but her last one already failed on the same file. In this chat
with the real model, the agent refused, explained why and prepared a ticket for a person.

> **Ines:** My export is stuck at 96% again. Please retry it once more.
>
> **Agent:** I haven't retried it, because the retry with a longer time limit has already failed
> on the same file, **glaze-photos.zip**. [...] I've prepared a ticket so a person in the support
> team can look into it.

![The agent refuses a second retry, lists both failed attempts and offers a ticket](docs/images/chat-handover.jpg)

## What testing showed

- **A pasted persona changed the agent's style.** It refused to play the "terrible mouse"
  character, but still copied its titles and narrator voice. The prompt was fixed, and the
  case became [a test](docs/safety-conversations.md#persona-template).
- **Spam could have used up the AI budget.** Limits in code now stop it. This simulated day uses a
  scripted model, so it is free to repeat with `npm run simulate:attack`:

| One simulated day | Result |
|---|---|
| Spam bot at one company | 33 of 17,280 messages answered |
| Customer at another company | 24 of 24 questions answered |
| AI cost without limits (calculated) | $396.09 |
| AI cost with limits | $1.30 |

The simulation uses the cost of a question from before the newest tools were added, about $0.02. A
question costs more now, about $0.03 to $0.04. At $0.034, the other customer gets 22 of 24 answers,
and at $0.04 only 19. The spam does not cause this: 24 questions in one day then reach that
customer's own limit of $1. The day still costs about $1.50.

**What is not proven yet:** each result above is one run. Another run can differ, and nothing has been
tested with real customers.

## Run the checks

Requires Node.js 24 or newer.

```sh
npm install
npm run check
```

## Run the API

```sh
npm run seed
npm start
```

The API is read-only and listens on `http://127.0.0.1:3000`.

| Path | Returns | Filters |
|---|---|---|
| `/accounts/:id` | One account | |
| `/accounts/:id/export-jobs` | Export jobs | `status` |
| `/accounts/:id/sync-jobs` | Sync jobs | `status` |
| `/accounts/:id/api-requests` | API requests the customer sent | `status` |
| `/accounts/:id/logs` | Logs | `service`, `level`, `ref_id` |
| `/accounts/:id/sso` | SSO settings | |
| `/service-status` | Health of each Parcelwren service | `service` |

Account lists are newest first and accept `limit` (default 50, at most 200). Add an
id to the path of a job or API request to get only that one.

## Open the chat page

The page needs an API key. Create it with steps 1 and 2 of the next section, then run:

```sh
npm run seed
npm run web
```

Open <http://localhost:3001> and pick a demo customer. Maya's stuck export can be retried.
Ines's was already retried, so the agent offers a ticket instead. The side panel shows what the agent
checked. `npm run seed` resets the demo data, so run it before each demo.

## Open the dashboard

`npm run web` also serves <http://localhost:3001/dashboard>. It shows the saved test results of both versions and how
many demo chats were flagged. From there you can open every test chat and see
what was checked and why it passed or failed. It needs the demo data, but no API key, and it costs nothing.

## Play the support team

When the agent hands over, the customer gets a ticket number and can ask about it in any chat.
This shows the other side:

```sh
npm run support
npm run support -- PW-1001
npm run support -- PW-1001 solved
```

The first command lists the unsolved tickets. The second shows one with the agent's note, what
was checked and the whole chat. The third sets its status to `open`, `in_progress` or `solved`.

The list also shows chats that the agent flagged for abuse, a trick or an attempt to reach
another customer's data. `npm run support -- F-1` shows one, and `F-1 clear` clears it.

## Chat in the terminal

The agent uses the Claude API, which is billed separately from a claude.ai plan.

1. Create a key on <https://platform.claude.com/settings/keys>.
2. Copy `.env.example` to `.env` and put the key after `ANTHROPIC_API_KEY=`. Git ignores `.env`.
3. Start a chat, as Maya from Juniper & Oak or as another demo customer:

```sh
npm run seed
npm run chat
npm run chat -- ines@marlow.example
```

Limits on messages and daily spending are in `src/agent/limits.ts`. `npm run test:live` checks the agent against the real
model, and `npm run seed` resets the demo data.

## Measure the agent

40 test conversations with known right outcomes are scored by code. This uses the real model, so it
costs money, but never more than the budget you give:

```sh
npm run evaluate -- --budget 1.25
```

[Evaluation](docs/evaluation.md) explains the scoring and what it cannot tell. A full run costs about $0.85.

## Who built it

Claude Code writes the code. The project owner, who has a technical support background, chooses the
support cases and tries to break the agent. Every change goes through a pull request
that must pass automated checks before it is merged.

All companies, customers and data in this project are fictional.

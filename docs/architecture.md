# Architecture

Back to [Project notes](home.md).

## What exists today

```mermaid
flowchart LR
  caller["Caller, for example curl"] -->|"GET over HTTP"| server["HTTP server<br/>src/api/server.ts"]
  server --> router["Router<br/>src/api/router.ts"]
  router -->|"read-only queries"| db[("SQLite<br/>data/parcelwren.db")]
  start["npm start<br/>scripts/serve.ts"] --> server
  seedcmd["npm run seed<br/>scripts/seed.ts"] --> seed["Demo data<br/>src/db/seed.ts"]
  seed --> db
  schema["Tables<br/>src/db/schema.sql"] --> db
```

The agent runs in the terminal and on a local chat page:

```mermaid
flowchart LR
  customer["Customer<br/>npm run chat or npm run web"] -->|"message"| session["Conversation<br/>src/agent/session.ts"]
  customer -->|"confirms one action"| session
  session <-->|"messages and tool calls"| claude["Claude API"]
  session <-->|"reserve, then settle"| spending["Spending limits<br/>src/agent/spending.ts"]
  spending --> db
  session --> tools["Tools for this customer<br/>src/agent/tools.ts"]
  tools -->|"read"| router["Router<br/>src/api/router.ts"]
  session -->|"only after a confirmation"| actions["Export retry<br/>src/agent/actions.ts"]
  session -->|"after a confirmation, or at once in a crisis"| tickets["Tickets<br/>src/agent/tickets.ts"]
  tickets --> db
  person["Support team<br/>npm run support"] --> desk["Ticket queue<br/>src/support/desk.ts"]
  desk --> db
  router --> db[("SQLite")]
  actions --> db
```

| Part | Job |
|---|---|
| `src/api/server.ts` | Accepts GET only, turns results into JSON, hides internal errors |
| `src/api/router.ts` | Matches the path, checks parameters, runs the query |
| `src/db/database.ts` | Opens a database and creates missing tables |
| `src/db/schema.sql` | Defines the tables, see [Database](database.md) |
| `src/db/seed.ts` | Replaces all data with the [support scenarios](company.md) |
| `src/agent/customer.ts` | Finds the signed-in customer and their account |
| `src/agent/session.ts` | Runs one conversation: calls the model, runs its tools, holds the action that waits |
| `src/agent/limits.ts` | Lists every limit in one place |
| `src/agent/spending.ts` | Counts what each user and company spent today and refuses a message over a limit |
| `src/agent/prompt.ts` | Tells the model how to investigate and what it may not do |
| `src/agent/model.ts` | Connects to the Claude API |
| `src/agent/tools.ts` | Describes the agent's tools and runs them for that customer |
| `src/agent/tickets.ts` | Prepares and opens tickets, and shows customers their own |
| `src/agent/language.ts` | The English, Polish and Ukrainian sentences that code writes around an action |
| `src/agent/flags.ts` | Marks a chat for a person to review, and notices another customer's job in a tool call |
| `src/agent/transcript.ts` | Saves the chat |
| `src/support/desk.ts` | The support team's side: tickets and flagged chats, each with the whole chat |
| `src/help/articles.ts` | Loads the help articles in `articles/` and adds a missing source to an answer |
| `src/agent/actions.ts` | Holds the retry rules and carries out a confirmed retry |
| `src/web/server.ts` | Serves the chat page, the dashboard, the test chats and their JSON API, and keeps the open chats in memory |
| `src/agent/checks.ts` | Turns each tool call into a plain line for the side panel and the ticket |
| `src/web/page/` | The chat page, the dashboard and the test chats: plain HTML, CSS and JavaScript, no build step |
| `scripts/message-reader.ts` | Reads the terminal: a paste is one message, and only a line typed under an action can confirm it |
| `scripts/` | Command line entry points for seeding, starting and chatting |
| `src/evaluation/` | The 40 scored conversations, the scoring, the report, the dashboard's numbers and the checks in plain words, see [Evaluation](evaluation.md) |
| `src/features.ts` | Checks that `features.json` claims nothing without a test |
| `results/` | Saved runs of the scored conversations, v1 and v2 |
| `test/` | API tests over real HTTP, scenario data tests, feature list tests |

## One account request, step by step

1. The server rejects anything except GET with 405.
2. The router splits the path and looks up the account. An unknown account gives 404.
3. It checks every query parameter. An unknown or invalid one gives 400.
4. It runs a query that always includes the account ID from the path.
5. The server sends the result as JSON. An unexpected error gives a plain 500, and
   the details go to the server output only.

## One chat message, step by step

1. A waiting action is cancelled, because a chat message is never a confirmation.
2. Code checks the limits and sets aside the most this message may cost. Over a limit, the
   customer gets a clear message and the model is not called.
3. The model gets the conversation and the tool list. It answers or asks for tools.
4. Code runs the tools for the signed-in customer and returns the results. Steps 3 and 4
   repeat, up to 8 model calls and only while the message has money left.
5. If the model proposed a retry or a ticket, the customer sees a summary written by code, not by the
   model. Nothing has changed yet.
6. If the customer confirms, code checks the rules again, carries it out and tells the
   model what happened. This works even when the AI allowance is used up.
7. The real cost replaces the amount that was set aside.

If a model call fails, the unfinished turn is forgotten and the customer can send it again.
A confirmed action stays done: code shows the customer its result, and the model hears about it with
the next message.

## The chat page

| Request | Does |
|---|---|
| `GET /api/customers` | Lists the demo customers for the menu |
| `POST /api/chats` | Starts a chat for one customer and returns its random ID |
| `POST /api/chats/:id/messages` | Sends a message. Returns the answer, the waiting action and what was checked |
| `POST /api/chats/:id/confirm` | Carries out the waiting action. Only the Confirm button calls it |
| `POST /api/chats/:id/cancel` | Cancels the waiting action without calling the model |

A chat belongs to one customer from start to end, so switching customers starts a new chat.
Restarting the server forgets all chats, and only the newest 100 are kept.

## The dashboard

`npm run web` also serves `/dashboard`. It gets everything from `GET /api/dashboard`, which never calls the model.

- **Test results** come from the files in `results/` that `src/evaluation/dashboard.ts` names. They are read when the
  server starts. `summarize` in `src/evaluation/report.ts` calculates them for the page and for `npm run evaluate`,
  so the two cannot disagree. To show another run, save it in `results/` and add it there.
- Runs that did not ask the same questions are refused, because comparing them would mislead.
- A conversation whose result changed is shown with both answers.
- **Test chats** are on `/test-chats`, from `GET /api/test-chats`. Each saved chat has its result, its checks in plain
  words, the tools the agent used, the cost and the waiting times. `#api-errors/1` in the address opens one chat in one run.
- `src/evaluation/explain.ts` turns the checks into words. A new pattern in `conversations.ts` needs its words there, or
  a test fails. The words come from today's checks, so a run that asked something else is refused.
- **Chats on this computer** are counted in the database, apart from the test results. Only numbers leave it, no
  names and no text. `npm run seed` sets them back to zero.

## Handing over to a person

1. The model prepares a ticket with a subject for the customer and a note for the support team.
2. The customer confirms it. Code opens the ticket and makes sure the answer shows its number.
3. The support team sees the note, the whole chat and a list of what was checked. Code writes
   that list, so it shows what really ran.
4. The customer can ask about the ticket in any later chat. They see its number, status and
   subject, never the note.

- `npm run support` plays the support team. No real person is notified in this demo.
- A customer can have 3 unsolved tickets, so nobody can flood the team.
- **Crisis:** if a customer may be in danger, the chat becomes an urgent ticket at once, without
  a confirmation. This is the only change that happens without one, and there is at most one
  per chat.
- A chat is saved from its first message that passes the limits. `npm run seed` deletes chats
  and tickets.

## Flagging a chat

[Safety conversations](safety-conversations.md) lists what is flagged and what is not. A flag
only asks a person to look. It never blocks the customer, and the agent does not mention it.

- The model flags abuse, tricks and attempts to reach another customer's data.
- Code also flags a tool call with the job ID of another customer. It does not need the model
  for that, and the tool answers as if the job did not exist.
- A chat has at most one flag per reason. Attempts to reach other data come first in the list.
- Code refuses to flag a chat as abuse after an urgent handover.
- `npm run support` lists the flags, and names a company with 3 or more flagged chats. The dashboard counts them by reason.

## Languages

- The model answers in the language of the latest message: English, Polish or Ukrainian.
- Code writes what the customer confirms, so it has its own translations. The model only says
  which language to use. The buttons on the page follow it.
- The note for the support team is always in English.
- Limit messages, the rest of the page, the terminal chat and the help articles exist only in
  English. The agent explains an article in the customer's language and keeps its English title.

## Answers from help articles

The tool `read_help_article` lists every article by title, and the model opens the one that
fits. If the answer does not name an article that was opened for it, code adds the title. So a
source can be shown that the model opened but did not need, but none can be missing. To add an
article, put a Markdown file in `articles/` whose first line is `# Title`.

## Spending limits

All values are in `src/agent/limits.ts`. They are starting points: one real question with
its tool calls cost about $0.02 on 28 December 2026, and $0.03 to $0.04 since milestone 3,
because the prompt and the tool list are longer.

| Scope | Limit |
|---|---|
| One message | 5,000 characters, 8 model calls, 4,000 tokens per model reply, $0.25 |
| One chat | 30 messages |
| One user | 10 messages a minute, 100 a day, $1 a day |
| One company | $2 a day |
| All customers together | $8 a day, the emergency brake |
| All anonymous visitors together | $1 a day, separate from customers. Nothing uses it yet |

- A day starts at 00:00 UTC.
- $0.25 is set aside before each message, so a user is paused once less than that is left.
- If the program crashes during an answer, the full $0.25 stays counted.
- Four companies that use everything on the same day reach the emergency brake, and then
  everyone is paused. Raise it as the number of customers grows.
- The tools and the rules in the prompt are the same for every customer, so a chat that starts within
  5 minutes of another reads them from the cache. In one real run that saved about $0.015 per chat.
- The prices are fixed in `src/agent/spending.ts`. Update them when the model changes.
- The monthly limit in the Claude Console is still the last line of defence.

`npm run simulate:attack` plays one day of spam with a scripted model, so it is free. With
the limits above, a bot that writes every 5 seconds gets 33 of 17,280 messages answered, and
a customer of another company gets all 24 answers. The day costs $1.30 instead of a
calculated $396.09. It uses the cost of a question from before milestone 3.
At today's $0.03 to $0.04, the other customer gets between 24 and 19 answers, because 24 questions in one
day reach their own limit of $1. The code is in `src/simulation.ts`.

## Safety boundaries

- **Account separation:** every customer query filters on the account ID. The caller
  still chooses the account, because there is no sign-in yet.
- **Local only:** for that reason, `npm start` listens on `127.0.0.1`.
- **SQL:** table and column names come from a fixed list in the router. Values are
  always passed as parameters.
- **Read-only API:** the API has no way to change data. Only `src/agent/actions.ts` can,
  which adds a retry of an export, and `src/agent/tickets.ts`, which opens tickets.
- **Agent tools:** no tool accepts an account. The code adds the account of the
  signed-in customer to every query.
- **Confirmation:** the model has no tool that confirms. Only the app can, with the ID of
  the waiting action. In the terminal that is an exact "yes" typed right under the action.
  A "yes" inside a paste, or entered before the action appeared, does not count. On the page
  only the Confirm button does it.
- **Browser:** the page gets answers, action summaries and check labels, never the API key or
  raw tool results. Error details stay in the terminal. Messages are shown as text, never as HTML.
- **Other websites:** the page's server refuses requests that come from another site or use
  another host name, so a site open in the same browser cannot spend the AI money.
- **Demo sign-in:** the terminal chat asks for an email but no password, and the
  page lets anyone pick a customer. So it listens on `127.0.0.1`. Add real sign-in
  before anyone else can reach the agent.
- **Model key:** it stays in the environment and is never in a message to the model.
- **Retry rules:** an export can be retried once, and only after an attachment timeout.
  The rules run when the retry is proposed and again when it is carried out.

## What is planned

The planned parts, by milestone in `features.json`:

```mermaid
flowchart LR
  m6["6: Public demo<br/>and its limits"]
```

Their design is not decided here. Add it to this note when the code exists.

# AI Support Agent

An AI technical support agent for a fictional SaaS company. It investigates
customer problems with tools, asks before it changes anything, and hands over to a
human when the evidence is not good enough.

**Status:** early development. [features.json](features.json) lists every planned
feature and whether a test proves it works yet.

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
Ines's was already retried, so a second retry is refused. The side panel shows what the agent
checked. `npm run seed` resets the demo data, so run it before each demo.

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

Limits on messages and daily spending are in `src/agent/limits.ts`. The agent asks before it changes anything. `npm run test:live` checks it against the real
model, and `npm run seed` resets the demo data.

## Simulate a spam attack

```sh
npm run simulate:attack
```

This plays one day of spam from one company with a scripted model, so it needs no key and
costs nothing. It shows how much the spending limits save and that another company's
customer still gets every answer.

## How it is built

The project is developed with Claude Code. Every change goes through a pull request
that must pass automated checks before it is merged.

All companies, customers and data in this project are fictional.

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

There is no agent, chat page or dashboard yet.

| Part | Job |
|---|---|
| `src/api/server.ts` | Accepts GET only, turns results into JSON, hides internal errors |
| `src/api/router.ts` | Matches the path, checks parameters, runs the query |
| `src/db/database.ts` | Opens a database and creates missing tables |
| `src/db/schema.sql` | Defines the tables, see [Database](database.md) |
| `src/db/seed.ts` | Replaces all data with the [support scenarios](company.md) |
| `scripts/` | Command line entry points for seeding and starting |
| `src/features.ts` | Checks that `features.json` claims nothing without a test |
| `test/` | API tests over real HTTP, scenario data tests, feature list tests |

## One account request, step by step

1. The server rejects anything except GET with 405.
2. The router splits the path and looks up the account. An unknown account gives 404.
3. It checks every query parameter. An unknown or invalid one gives 400.
4. It runs a query that always includes the account ID from the path.
5. The server sends the result as JSON. An unexpected error gives a plain 500, and
   the details go to the server output only.

## Safety boundaries

- **Account separation:** every customer query filters on the account ID. The caller
  still chooses the account, because there is no sign-in yet.
- **Local only:** for that reason, `npm start` listens on `127.0.0.1`.
- **SQL:** table and column names come from a fixed list in the router. Values are
  always passed as parameters.
- **Read-only:** the API has no way to change data.

## What is planned

The planned parts, by milestone in `features.json`:

```mermaid
flowchart LR
  m2["2: Agent with tools,<br/>confirmation, account isolation"] --> m3["3: Knowledge base,<br/>escalation, languages"]
  m3 --> m4["4: Evaluation on<br/>test conversations"]
  m4 --> m5["5: Performance<br/>dashboard"]
  m5 --> m6["6: Chat page and<br/>public demo limits"]
```

Their design is not decided here. Add it to this note when the code exists.

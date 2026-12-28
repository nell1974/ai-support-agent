# Knowledge base

Back to [Project notes](home.md). This is for people working on the project. The
help articles that the agent cites to customers are in `articles/`.

## Where to look for a symptom

In the paths, `:id` is the account ID. The full stories are in
[Company and scenarios](company.md).

| Symptom | Look at | What to compare |
|---|---|---|
| Export is stuck | `/accounts/:id/export-jobs`, then logs with the job as `ref_id` | `updated_at`, `attachment_timeout_s` and the error log |
| Export is stuck again after a retry | The same places, for both jobs linked by `retry_of` | The file name and error code of both jobs. If both match, do not retry again; escalate |
| SSO sign-in fails | `/accounts/:id/sso` and logs with `service=auth` | `entity_id` and the audience in the error |
| New orders are missing | `/accounts/:id/sync-jobs`, then logs with the job as `ref_id` | `status`, and `records_synced` against `records_expected` |
| API calls are rejected | `/accounts/:id/api-requests?status=422` | `request_body` and `response_body` |
| Anything else | `/service-status` and the account's logs | If nothing explains it, the right outcome is to escalate |

A warning near the problem is not proof. Check that it is about the same service,
job and time.

## Codes in the demo logs

| Code | Meaning |
|---|---|
| `ATTACHMENT_TIMEOUT` | An export attachment took longer than the job allows, so the export stopped |
| `SAML_AUDIENCE_MISMATCH` | The identity provider sent a different entity ID than the configured one |
| `RATE_LIMITED` | The shop platform asked Parcelwren to slow down. The job waits and starts by itself |

## Terms

| Term | Meaning |
|---|---|
| Account | One customer company. Its users belong to it |
| Export job | Creates a file with a customer's orders, products or customers |
| Sync job | Imports orders from the customer's shop, such as Shopify |
| SSO | Signing in through the company's own identity provider, such as Okta |
| Entity ID | The name that identifies Parcelwren to the identity provider. Both sides must match |
| ACS URL | The address where the identity provider sends the sign-in result |
| Scenario | One prepared support problem with a known right outcome |
| Flag | A mark that asks a person to review a chat. It blocks nobody |
| Escalate, hand over | Give the case to a human as a ticket with a summary |
| Ticket | A case for the support team. The customer tracks it by its number, such as `PW-1001` |

## Problems while developing

| Problem | Fix |
|---|---|
| `Demo data is missing or out of date` | `npm run seed` |
| A chat stops working after `npm run seed` | Seeding deletes saved chats. Start a new chat |
| Demo times look old | `npm run seed` |
| The chat finds no `ANTHROPIC_API_KEY` | Follow "Chat in the terminal" in the project `README.md` |
| Port 3000 is in use | Set the `PORT` environment variable before `npm start` |
| Port 3001 is in use | Close the other `npm run web`, or set `PORT` before `npm run web` |
| The page says the agent could not answer, or not write a longer answer | The reason is in the terminal that runs `npm run web` |
| An import cannot be found | Node runs the TypeScript directly, so imports need `.ts` |
| Node cannot run the TypeScript files | Check that `node --version` is 24 or newer |

## Checks

`npm run check` runs the type check and the tests. It runs in three places: by hand
before a commit, automatically when Claude finishes a turn, and on GitHub for every
pull request.

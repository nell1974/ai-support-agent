# API

Back to [Project notes](home.md). The project `README.md` lists every path and
filter. This note explains the behaviour. The code is `src/api/router.ts`.

## Behaviour

- Account lists return `{ "data": [...], "has_more": true }`, newest first.
  `has_more` tells whether older rows were left out. Raise `limit` to see more, up
  to 200.
- `/service-status` returns `data` only, sorted by service name.
- A single item is returned as a plain object. Logs cannot be fetched one by one.
- Asking for another account's job gives 404, the same as a job that does not exist.
- Rows contain every column of the table, so a new column becomes visible in the API
  automatically. Consider this before storing anything sensitive.

## Errors

Every error looks like `{ "error": "...", "message": "..." }`.

| Status | `error` | Typical cause |
|---|---|---|
| 400 | `invalid_request` | Unknown, repeated or invalid parameter, or a malformed URL |
| 404 | `not_found` | Unknown path, account or item, or SSO is not configured |
| 405 | `method_not_allowed` | Any method except GET |
| 500 | `internal_error` | A bug. See the output of `npm start` |

Bad parameters are rejected, not ignored, so a typing mistake in a filter cannot
look like a real answer.

## Adding a new list

Add one entry to `COLLECTIONS` in the router with its table, ID column and filters.
The table needs `account_id`, `created_at` and `id`. Then add tests to
`test/api.test.ts`, including one for account separation, and update the README.

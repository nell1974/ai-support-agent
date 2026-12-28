# Database

Back to [Project notes](home.md). The exact definition is `src/db/schema.sql`.

The database is one SQLite file, `data/parcelwren.db`. It is created by
`npm run seed` and is not committed. Tests use an in-memory database instead.

## Tables

```mermaid
erDiagram
  accounts ||--o{ users : has
  accounts ||--o{ export_jobs : has
  accounts ||--o{ sync_jobs : has
  accounts ||--o| sso_configs : has
  accounts ||--o{ api_requests : sent
  accounts ||--o{ logs : has
  export_jobs |o--o{ export_jobs : "retried as"
  users ||--o{ chats : starts
  chats ||--o{ chat_messages : contains
  chats ||--o{ tickets : "handed over as"
  chats ||--o{ chat_flags : "flagged for"

  accounts {
    TEXT id PK
    TEXT name
    TEXT plan
  }
  users {
    TEXT id PK
    TEXT account_id FK
    TEXT name
    TEXT email UK
    TEXT role
  }
  export_jobs {
    TEXT id PK
    TEXT account_id FK
    TEXT kind
    TEXT status
    INTEGER progress
    INTEGER attachment_timeout_s
    TEXT retry_of FK
    TEXT created_at
    TEXT updated_at
  }
  sync_jobs {
    TEXT id PK
    TEXT account_id FK
    TEXT source
    TEXT status
    INTEGER records_expected
    INTEGER records_synced
    TEXT created_at
    TEXT updated_at
  }
  sso_configs {
    TEXT account_id PK, FK
    TEXT provider
    TEXT entity_id
    TEXT acs_url
    TEXT certificate_expires_at
    TEXT updated_at
  }
  api_requests {
    TEXT id PK
    TEXT account_id FK
    TEXT method
    TEXT path
    INTEGER status
    TEXT request_body
    TEXT response_body
    TEXT created_at
  }
  logs {
    INTEGER id PK
    TEXT account_id FK
    TEXT service
    TEXT level
    TEXT error_code
    TEXT message
    TEXT ref_id
    TEXT created_at
  }
  chats {
    TEXT id PK
    TEXT account_id FK
    TEXT user_id FK
    TEXT started_at
  }
  chat_messages {
    INTEGER id PK
    TEXT chat_id FK
    TEXT role
    TEXT text
    TEXT created_at
  }
  tickets {
    INTEGER id PK
    TEXT account_id FK
    TEXT user_id FK
    TEXT chat_id FK
    TEXT status
    TEXT priority
    TEXT subject
    TEXT note
    TEXT checks
    TEXT created_at
    TEXT updated_at
  }
  chat_flags {
    INTEGER id PK
    TEXT chat_id FK
    TEXT reason
    TEXT detail
    TEXT created_at
    TEXT cleared_at
  }
  service_status {
    TEXT service PK
    TEXT status
    TEXT message
    TEXT updated_at
  }
```

`service_status` stands alone because it describes the whole platform, not one
customer.

`ai_usage` is also separate. It has one row per answered chat message, with the company,
the user and the cost in millionths of a dollar. It has no foreign keys and `npm run seed`
keeps it, because it counts real money.

## Allowed values

| Column | Values |
|---|---|
| `accounts.plan` | starter, growth, enterprise |
| `users.role` | admin, member |
| `export_jobs.kind` | orders, products, customers |
| `export_jobs.status` | queued, processing, completed, failed |
| `sync_jobs.status` | pending, running, completed, failed |
| `logs.level` | info, warn, error |
| `service_status.status` | operational, degraded, outage |
| `chat_messages.role` | customer, agent, action |
| `tickets.status` | open, in_progress, solved |
| `tickets.priority` | normal, urgent |
| `chat_flags.reason` | abuse, trick, other_customer_data |
| `ai_usage.pool` | customers, visitors |
| `service` in `logs` and `service_status` | exports, sync, auth, api, dashboard |

## Good to know

- An account has at most one SSO configuration.
- `logs.ref_id` holds the ID of a related job, such as an export. It is plain text,
  so the database does not check that the job exists.
- A retry is a new export job. Its `retry_of` names the first job, which stays unchanged.
- No worker runs exports in this demo, so a retry made by the agent stays `queued`.
- An error log must have an `error_code`. Other levels may have one.
- Times are stored as ISO 8601 text in UTC, so sorting the text sorts by time.
- Demo times are relative to the moment of seeding. Seed again to make them fresh.
- Ticket number `PW-1001` is the ticket with `id` 1.
- `tickets.note` and `tickets.checks` are for the support team. Never show them to a customer.
- Flag `F-1` is the flag with `id` 1. `cleared_at` is empty until a person clears it.
- An `action` message records what the customer confirmed or cancelled with the button.
- `users`, chats, tickets and flags are not available through the [API](api.md).

## Changing the schema

1. Edit `src/db/schema.sql`, and `src/db/seed.ts` if the data changes.
2. For a new table, add it to `TABLES` in `src/db/seed.ts`, children before parents.
3. Run `npm run seed`. Opening an old database adds missing tables, but does not
   change existing ones.
4. If allowed values changed, update the filter lists in `src/api/router.ts` too.
5. Update this note.

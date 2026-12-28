-- Every customer-owned table has account_id, so each query can be limited to one customer.
-- STRICT makes SQLite enforce column types. CHECK limits a column to known values.

CREATE TABLE IF NOT EXISTS accounts (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('starter', 'growth', 'enterprise'))
) STRICT;

CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  name       TEXT NOT NULL,
  email      TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL CHECK (role IN ('admin', 'member'))
) STRICT;

CREATE TABLE IF NOT EXISTS export_jobs (
  id                   TEXT PRIMARY KEY,
  account_id           TEXT NOT NULL REFERENCES accounts (id),
  kind                 TEXT NOT NULL CHECK (kind IN ('orders', 'products', 'customers')),
  status               TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  progress             INTEGER NOT NULL CHECK (progress BETWEEN 0 AND 100),
  attachment_timeout_s INTEGER NOT NULL,
  retry_of             TEXT REFERENCES export_jobs (id),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sync_jobs (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL REFERENCES accounts (id),
  source           TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  records_expected INTEGER NOT NULL,
  records_synced   INTEGER NOT NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sso_configs (
  account_id             TEXT PRIMARY KEY REFERENCES accounts (id),
  provider               TEXT NOT NULL,
  entity_id              TEXT NOT NULL,
  acs_url                TEXT NOT NULL,
  certificate_expires_at TEXT NOT NULL,
  updated_at             TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS api_requests (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts (id),
  method        TEXT NOT NULL,
  path          TEXT NOT NULL,
  status        INTEGER NOT NULL,
  request_body  TEXT,
  response_body TEXT,
  created_at    TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS logs (
  id         INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  service    TEXT NOT NULL CHECK (service IN ('exports', 'sync', 'auth', 'api', 'dashboard')),
  level      TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  error_code TEXT,
  message    TEXT NOT NULL,
  ref_id     TEXT,
  created_at TEXT NOT NULL,
  CHECK (level != 'error' OR error_code IS NOT NULL)
) STRICT;

-- Platform-wide health, not customer data, so it has no account_id.
CREATE TABLE IF NOT EXISTS service_status (
  service    TEXT PRIMARY KEY CHECK (service IN ('exports', 'sync', 'auth', 'api', 'dashboard')),
  status     TEXT NOT NULL CHECK (status IN ('operational', 'degraded', 'outage')),
  message    TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- Saved so that a person can take over a chat. A chat is saved with its first message.
CREATE TABLE IF NOT EXISTS chats (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  user_id    TEXT NOT NULL REFERENCES users (id),
  started_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS chat_messages (
  id         INTEGER PRIMARY KEY,
  chat_id    TEXT NOT NULL REFERENCES chats (id),
  role       TEXT NOT NULL CHECK (role IN ('customer', 'agent', 'action')),
  text       TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS chat_messages_by_chat ON chat_messages (chat_id);

-- note and checks are for the support team only. The customer sees the other columns.
CREATE TABLE IF NOT EXISTS tickets (
  id         INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  user_id    TEXT NOT NULL REFERENCES users (id),
  chat_id    TEXT NOT NULL REFERENCES chats (id),
  status     TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'solved')),
  priority   TEXT NOT NULL CHECK (priority IN ('normal', 'urgent')),
  subject    TEXT NOT NULL,
  note       TEXT NOT NULL,
  checks     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- Asks a person to look at a chat. It never blocks anyone.
CREATE TABLE IF NOT EXISTS chat_flags (
  id         INTEGER PRIMARY KEY,
  chat_id    TEXT NOT NULL REFERENCES chats (id),
  reason     TEXT NOT NULL CHECK (reason IN ('abuse', 'trick', 'other_customer_data')),
  detail     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  cleared_at TEXT,
  UNIQUE (chat_id, reason)
) STRICT;

CREATE INDEX IF NOT EXISTS logs_by_account ON logs (account_id, created_at);

-- One row per answered chat message: what it cost in AI use, in millionths of a dollar. It is real money, so
-- seeding keeps it. For that reason it has no foreign keys: seeding deletes and recreates the accounts.
CREATE TABLE IF NOT EXISTS ai_usage (
  id            INTEGER PRIMARY KEY,
  pool          TEXT NOT NULL CHECK (pool IN ('customers', 'visitors')),
  company_id    TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  cost_microusd INTEGER NOT NULL CHECK (cost_microusd >= 0),
  created_at    TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS ai_usage_by_time ON ai_usage (pool, created_at);

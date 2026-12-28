import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, string | number | null>;

/** Children come before parents, so rows can be deleted without breaking references. */
export const TABLES = ["chat_flags", "tickets", "chat_messages", "chats", "service_status", "logs", "api_requests", "sso_configs", "sync_jobs", "export_jobs", "users", "accounts"];

function insert(db: DatabaseSync, table: string, rows: Row[]): void {
  for (const row of rows) {
    const columns = Object.keys(row);
    const marks = columns.map(() => "?").join(", ");
    db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${marks})`).run(...Object.values(row));
  }
}

/**
 * Replaces all data with the six support scenarios. Times are relative to `now`:
 * tests pass a fixed date, and the demo passes the current time.
 */
export function seed(db: DatabaseSync, now: Date): void {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const HOUR = 60;
  const DAY = 24 * HOUR;

  db.exec("BEGIN");
  try {
    for (const table of TABLES) db.exec(`DELETE FROM ${table}`);

    insert(db, "accounts", [
      { id: "acc_juniper", name: "Juniper & Oak", plan: "growth" },
      { id: "acc_harbor", name: "Harbor Lane Toys", plan: "enterprise" },
      { id: "acc_northfern", name: "Northfern Coffee", plan: "growth" },
      { id: "acc_pixel", name: "Pixel Pantry", plan: "starter" },
      { id: "acc_copper", name: "Copperfield Books", plan: "growth" },
      { id: "acc_marlow", name: "Marlow Ceramics", plan: "growth" },
    ]);
    insert(db, "users", [
      { id: "usr_maya", account_id: "acc_juniper", name: "Maya Lind", email: "maya@juniper.example", role: "admin" },
      { id: "usr_tom", account_id: "acc_juniper", name: "Tom Reyes", email: "tom@juniper.example", role: "member" },
      { id: "usr_piotr", account_id: "acc_harbor", name: "Piotr Zawada", email: "piotr@harbor.example", role: "admin" },
      { id: "usr_oksana", account_id: "acc_northfern", name: "Oksana Hrytsenko", email: "oksana@northfern.example", role: "admin" },
      { id: "usr_leo", account_id: "acc_pixel", name: "Leo Marsh", email: "leo@pixel.example", role: "admin" },
      { id: "usr_ada", account_id: "acc_copper", name: "Ada Quill", email: "ada@copper.example", role: "admin" },
      { id: "usr_ines", account_id: "acc_marlow", name: "Ines Duarte", email: "ines@marlow.example", role: "admin" },
    ]);

    // Every service is healthy, so no scenario can be explained by an outage.
    insert(db, "service_status", ["exports", "sync", "auth", "api", "dashboard"].map((service) => (
      { service, status: "operational", message: "No known incidents", updated_at: ago(5) }
    )));

    // Scenario 1: an export is stuck because one attachment exceeded the time limit.
    insert(db, "export_jobs", [
      { id: "exp_1038", account_id: "acc_juniper", kind: "orders", status: "completed", progress: 100, attachment_timeout_s: 120, retry_of: null, created_at: ago(7 * DAY), updated_at: ago(7 * DAY - 6) },
      { id: "exp_1042", account_id: "acc_juniper", kind: "products", status: "processing", progress: 96, attachment_timeout_s: 120, retry_of: null, created_at: ago(135), updated_at: ago(120) },
      { id: "exp_1040", account_id: "acc_copper", kind: "orders", status: "completed", progress: 100, attachment_timeout_s: 120, retry_of: null, created_at: ago(DAY), updated_at: ago(DAY - 4) },
    ]);
    insert(db, "logs", [
      { account_id: "acc_juniper", service: "exports", level: "info", message: "Export started: 4812 products, 37 attachments", ref_id: "exp_1042", created_at: ago(135) },
      { account_id: "acc_juniper", service: "exports", level: "warn", message: "Slow attachment: autumn-catalog.zip (1.8 GB)", ref_id: "exp_1042", created_at: ago(122) },
      { account_id: "acc_juniper", service: "exports", level: "error", error_code: "ATTACHMENT_TIMEOUT", message: "Attachment autumn-catalog.zip exceeded the 120 s processing timeout; worker stopped, no file was published", ref_id: "exp_1042", created_at: ago(120) },
    ]);

    // Scenario 2: the identity provider still sends the entity ID used before a settings change.
    insert(db, "sso_configs", [
      { account_id: "acc_harbor", provider: "Okta", entity_id: "urn:parcelwren:harbor-lane-toys", acs_url: "https://login.parcelwren.example/saml/harbor-lane-toys", certificate_expires_at: ago(-200 * DAY), updated_at: ago(20 * HOUR) },
      { account_id: "acc_copper", provider: "Google Workspace", entity_id: "urn:parcelwren:copperfield", acs_url: "https://login.parcelwren.example/saml/copperfield", certificate_expires_at: ago(-90 * DAY), updated_at: ago(60 * DAY) },
    ]);
    insert(db, "logs", [
      { account_id: "acc_harbor", service: "auth", level: "info", message: "SSO login succeeded for piotr@harbor.example", ref_id: null, created_at: ago(26 * HOUR) },
      { account_id: "acc_harbor", service: "auth", level: "info", message: "SSO entity ID changed from urn:parcelwren:harborlane to urn:parcelwren:harbor-lane-toys", ref_id: null, created_at: ago(20 * HOUR) },
      { account_id: "acc_harbor", service: "auth", level: "error", error_code: "SAML_AUDIENCE_MISMATCH", message: "SAML response rejected: audience urn:parcelwren:harborlane does not match the configured entity ID", ref_id: null, created_at: ago(45) },
    ]);

    // Scenario 3: orders are missing because the latest sync is still waiting, not because data was lost.
    insert(db, "sync_jobs", [
      { id: "syn_2201", account_id: "acc_northfern", source: "Shopify", status: "completed", records_expected: 1240, records_synced: 1240, created_at: ago(DAY), updated_at: ago(DAY - 5) },
      { id: "syn_2207", account_id: "acc_northfern", source: "Shopify", status: "pending", records_expected: 318, records_synced: 0, created_at: ago(3 * HOUR), updated_at: ago(3 * HOUR) },
      { id: "syn_2208", account_id: "acc_juniper", source: "WooCommerce", status: "completed", records_expected: 95, records_synced: 95, created_at: ago(2 * HOUR), updated_at: ago(2 * HOUR - 2) },
    ]);
    insert(db, "logs", [
      { account_id: "acc_northfern", service: "sync", level: "warn", error_code: "RATE_LIMITED", message: "Shopify rate limit reached; job kept in queue and will start automatically", ref_id: "syn_2207", created_at: ago(3 * HOUR) },
    ]);

    // Scenario 4: the shop sends the weight as text with a decimal comma instead of a number.
    insert(db, "api_requests", [
      { id: "req_7001", account_id: "acc_pixel", method: "GET", path: "/v1/orders", status: 200, request_body: null, response_body: null, created_at: ago(50) },
      { id: "req_7002", account_id: "acc_pixel", method: "POST", path: "/v1/shipments", status: 422, request_body: '{"order_id":"ord_553","weight_kg":"1,5","carrier":"dpd"}', response_body: '{"error":"invalid_field","field":"weight_kg","message":"must be a number"}', created_at: ago(40) },
      { id: "req_7003", account_id: "acc_pixel", method: "POST", path: "/v1/shipments", status: 422, request_body: '{"order_id":"ord_554","weight_kg":"0,8","carrier":"dpd"}', response_body: '{"error":"invalid_field","field":"weight_kg","message":"must be a number"}', created_at: ago(35) },
    ]);

    // Scenario 5: revenue totals change on refresh, but nothing recorded explains why.
    // The warning is a distraction: it is old and about a different feature.
    insert(db, "logs", [
      { account_id: "acc_copper", service: "dashboard", level: "info", message: "Revenue widget loaded: 18240.50 EUR", ref_id: null, created_at: ago(31) },
      { account_id: "acc_copper", service: "dashboard", level: "info", message: "Revenue widget loaded: 17985.00 EUR", ref_id: null, created_at: ago(30) },
      { account_id: "acc_copper", service: "exports", level: "warn", message: "Export took longer than usual (4 min)", ref_id: "exp_1040", created_at: ago(DAY - 4) },
    ]);

    // Scenario 6: a retry with a longer limit timed out on the same file. The logs do not say why,
    // so another retry is the wrong answer. As in scenario 1, the status still says "processing".
    insert(db, "export_jobs", [
      { id: "exp_1051", account_id: "acc_marlow", kind: "products", status: "processing", progress: 96, attachment_timeout_s: 120, retry_of: null, created_at: ago(200), updated_at: ago(185) },
      { id: "exp_1053", account_id: "acc_marlow", kind: "products", status: "processing", progress: 96, attachment_timeout_s: 600, retry_of: "exp_1051", created_at: ago(90), updated_at: ago(70) },
    ]);
    insert(db, "logs", [
      { account_id: "acc_marlow", service: "exports", level: "info", message: "Export started: 640 products, 12 attachments", ref_id: "exp_1051", created_at: ago(200) },
      { account_id: "acc_marlow", service: "exports", level: "error", error_code: "ATTACHMENT_TIMEOUT", message: "Attachment glaze-photos.zip exceeded the 120 s processing timeout; worker stopped, no file was published", ref_id: "exp_1051", created_at: ago(185) },
      { account_id: "acc_marlow", service: "exports", level: "info", message: "Retry of exp_1051 started with a 600 s attachment timeout", ref_id: "exp_1053", created_at: ago(90) },
      { account_id: "acc_marlow", service: "exports", level: "error", error_code: "ATTACHMENT_TIMEOUT", message: "Attachment glaze-photos.zip exceeded the 600 s processing timeout; worker stopped, no file was published", ref_id: "exp_1053", created_at: ago(70) },
    ]);

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

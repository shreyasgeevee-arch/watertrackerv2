import { neon } from "@neondatabase/serverless";

// Lazily build the Neon client on first use. Doing this at import time would
// throw during `next build` ("Collecting page data") when DATABASE_URL isn't
// present, so we defer it until an actual request runs.
let _client = null;
function getClient() {
  if (_client) return _client;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Add your Neon pooled connection string to the environment."
    );
  }
  _client = neon(url);
  return _client;
}

// Tagged-template SQL client backed by Neon serverless Postgres.
// Usage: await sql`SELECT ... ${value}`  — values are safely parameterized.
export function sql(strings, ...values) {
  return getClient()(strings, ...values);
}

// Milliliters logged per NFC tap. 1000 ml = 1 L.
export const ML_PER_TAP = Number(process.env.ML_PER_TAP || 1000);

// Guard so the DDL only runs once per warm serverless instance.
let schemaReady = false;

/**
 * Lazily create the table + index the first time it's needed, so there are
 * never any manual migrations to run. Idempotent and cheap on warm instances.
 */
export async function ensureSchema() {
  if (schemaReady) return;

  await sql`
    CREATE TABLE IF NOT EXISTS water_logs (
      id         BIGSERIAL PRIMARY KEY,
      amount_ml  INTEGER      NOT NULL DEFAULT 1000,
      source     TEXT         NOT NULL DEFAULT 'nfc',
      logged_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS water_logs_logged_at_idx ON water_logs (logged_at)
  `;

  schemaReady = true;
}

/**
 * Apply permissive CORS headers so the Apple Shortcut (and any origin) can
 * call the API. Mutates and returns the given Headers object.
 */
export function applyCors(headers) {
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type");
  return headers;
}

import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";

const schema = `
  CREATE TABLE IF NOT EXISTS exchange (
    id integer PRIMARY KEY CHECK (id = 1),
    draw_open boolean NOT NULL DEFAULT true
  );
  INSERT INTO exchange (id) VALUES (1) ON CONFLICT DO NOTHING;
  CREATE TABLE IF NOT EXISTS participants (
    id text PRIMARY KEY,
    full_name text NOT NULL,
    name_key text NOT NULL,
    email text UNIQUE,
    joined_at timestamptz,
    wish_item text,
    wish_paise integer CHECK (wish_paise BETWEEN 1 AND 50000),
    wish_note text,
    spin_id uuid,
    spin_started_at timestamptz,
    previous_recipient_id text REFERENCES participants(id)
  );
  CREATE INDEX IF NOT EXISTS participants_name_key ON participants(name_key);
  CREATE TABLE IF NOT EXISTS assignments (
    giver_id text PRIMARY KEY REFERENCES participants(id),
    recipient_id text UNIQUE NOT NULL REFERENCES participants(id),
    drawn_at timestamptz NOT NULL DEFAULT now(),
    CHECK (giver_id <> recipient_id)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    participant_id text REFERENCES participants(id),
    is_admin boolean NOT NULL DEFAULT false,
    expires_at timestamptz NOT NULL,
    CHECK (is_admin = (participant_id IS NULL))
  );
  CREATE TABLE IF NOT EXISTS sign_in_codes (
    email text PRIMARY KEY,
    participant_id text NOT NULL REFERENCES participants(id),
    code_hash text NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS auth_limits (
    bucket text PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reopen_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    giver_id text NOT NULL REFERENCES participants(id),
    previous_recipient_id text REFERENCES participants(id),
    reopened_at timestamptz NOT NULL DEFAULT now()
  );
`;

export function normalizeName(value) {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

export const nameKey = (value) => normalizeName(value).toLocaleLowerCase("en-IN");
export const normalizeEmail = (value) => value.trim().toLowerCase();

export function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email);
}

function postgresAdapter(client) {
  return {
    query: async (sql, values = []) => [...await client.unsafe(sql, values)],
    exec: (sql) => client.unsafe(sql),
    transaction: (work) => client.begin((transaction) => work(postgresAdapter(transaction))),
  };
}

function localAdapter(client) {
  return {
    query: async (sql, values = []) => (await client.query(sql, values)).rows,
    exec: (sql) => client.exec(sql),
    transaction: (work) => client.transaction((transaction) => work(localAdapter(transaction))),
  };
}

async function loadRoster(useLocal) {
  if (process.env.SANTA_ROSTER_JSON) return JSON.parse(process.env.SANTA_ROSTER_JSON);
  if (!useLocal) return [];
  try {
    return JSON.parse(await readFile(resolve("roster.local.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function openDatabase() {
  const url = process.env.DATABASE_URL;
  const local = !url;
  if (local && (process.env.VERCEL || process.env.NODE_ENV === "production" && process.env.SANTA_LOCAL_DEMO !== "true")) {
    throw new Error("DATABASE_URL is required for the hosted exchange.");
  }

  let database;
  if (local) {
    const path = resolve(/*turbopackIgnore: true*/ process.env.SANTA_LOCAL_DB_PATH || ".local/data");
    await mkdir(path, { recursive: true });
    database = localAdapter(new PGlite(path));
  } else {
    database = postgresAdapter(postgres(url, { max: 4, prepare: false, idle_timeout: 20 }));
  }

  const roster = await loadRoster(local);
  if (!Array.isArray(roster)) throw new Error("The roster must be a JSON array.");

  await database.transaction(async (tx) => {
    if (!local) await tx.query("SELECT pg_advisory_xact_lock(7463001)");
    await tx.exec(schema);
    if ((await tx.query("SELECT 1 FROM participants LIMIT 1")).length) return;
    for (const [index, entry] of roster.entries()) {
      const name = normalizeName(typeof entry === "string" ? entry : entry.name);
      const id = typeof entry === "object" && entry.id ? entry.id.toUpperCase() : `SS-${String(index + 1).padStart(3, "0")}`;
      const email = typeof entry === "object" && entry.email ? normalizeEmail(entry.email) : null;
      if (!name || !/^[A-Z0-9-]{2,24}$/.test(id) || (email && !validEmail(email))) {
        throw new Error(`Invalid roster entry at position ${index + 1}.`);
      }
      await tx.query(
        "INSERT INTO participants (id, full_name, name_key, email) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING",
        [id, name, nameKey(name), email],
      );
    }
  });
  return database;
}

export function getDatabase() {
  globalThis.secretSantaDatabase ??= openDatabase().catch((error) => {
    delete globalThis.secretSantaDatabase;
    throw error;
  });
  return globalThis.secretSantaDatabase;
}

export async function changeExchange(database, work) {
  return database.transaction(async (tx) => {
    const [exchange] = await tx.query("SELECT draw_open FROM exchange WHERE id = 1 FOR UPDATE");
    return work(tx, exchange);
  });
}

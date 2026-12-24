import "server-only";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

/**
 * Data access layer.
 *
 * SQLite (better-sqlite3) in autotherm.db inside DATA_DIR. On Threedify that
 * is /data, a Docker volume that survives redeploys; locally it is ./data.
 *
 * Every public function is defensive: a database outage must never take
 * down a high-traffic product page, so all calls are wrapped in try/catch
 * and return safe fallbacks.
 */

/* ----------------------------------- Types ---------------------------------- */

export interface Submission {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  message: string;
  page: string | null;
  lang: string | null;
  /** Budapest local time, "YYYY-MM-DD HH:MM:SS". */
  created_at: string;
  /** When it was marked as handled; null while it is open. */
  handled_at: string | null;
}

export interface BlogPost {
  id: number;
  hu_title: string;
  hu_content: string;
  en_title: string;
  en_content: string;
  de_title: string;
  de_content: string;
  ro_title: string;
  ro_content: string;
  image: string | null;
  published: number;
  created_at: string;
  updated_at: string;
}

export interface BlogPostInput {
  hu_title?: string;
  hu_content?: string;
  en_title?: string;
  en_content?: string;
  de_title?: string;
  de_content?: string;
  ro_title?: string;
  ro_content?: string;
  image?: string | null;
  published?: number;
}

/* ---------------------------------- Cache ---------------------------------- */

const cache = new Map<string, { value: unknown; expires: number }>();
const CACHE_TTL_MS = 60_000;

function cacheGet<T>(key: string): T | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expires) {
    cache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

function cacheSet<T>(key: string, value: T, ttl = CACHE_TTL_MS): void {
  cache.set(key, { value, expires: Date.now() + ttl });
}

function cacheDelete(pattern: string): void {
  for (const key of cache.keys()) {
    if (key.startsWith(pattern)) cache.delete(key);
  }
}

/* ----------------------------------- SQLite ---------------------------------- */

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  message TEXT NOT NULL,
  page TEXT,
  lang TEXT,
  created_at TEXT DEFAULT (datetime('now', '+1 hour'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hu_title TEXT DEFAULT '',
  hu_content TEXT DEFAULT '',
  en_title TEXT DEFAULT '',
  en_content TEXT DEFAULT '',
  de_title TEXT DEFAULT '',
  de_content TEXT DEFAULT '',
  ro_title TEXT DEFAULT '',
  ro_content TEXT DEFAULT '',
  image TEXT,
  published INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now', '+1 hour')),
  updated_at TEXT DEFAULT (datetime('now', '+1 hour'))
);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT DEFAULT (datetime('now', '+1 hour')),
  form_type TEXT DEFAULT '',
  lang TEXT DEFAULT '',
  source TEXT DEFAULT '',
  medium TEXT DEFAULT '',
  campaign TEXT DEFAULT '',
  term TEXT DEFAULT '',
  content TEXT DEFAULT '',
  click_id TEXT DEFAULT '',
  landing TEXT DEFAULT '',
  first_source TEXT DEFAULT '',
  first_medium TEXT DEFAULT '',
  first_campaign TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_leads_created ON leads (created_at);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  name TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
`;

let sqliteDb: Database.Database | null = null;

async function getSqlite(): Promise<Database.Database> {
  if (sqliteDb) return sqliteDb;
  const { default: Sqlite } = await import("better-sqlite3");
  // Another request may have opened it during the import.
  if (sqliteDb) return sqliteDb;
  const dir = process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const db = new Sqlite(path.join(dir, "autotherm.db"));
  db.pragma("journal_mode = WAL");
  db.exec(BOOTSTRAP_SQL);
  const columns = db.pragma("table_info(submissions)") as { name: string }[];
  if (!columns.some((c) => c.name === "handled_at")) {
    db.exec("ALTER TABLE submissions ADD COLUMN handled_at TEXT");
  }
  sqliteDb = db;
  deleteExpiredSubmissions(db);
  setInterval(() => deleteExpiredSubmissions(db), 24 * 60 * 60 * 1000).unref();
  return db;
}

/** Budapest local time as "YYYY-MM-DD HH:MM:SS" (summer time included). */
function budapestNow(): string {
  return new Date().toLocaleString("sv-SE", { timeZone: "Europe/Budapest" });
}

/**
 * The privacy page promises to keep enquiries for 1 year after they are
 * closed. One nobody marked as handled counts from the day it arrived.
 */
function deleteExpiredSubmissions(db: Database.Database): void {
  try {
    db.prepare(
      "DELETE FROM submissions WHERE COALESCE(handled_at, created_at) < datetime('now', '-1 year')",
    ).run();
  } catch (err) {
    console.error("[db] deleteExpiredSubmissions failed:", err);
  }
}

/* -------------------------------- Submissions -------------------------------- */

export async function insertSubmission(input: {
  name: string;
  email: string;
  phone?: string | null;
  message: string;
  page?: string | null;
  lang?: string | null;
}): Promise<number | null> {
  const sql =
    "INSERT INTO submissions (name, email, phone, message, page, lang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)";
  const args = [
    input.name,
    input.email,
    input.phone ?? null,
    input.message,
    input.page ?? null,
    input.lang ?? null,
    budapestNow(),
  ];
  try {
    const db = await getSqlite();
    return Number(db.prepare(sql).run(...args).lastInsertRowid);
  } catch (err) {
    console.error("[db] insertSubmission failed:", err);
    return null;
  }
}

export async function setSubmissionHandled(id: number, handled: boolean): Promise<boolean> {
  try {
    const db = await getSqlite();
    const res = db
      .prepare("UPDATE submissions SET handled_at = ? WHERE id = ?")
      .run(handled ? budapestNow() : null, id);
    return res.changes > 0;
  } catch (err) {
    console.error("[db] setSubmissionHandled failed:", err);
    return false;
  }
}

export async function deleteSubmission(id: number): Promise<boolean> {
  try {
    const db = await getSqlite();
    db.prepare("DELETE FROM submissions WHERE id = ?").run(id);
    return true;
  } catch (err) {
    console.error("[db] deleteSubmission failed:", err);
    return false;
  }
}

export async function countOpenSubmissions(): Promise<number> {
  try {
    const db = await getSqlite();
    const row = db
      .prepare("SELECT COUNT(*) AS n FROM submissions WHERE handled_at IS NULL")
      .get() as { n: number };
    return row.n;
  } catch (err) {
    console.error("[db] countOpenSubmissions failed:", err);
    return 0;
  }
}

/* ----------------------------- Push subscriptions ---------------------------- */

export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
  name: string;
  created_at: string;
}

export async function getPushDevices(): Promise<PushDevice[]> {
  try {
    const db = await getSqlite();
    return db
      .prepare("SELECT * FROM push_subscriptions ORDER BY created_at DESC")
      .all() as PushDevice[];
  } catch (err) {
    console.error("[db] getPushDevices failed:", err);
    return [];
  }
}

export async function savePushDevice(input: Omit<PushDevice, "created_at">): Promise<boolean> {
  try {
    const db = await getSqlite();
    db.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, name, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, name = excluded.name`,
    ).run(input.endpoint, input.p256dh, input.auth, input.name, budapestNow());
    return true;
  } catch (err) {
    console.error("[db] savePushDevice failed:", err);
    return false;
  }
}

export async function deletePushDevice(endpoint: string): Promise<boolean> {
  try {
    const db = await getSqlite();
    db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
    return true;
  } catch (err) {
    console.error("[db] deletePushDevice failed:", err);
    return false;
  }
}

export async function getAllSubmissions(): Promise<Submission[]> {
  const sql = "SELECT * FROM submissions ORDER BY id DESC";
  try {
    const db = await getSqlite();
    return db.prepare(sql).all() as Submission[];
  } catch (err) {
    console.error("[db] getAllSubmissions failed:", err);
    return [];
  }
}

/* ----------------------------------- Leads ---------------------------------- */

/**
 * Campaign attribution per lead. Holds traffic-source fields only (no name,
 * e-mail or message), so it can be kept and reported on freely. Rows exist
 * only for visitors who accepted cookies; the rest never reach this table.
 */
export interface LeadInput {
  form_type: string;
  lang: string;
  source: string;
  medium: string;
  campaign: string;
  term: string;
  content: string;
  click_id: string;
  landing: string;
  first_source: string;
  first_medium: string;
  first_campaign: string;
}

export interface LeadRow extends LeadInput {
  id: number;
  created_at: string;
}

export async function insertLead(input: LeadInput): Promise<boolean> {
  const cols = Object.keys(input) as (keyof LeadInput)[];
  const sql = `INSERT INTO leads (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
  const args = cols.map((c) => input[c]);
  try {
    const db = await getSqlite();
    db.prepare(sql).run(...args);
    return true;
  } catch (err) {
    console.error("[db] insertLead failed:", err);
    return false;
  }
}

/** Leads from the last `days` days, newest first. */
export async function getRecentLeads(days = 90): Promise<LeadRow[]> {
  const sql = `SELECT * FROM leads WHERE created_at >= datetime('now', '+1 hour', ?) ORDER BY id DESC LIMIT 2000`;
  const arg = `-${Math.max(1, Math.floor(days))} days`;
  try {
    const db = await getSqlite();
    return db.prepare(sql).all(arg) as LeadRow[];
  } catch (err) {
    console.error("[db] getRecentLeads failed:", err);
    return [];
  }
}

/* ------------------------------ Batch settings ------------------------------ */

const STAT_KEYS = ["stat_foundedYear", "stat_customers", "stat_annualConversions", "stat_employees"] as const;

export async function getSettings(keys: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const uncached: string[] = [];

  for (const key of keys) {
    const cached = cacheGet<string>(`setting:${key}`);
    if (cached !== undefined) {
      result.set(key, cached);
    } else {
      uncached.push(key);
    }
  }

  if (uncached.length === 0) return result;

  const placeholders = uncached.map(() => "?").join(",");
  const sql = `SELECT key, value FROM settings WHERE key IN (${placeholders})`;

  try {
    const db = await getSqlite();
    const rows = db.prepare(sql).all(...uncached) as { key: string; value: string }[];
    for (const row of rows) {
      result.set(row.key, row.value);
      cacheSet(`setting:${row.key}`, row.value);
    }
  } catch (err) {
    console.error("[db] getSettings failed:", err);
  }

  return result;
}

/* ------------------------------- Site stats --------------------------------- */

export interface SiteStats {
  foundedYear: number;
  customers: number;
  annualConversions: number;
  employees: number;
}

export async function getStats(): Promise<SiteStats> {
  const defaults = { foundedYear: 1992, customers: 3000, annualConversions: 280, employees: 33 };

  const cached = cacheGet<SiteStats>("stats");
  if (cached) return cached;

  try {
    const fromEnv = {
      foundedYear: process.env.STAT_FOUNDED_YEAR,
      customers: process.env.STAT_CUSTOMERS,
      annualConversions: process.env.STAT_ANNUAL_CONVERSIONS,
      employees: process.env.STAT_EMPLOYEES,
    };
    if (fromEnv.foundedYear || fromEnv.customers || fromEnv.annualConversions || fromEnv.employees) {
      return {
        foundedYear: Number(fromEnv.foundedYear) || defaults.foundedYear,
        customers: Number(fromEnv.customers) || defaults.customers,
        annualConversions: Number(fromEnv.annualConversions) || defaults.annualConversions,
        employees: Number(fromEnv.employees) || defaults.employees,
      };
    }
    const db = await getSqlite();
    const rows = db.prepare(`SELECT key, value FROM settings WHERE key IN (${STAT_KEYS.map(() => "?").join(",")})`).all(...STAT_KEYS) as { key: string; value: string }[];
    const map = new Map(rows.map((r: { key: string; value: string }) => [r.key, r.value]));
    return {
      foundedYear: Number(map.get("stat_foundedYear")) || defaults.foundedYear,
      customers: Number(map.get("stat_customers")) || defaults.customers,
      annualConversions: Number(map.get("stat_annualConversions")) || defaults.annualConversions,
      employees: Number(map.get("stat_employees")) || defaults.employees,
    };
  } catch {
    return defaults;
  }
}

/* ---------------------------------- Settings --------------------------------- */

export async function getSetting(key: string): Promise<string | null> {
  const cached = cacheGet<string>(`setting:${key}`);
  if (cached !== undefined) return cached;
  const sql = "SELECT value FROM settings WHERE key = ?";
  try {
    const db = await getSqlite();
    const row = db.prepare(sql).get(key) as { value: string } | undefined;
    const value = row?.value ?? null;
    if (value !== null) cacheSet(`setting:${key}`, value);
    return value;
  } catch (err) {
    console.error("[db] getSetting failed:", err);
    return null;
  }
}

export async function setSetting(key: string, value: string): Promise<boolean> {
  const sql =
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value";
  try {
    const db = await getSqlite();
    db.prepare(sql).run(key, value);
    cacheSet(`setting:${key}`, value);
    if (key.startsWith("stat_")) cacheDelete("stats");
    return true;
  } catch (err) {
    console.error("[db] setSetting failed:", err);
    return false;
  }
}

/**
 * A server-generated secret: created on first use, then never replaced. Throws
 * when the database fails, so an outage can't silently swap the key.
 */
export async function getOrCreateSecret(
  key: string,
  create: () => string | Promise<string>,
): Promise<string> {
  const db = await getSqlite();
  const read = () =>
    (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)
      ?.value;
  const existing = read();
  if (existing) return existing;
  const value = await create();
  // Two first requests at once: the first insert wins and both use it.
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").run(key, value);
  return read() ?? value;
}

/* ------------------------------------ Posts ----------------------------------- */

const POST_FIELDS = [
  "hu_title",
  "hu_content",
  "en_title",
  "en_content",
  "de_title",
  "de_content",
  "ro_title",
  "ro_content",
  "image",
  "published",
] as const;

export async function createPost(input: BlogPostInput): Promise<number | null> {
  const sql = `INSERT INTO posts (${POST_FIELDS.join(", ")}) VALUES (${POST_FIELDS.map(() => "?").join(", ")})`;
  const args = POST_FIELDS.map((f) => {
    if (f === "published") return input.published ?? 0;
    if (f === "image") return input.image ?? null;
    return input[f] ?? "";
  });
  try {
    const db = await getSqlite();
    const res = db.prepare(sql).run(...args);
    return Number(res.lastInsertRowid);
  } catch (err) {
    console.error("[db] createPost failed:", err);
    return null;
  }
}

export async function updatePost(
  id: number,
  input: BlogPostInput,
): Promise<boolean> {
  const sets: string[] = [];
  const args: unknown[] = [];
  for (const f of POST_FIELDS) {
    if (input[f] !== undefined) {
      sets.push(`${f} = ?`);
      args.push(input[f]);
    }
  }
  if (sets.length === 0) return true;
  sets.push("updated_at = datetime('now', '+1 hour')");
  const sql = `UPDATE posts SET ${sets.join(", ")} WHERE id = ?`;
  args.push(id);
  try {
    const db = await getSqlite();
    db.prepare(sql).run(...args);
    return true;
  } catch (err) {
    console.error("[db] updatePost failed:", err);
    return false;
  }
}

export async function deletePost(id: number): Promise<boolean> {
  const sql = "DELETE FROM posts WHERE id = ?";
  try {
    const db = await getSqlite();
    db.prepare(sql).run(id);
    return true;
  } catch (err) {
    console.error("[db] deletePost failed:", err);
    return false;
  }
}

export async function getAllPosts(): Promise<BlogPost[]> {
  const sql = "SELECT * FROM posts ORDER BY id DESC";
  try {
    const db = await getSqlite();
    return db.prepare(sql).all() as BlogPost[];
  } catch (err) {
    console.error("[db] getAllPosts failed:", err);
    return [];
  }
}

export async function getPublishedPosts(): Promise<BlogPost[]> {
  const sql = "SELECT * FROM posts WHERE published = 1 ORDER BY id DESC";
  try {
    const db = await getSqlite();
    return db.prepare(sql).all() as BlogPost[];
  } catch (err) {
    console.error("[db] getPublishedPosts failed:", err);
    return [];
  }
}

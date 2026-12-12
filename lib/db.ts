import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

/**
 * Tiny data layer over Node's built-in SQLite (no native build, no ORM).
 *
 * Next.js 16 + cacheComponents: these calls are synchronous, so any Server
 * Component that reads from the DB must `await connection()` first and sit
 * inside a <Suspense> boundary (see lib/page.tsx helpers).
 */
const DB_PATH =
  process.env.DB_PATH ?? path.join(process.cwd(), "data", "aidms.db");

function open() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const d = new DatabaseSync(DB_PATH);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  // lightweight migrations for databases seeded before a column existed
  const findingCols = d.prepare("PRAGMA table_info(findings)").all() as { name: string }[];
  if (findingCols.length && !findingCols.some((c) => c.name === "removed")) d.exec("ALTER TABLE findings ADD COLUMN removed INTEGER NOT NULL DEFAULT 0");
  const stockCols = d.prepare("PRAGMA table_info(stock_vehicles)").all() as { name: string }[];
  if (stockCols.length && !stockCols.some((c) => c.name === "mfg_date")) {
    // bikes reach the dealer ~12 days after they're built
    d.exec("ALTER TABLE stock_vehicles ADD COLUMN mfg_date TEXT; UPDATE stock_vehicles SET mfg_date = date(arrived_at, '-12 days')");
  }
  return d;
}

const g = globalThis as unknown as { __aidmsDb?: DatabaseSync };
export const db: DatabaseSync = g.__aidmsDb ?? (g.__aidmsDb = open());

type Row = Record<string, unknown>;
// node:sqlite returns null-prototype objects; spread them into plain objects
// so they can be passed to Client Components.
const plain = <T>(r: unknown) => ({ ...(r as Row) }) as T;

export function all<T = Row>(sql: string, ...params: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...params).map((r) => plain<T>(r));
}

export function get<T = Row>(sql: string, ...params: SQLInputValue[]): T | undefined {
  const r = db.prepare(sql).get(...params);
  return r ? plain<T>(r) : undefined;
}

export function run(sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).run(...params);
}

/** Run fn in a transaction. Re-entrant: a nested call joins the outer transaction. */
export function tx<T>(fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Insert a plain object into a table (keys = column names). */
export function insert(table: string, row: Record<string, SQLInputValue | object | boolean | undefined>) {
  const entries = Object.entries(row).filter(([, v]) => v !== undefined);
  const cols = entries.map(([k]) => k).join(", ");
  const qs = entries.map(() => "?").join(", ");
  const vals = entries.map(([, v]) => toSql(v));
  return run(`INSERT INTO ${table} (${cols}) VALUES (${qs})`, ...vals);
}

export function toSql(v: unknown): SQLInputValue {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "object") return JSON.stringify(v);
  return v as SQLInputValue;
}

export function parseJson<T>(s: unknown, fallback: T): T {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

export function setting(key: string): string | undefined {
  return get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key)?.value;
}
export function settingNum(key: string, fallback: number): number {
  const v = Number(setting(key));
  return Number.isFinite(v) ? v : fallback;
}

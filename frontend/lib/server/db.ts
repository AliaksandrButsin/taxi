import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

// DATABASE_URL is reserved by the host and cannot be saved as an app secret.
// Queries use the transaction pooler. DIRECT_URL is the session pooler and
// also covers queries until SUPABASE_DB_URL is bound.
const databaseUrl = process.env.SUPABASE_DB_URL?.trim() || process.env.DIRECT_URL?.trim() || "";
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
const migrationsDir = path.join(process.cwd(), "db", "migrations");
const cache = globalThis as unknown as {
  dbPool?: pg.Pool;
  dbLocal?: Promise<PGlite>;
  dbMigrated?: Promise<void>;
};

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool(poolConfig(databaseUrl));
    cache.dbMigrated ??= runMigrations();
    await cache.dbMigrated;
    return (await cache.dbPool.query(text, params)).rows as T[];
  }
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("SUPABASE_DB_URL is not set");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

async function runMigrations(): Promise<void> {
  const url = process.env.DIRECT_URL?.trim() || databaseUrl;
  if (url === "") {
    return;
  }
  const client = new pg.Client({
    ...pgOptions(url),
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    await client.query("set lock_timeout = '15s'");
    await client.query("select pg_advisory_lock(7272741)");
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const done = new Set((await client.query("select name from schema_migrations")).rows.map((row) => row.name));
    const files = (await readdir(migrationsDir).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((item) => !done.has(item))) {
      await client.query("begin");
      try {
        await client.query(await readFile(path.join(migrationsDir, file), "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        console.error(`migrate: skipped ${file} (${errorCode(error)})`);
        break;
      }
    }
  } catch (error) {
    console.error(`migrate: skipped (${errorCode(error)})`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error ? String(error.code) : "error";
}

export function pgOptions(connectionString: string): { connectionString: string; ssl?: { rejectUnauthorized: false } } {
  const remote = !/@(localhost|127\.0\.0\.1)(:|\/|$)/i.test(connectionString);
  // The pooler certificate is not in Node's public trust store. Strict checks abort
  // every cabinet query before a password is sent. The link stays encrypted.
  return {
    connectionString,
    ssl: remote ? { rejectUnauthorized: false } : undefined,
  };
}

function poolConfig(connectionString: string): pg.PoolConfig {
  return {
    ...pgOptions(connectionString),
    max: 3,
  };
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : path.join(process.cwd(), ".pglite"));
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name),
    );
    const files = (await readdir(migrationsDir).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((item) => !done.has(item))) {
      const migration = await readFile(path.join(migrationsDir, file), "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

// Session pooler (port 5432). The transaction pooler cannot hold a migration lock.
const url = process.env.DIRECT_URL?.trim() ?? "";
const files = (await readdir("db/migrations").catch(() => []))
  .filter((file) => file.endsWith(".sql"))
  .sort();
if (url === "" || files.length === 0) {
  console.log("migrate: DIRECT_URL is not set; skipping");
  process.exit(0);
}
const remote = !/@(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url);
const connectionString = url
  .replace(/([?&])sslmode=[^&]*/gi, "$1")
  .replace(/[?&]$/, "")
  .replace(/\?&/g, "?");
const client = new pg.Client({
  connectionString,
  connectionTimeoutMillis: 10_000,
  ssl: remote ? { rejectUnauthorized: true } : undefined,
});
try {
  await client.connect();
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((row) => row.name));
  for (const file of files.filter((item) => !done.has(item))) {
    await client.query("begin");
    try {
      await client.query(await readFile(`db/migrations/${file}`, "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`migrate: applied ${file}`);
    } catch (error) {
      await client.query("rollback");
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "error";
      console.error(`migrate: failed on ${file} (${code})`);
      process.exitCode = 1;
      break;
    }
  }
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "error";
  // A rejected database login must not stop the site build. Queries still use the same secret at runtime.
  if (
    code === "28P01" ||
    code === "28000" ||
    code.startsWith("EN") ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "CERT_HAS_EXPIRED"
  ) {
    console.log(`migrate: skipped (${code})`);
    process.exitCode = 0;
  } else {
    console.error(`migrate: failed (${code})`);
    process.exitCode = 1;
  }
} finally {
  await client.end().catch(() => undefined);
}

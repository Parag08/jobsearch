/**
 * Nightly backup of what cannot be rebuilt (ROADMAP P5): every table in `public` except the
 * ones lib/backup/plan.ts leaves out, as one gzipped JSON file in the private `backups`
 * storage bucket. Keeps the newest 14.
 *
 *   npm run backup
 *
 * Needs SUPABASE_DB_URL (session pooler), SUPABASE_URL and SUPABASE_SECRET_KEY.
 * Restore: download a file, gunzip, and insert each table's rows (docs/BACKUP.md).
 */
// @ts-expect-error pg ships no types and the other pg scripts are .mjs
import pg from "pg";
import { gzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { BACKUP_BUCKET, backupName, backupTables, toPrune } from "../lib/backup/plan";

const need = (k: string) => {
  const v = process.env[k];
  if (!v) {
    console.error(`${k} is not set.`);
    process.exit(1);
  }
  return v;
};

const db = new pg.Client({ connectionString: need("SUPABASE_DB_URL"), ssl: { rejectUnauthorized: false } });
const storage = createClient(need("SUPABASE_URL"), need("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } }).storage;

await db.connect();
const tables: Record<string, unknown[]> = {};
try {
  const all: { rows: { table_name: string }[] } = await db.query(
    "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
  );
  for (const t of backupTables(all.rows.map((r) => r.table_name))) {
    tables[t] = (await db.query(`select * from public.${pg.escapeIdentifier(t)}`)).rows;
  }
} finally {
  await db.end();
}

const now = new Date();
const body = gzipSync(JSON.stringify({ takenAt: now.toISOString(), tables }));

const { data: buckets, error: listErr } = await storage.listBuckets();
if (listErr) throw listErr;
if (!buckets.some((b) => b.name === BACKUP_BUCKET)) {
  const { error } = await storage.createBucket(BACKUP_BUCKET, { public: false });
  if (error) throw error;
}

const name = backupName(now);
const up = await storage.from(BACKUP_BUCKET).upload(name, body, { contentType: "application/gzip", upsert: true });
if (up.error) throw up.error;

const { data: files, error: filesErr } = await storage.from(BACKUP_BUCKET).list("", { limit: 1000 });
if (filesErr) throw filesErr;
const old = toPrune(files.map((f) => f.name));
if (old.length) {
  const { error } = await storage.from(BACKUP_BUCKET).remove(old);
  if (error) throw error;
}

const rows = Object.values(tables).reduce((n, r) => n + r.length, 0);
console.log(`Saved ${name}: ${Object.keys(tables).length} tables, ${rows} rows, ${body.length} bytes. Removed ${old.length} old.`);

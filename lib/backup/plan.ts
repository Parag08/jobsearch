/**
 * The nightly backup (ROADMAP P5): what goes in a dump, what it is called, which old dumps go.
 * The I/O is in scripts/backup.ts; this is the part worth testing.
 */

/** Dumps kept in the bucket. */
export const BACKUP_KEEP = 14;
export const BACKUP_BUCKET = "backups";

/**
 * Left out: `sourced_jobs` is refetched daily, `ai_calls` is a rate-limit window,
 * `schema_migrations` belongs to the database, and `api_tokens` holds key hashes that
 * should not sit in a second place (keys are simply made again after a restore).
 */
const SKIP = new Set(["sourced_jobs", "ai_calls", "schema_migrations", "api_tokens"]);

export function backupTables(all: string[]): string[] {
  return all.filter((t) => !SKIP.has(t)).sort();
}

const NAME = /^jobsearch-\d{4}-\d{2}-\d{2}\.json\.gz$/;

export function backupName(now: Date): string {
  return `jobsearch-${now.toISOString().slice(0, 10)}.json.gz`;
}

/** Dump files beyond the newest `BACKUP_KEEP`, oldest first. Files not named like a dump are left alone. */
export function toPrune(names: string[]): string[] {
  const dumps = names.filter((n) => NAME.test(n)).sort();
  return dumps.slice(0, Math.max(0, dumps.length - BACKUP_KEEP));
}

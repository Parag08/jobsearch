# Backups

`backup.yml` runs `npm run backup` every night. It writes `jobsearch-YYYY-MM-DD.json.gz` to the
private `backups` storage bucket of the Supabase project and keeps the newest 14.

A dump is `{ takenAt, tables: { <table>: [rows] } }` for every table in `public` except
`sourced_jobs`, `ai_calls`, `schema_migrations` and `api_tokens` (see `lib/backup/plan.ts`).
Exported CV files in storage are not included; they can be exported again.

## Setup

Repository secrets: `SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`.
Run it once by hand from the Actions tab and check the file appears under Storage > backups.

## Restore

1. Download the dump from Storage > backups and `gunzip` it.
2. Build the target project: `npm run db:apply -- --force-drop` on a scratch project, then `npm run db:migrate`.
3. Insert each table's rows, parents first (`profiles`, then `projects`, `bullets`, `applications`, the rest).
   Users must exist in `auth.users` with the same ids before `profiles` is loaded.
4. Assistant keys are not in the dump: make new ones in Settings > Assistant.

**Not done yet:** a restore into a scratch project has not been rehearsed, and there is no restore
script. Do one rehearsal and write up what it took before relying on this.

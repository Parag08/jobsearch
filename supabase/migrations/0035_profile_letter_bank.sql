-- 0035 · per-user cover-letter bank on the profile (CLAUDE.md rule 4)
--
-- letter_bank holds the fixed sentences a user's cover letters reuse verbatim (career anchor,
-- logistics, close, sign-off, implementation triads; lib/cover-letter LetterBankSchema). It is
-- personal DATA, so it lives on the user's own row behind RLS instead of a bundled file every
-- tenant shared. Null means "no bank yet": the app then uses a neutral bank with no personal
-- facts (lib/cover-letter/bank.ts). The owner's bank comes from seed.sql.
--
-- Idempotent: safe on the live project and on a fresh project built from schema.sql.

alter table profiles add column if not exists letter_bank jsonb;

# Work log (newest first)

Keep this file updated at the end of every working session: what was done, decisions taken, what's next. CLAUDE.md holds the stable rules; this holds the moving state. Keep only the last two or three sessions here - move older entries to docs/MEMORY-archive.md so a fresh session stays cheap to start.

## 2026-12-18 - Cover-letter bank per user (security finding)

Every live tenant's cover letters used the owner's `data/cvbuilder/letter-bank.json` (INSEAD MBA, graduation, availability written into the prompt verbatim). The bank is now `profiles.letter_bank` (migration 0035, nullable jsonb, mirrored in schema.sql), carried on `Profile.letterBank` (unparseable rows are ignored). `letterBankFor({db, userId})` (async) reads it through the caller's workspace (RLS on the request path, the token's `user_id` filter on MCP) and falls back to `NEUTRAL_LETTER_BANK`, whose `spineAnchor`/`logistics` are empty; `buildCoverLetterPrompt` then asks for no verbatim anchor/logistics sentence. The owner's bank reaches the DB through seed.sql (`CvbSource.letterBank`, seed regenerated), the demo's through `lib/demo/corpus.ts`. Tests: `lib/cover-letter/bank.test.ts`. **Not done: 0035 and the regenerated seed not applied to the live project (db.yml applies 0035 on merge; then set the owner's column directly, NOT `db:seed`, which would reset app-edited applications: `update profiles set letter_bank = '<data/cvbuilder/letter-bank.json>'::jsonb where user_id = (select id from auth.users where lower(email) = lower('<owner email>'))`, else the owner's letters use the neutral bank); no UI or MCP tool yet for a user to write their own bank.**

## 2026-12-14 - Mock-session writes through RPCs; owner-scoped links (security findings)

Migration 0033: owners can only select and delete `interview_mock_sessions` (they could PATCH `session`/`status` over REST). `createMockSession`/`saveMockSession` call `create_mock_session` (fresh start only) and `save_mock_session` (one exchange appended to the caller's running interview; same question, tone, limit and application; earlier turns unchanged; time never goes back; never written once done; an answer over 6000 characters, the stored limit, is refused by the mock actions with the draft kept), both security definer and checking `auth.uid()`; `mock_session_ok` repeats the session shape. `FakeDb` mirrors them via `lib/interview/mock.ts#mockSessionStartOk`/`mockSessionAdvanceOk`. The repo functions no longer take `nowIso` (the DB sets the times). Migration 0034: every single-column key between user-owned tables (13, listed in the file) is now `(user_id, x_id) -> (user_id, id)`, keeping on delete behaviour; each is added NOT VALID, the old key dropped, then validated; an existing cross-tenant row makes the migration fail and roll back, naming the link (fix it, rerun). Checked on a local Supabase Postgres 17 (fresh schema.sql + migrations, and main's schema upgraded by 0033/0034, same constraints, indexes, policies and grants): `psql -f supabase/tests/mock_sessions.sql` and `supabase/tests/owner_links.sql`. **Not done: live data not checked for existing cross-tenant links before 0034 (if db.yml fails on 0034, its error names the link to fix); 0033/0034 not applied to the live project.**

## 2026-12-14 - /api/tts takes from the AI call window; MCP applyUrl validated (security findings)

`/api/tts` now calls `takeAiCallFor(w)` (exported from `lib/services/ai-write.ts`, limit from `aiCallLimitFromEnv(process.env)`) after the text is validated and before the ElevenLabs fetch; 429 + `retry-after` once the window is spent; refused text and demo visitors take no call. Test: `lib/adapters/tts-route.test.ts`. MCP `upsert_application.applyUrl` must pass `safePostingUrl` (null/undefined still allowed); it is saved with its query (boards like `?jobId=`), except when `safePostingUrl` moves it to another host (a SmartRecruiters API reference is saved as its jobs.smartrecruiters.com page). Test in `lib/mcp/server.test.ts`; docs/MCP.md updated. Not done: other places that store posting links were not re-checked.

## 2026-12-05 - OAuth registration server-only; seed upserts check ownership (security findings)

`register_oauth_client` is now `service_role` only (migration 0032, mirrored in schema.sql): `/api/oauth/register` is its only caller, through `lib/db/oauth.ts#registerOAuthClient` (the one request-time secret-key use outside `lib/db/agent.ts`, that single RPC). It passes an HMAC of the client address bucket (`lib/oauth/protocol.ts#registrationBucket`: IPv4 exact, IPv6 /64), stored as `oauth_clients.registered_by`; limits are 10/hour per address and 300/hour overall, and the SQL repeats the redirect rules (`oauth_redirect_ok`, matched by `lib/oauth/protocol.ts#registrableRedirect` at registration, which also refuses fragments, whitespace, backslashes and unusual host spellings; sign-in and the token exchange keep `validRedirect` so clients registered earlier still work). `lib/import/seed-sql.ts`: an upsert on a bare `id` now updates only the owner's row and raises if the id belongs to another user, so a pre-inserted seed id cannot capture seeded content; seed.sql regenerated.

## 2026-12-08 - Daily drill (phone-first speaking practice)

New `/app/interview/drill` (docs/DRILL.md), linked from a card at the top of Interview. Duolingo-shaped: a daily path of four stages (Headline, Probe, Story, Scenario), a focus screen per question (big mic, dictation that restarts after phone pauses, or type), one model check per answer (score, the stage's checks, one fix, a grounded restructure), try again or continue, and stage feedback when a stage is done. XP, daily goal, 7-day strip, streak, level per stage. Questions: the user's own tagged `drill:<stage>` replace generic starters. Migration 0032 (`interview_drill_attempts`, `interview_drill_reviews`), mirrored in schema.sql. Tests: `lib/drill/drill.test.ts`, `lib/repos/drill.test.ts`, `lib/services/drill.test.ts`. Checked in the local demo at phone width (typed answers; the pane has no mic). **Not done: never run on a real phone mic; 0032 not applied to the live project (db.yml on merge); no E2E spec; no MCP tool to read drill attempts back.**

## 2026-12-04 - Hiring fit on target companies (FDE filter)

Target companies carry an optional hiring fit for one role family (data, e.g. "FDE"): `role_need` posted | likely | none, `sponsor_signal` strong | likely | unlikely, `route_in`, `fit_note`, `fit_assessed_at` (migration 0031 on `sourcing_companies`, mirrored in schema.sql). Rules in `lib/companies/hiring-fit.ts` (`fitRank` 0-5, `isTargetFit` = some sign of the role and not unlikely to sponsor); service `lib/services/target-companies.ts` (`upsertTargetCompany` adds or reactivates a target like the Add form, `listTargetCompanies`). MCP `list_target_companies` (read) and `upsert_target_company` (add) in `lib/mcp/sourcing-tools.ts`. Companies page: a "<family> fit N" filter per family in use, sorted by rank, and a fit line under each name. Not done: editing the fit by hand in the app; the company detail page does not show it; 0031 has not run against the live project yet (db.yml applies it on merge).

## 2026-12-03 - Outcome notes (V1) and weakest-area practice (I3)

**V1.** A closed application's page now has "Stage it reached", "Who ended it" and notes (2000 chars), saved exactly as typed in `application_outcomes` (migration 0030, one row per application, own-rows RLS that also checks the application is yours). Rules in `lib/outcomes/outcome.ts`; the stage defaults from the stage history (`reachedFromEvents`, unknown for a backfilled close) and who ended it from the closing reason. Repo `lib/repos/outcomes.ts`, action `saveOutcome`, form `app/app/applications/[id]/outcome-form.tsx`. **I3.** `lib/interview/weakest.ts#weakestArea`: over the latest attempt at each of the last 20 questions (needs 3), the lowest average score dimension and the three questions lowest on it; shown above the tabs on Interview as "Work on <dimension> next" with links. Rules only, no model call. **Not done: the sourcing-kit application view has no outcome form; nothing reads outcomes yet (V2, pattern across outcomes); no MCP tool for outcomes; case scores (`case_sessions`) are not in the weakest-area sum; migration 0030 ran only against a local Postgres 16 with stub tables, not the live project (0029 belongs to the OAuth PR #104).**

## 2026-12-03 - OAuth sign-in for the MCP endpoint (G2)

A hosted assistant can now connect without a pasted key. `/api/mcp` answers 401 with `WWW-Authenticate: Bearer resource_metadata=...`; `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` describe the flow; `POST /api/oauth/register` (public clients only, 30 an hour for everyone together), `/oauth/authorize` (consent: read, or read and change; never redirects to an unregistered address; cannot be framed), `POST /api/oauth/token` (authorization code + S256 PKCE). The access token is an ordinary `api_tokens` row named "<client> (signed in)", 90 days, so scope, rate limit, revoke and the activity log are unchanged. Migration 0029: `oauth_clients`, `oauth_codes`, and three security-definer functions that do every write (`lib/db/oauth.ts` uses the publishable key only; the verifier is hashed in SQL). Pure rules in `lib/oauth/protocol.ts`. The SQL was run against a local Postgres 16 (wrong verifier, wrong redirect, replay, expiry, grants, the cap). **Not done: the flow has never run against the live project or a real client (Claude.ai, ChatGPT); no refresh tokens (the client signs in again after 90 days); a reused code does not revoke the token it made; registered clients are never pruned.**

## 2026-12-03 - Nightly backup and an AI usage section (P5 first half, P3 usage half)

`backup.yml` (19:41 UTC nightly, and by hand) runs `npm run backup` (`scripts/backup.ts`): every `public` table except `sourced_jobs`, `ai_calls`, `schema_migrations`, `api_tokens` (`lib/backup/plan.ts`) as one gzipped JSON file in the private `backups` storage bucket, newest 14 kept. Needs repo secrets `SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`; the last two are still missing, so it fails until they are added. **Never run yet against a real project, and no restore has been rehearsed** (docs/BACKUP.md has the steps; P5 is not done until one is). Settings > AI usage (`usage-section.tsx`, `lib/usage/summary.ts`) totals `token_ledger` for the last 30 days by job and by model; no budget, no error tracking.

## 2026-12-03 - Start from a CV, add a job by hand, setup checklist (U2, first slice)

Experience has "Start from your CV" (`app/app/bank/cv-intake.tsx`): paste the CV text, one small-tier call (`aiWrite` task `cv-intake`, canned in the demo by a rules-only splitter) returns roles and points, and `lib/onboarding/cv-intake.ts#parseCvIntake` keeps only orgs, titles, dates and points that are in the pasted text word for word. The user ticks what to add (`saveCvRolesAction`); roles already in the bank (same org and title) are skipped; points get `roleFamily: "general"` and capped strength when they lack a number. The CV text is never stored. "Or add one job by hand" (`addRoleAction`) is the first way to create a role in the app without an agent or the corpus sync. Overview > Progress shows a "Set up" checklist (`lib/home/setup.ts#setupChecklist`, rules only) until all six steps are done. Not done: PDF/LinkedIn file upload (no text extractor in the repo), `mergeSkeletons` for two sources, the target questionnaire, the gap interview, deleting or renaming a role in the app.

## 2026-12-03 - First-message draft on Network (N2)

A person with no logged conversation shows "First message: what do you want to ask?" on Network (`app/app/network/draft-message.tsx`, `draftFirstMessageAction`). One premium call through `aiWrite` task `first-message` (canned in the demo), prompt from `lib/networking/first-message.ts#buildFirstMessagePrompt`: contact, shared ground, names of related roles and the user's one ask, never CV points. `checkFirstMessage` (rules, reusing the letter's `BANNED` and `NUMBER`) flags hype words, numbers the user did not give and length. The draft is editable and copyable; nothing is sent or saved, and the conversation is still logged by hand. Tokens logged as estimates under module `first-message`. Next: follow-up drafts that use the last exchange; an MCP tool so the agent can draft instead.

## 2026-12-03 - Agent activity log

Every MCP tool call that is not read-only is recorded in `agent_activity` (migration 0028, mirrored in schema.sql): tool, the record it named (`lib/mcp/activity.ts#activityTarget` reads only reference keys, never content) and ok/failed. `handleMessage` calls `ctx.recordActivity` (set in `/api/mcp`); a logging failure never fails the call. Shown under Settings > Assistant > Recent activity (last 30, live mode only). Not built: undo, and which key made the change (the workspace does not carry the token id). db.yml applies 0028 on merge. Next: morning brief on the dashboard + in-app story capture.

## 2026-12-03 - Agent pairing on the landing page, more client setup

Landing page has a "Pairs with your own AI assistant" section (`PAIRING` in `app/page.tsx`; each line must match a shipped tool) and the lede mentions it; the h1 is unchanged. Process map no longer marks role retirement and the cover letter as coming. Settings > Assistant setup now lists Claude Code, Cursor, VS Code, Codex CLI and a `mcp-remote` bridge for Claude Desktop and local-model apps (`lib/agent/client-setup.ts`, tested). README migration policy and ROADMAP agent rows corrected. Next in the series: agent activity log.

## 2026-12-03 - Morning brief on Overview, story capture on Experience

Roadmap X1 and I1. Overview > Progress lists today's brief (`composeBrief`, not saved; first 8 items; `BriefItem.page` + `briefHref` link each to Network, Pipeline or Today). Experience: each role has "Add a story" (`app/app/bank/story.tsx`, `lib/stories/form.ts#parseStoryForm`, `saveStoryAction`/`deleteStoryAction`), saved as typed with `source: "user"`; stories are listed per role and can be deleted, not edited. The brief panel was not seen in a browser: the local demo has nothing due. Next: first-message draft on Network (N2).

## 2026-12-03 - Applying over MCP

First of a series closing the agent-pairing gaps (order: applying tools, landing + client setup, activity log, morning brief + story capture, first message, CV upload onboarding, backups + usage, OAuth, outcomes). An agent can now build the CV, write and store the cover letter, edit bank points and set sourcing targets: nine tools in `lib/mcp/tools.ts` (`APPLY_TOOLS`), service `lib/services/agent-apply.ts`, tests `lib/mcp/apply-tools.test.ts`, skills `prepare-application` and `capture-cv-point`, docs/MCP.md "Applying". No migration, no new model call (the agent writes the letter from the app's brief).

Not done: export over MCP returns the app download path, not the file (needs a signed link). Daily sourcing still fails until `SUPABASE_URL` and `SUPABASE_SECRET_KEY` are repository secrets.

## 2026-12-02 - Interview interim dictation

In direct full and single-question rooms, Pause & leave wrote the visible answer, then speech teardown cleared interim words before the room's exit flush overwrote the saved draft. Both rooms now retain the exact saved text in the in-memory draft before stopping recognition. The browser regression checks that finalized and interim dictation both survive Resume on desktop and touch phone. This is separate from #88's navigation fix.

## 2026-12-02 - Company import View Companies race

QA's flaky import E2E (View Companies sometimes showed the pre-import Companies page, e.g. "Last import: Import undone" without the new target) was a product bug. The wizard called `router.replace(?result=1)` straight after `await saveCompanyImport`, while Next was still applying the action's result; a navigation then marks the pending server action discarded, so its revalidation never reached the client router and the next View Companies reused the stale page. The wizard now replaces the URL in an effect after the receipt renders. Rule going forward: never start a router navigation in the same tick a server action resolves - navigate from an effect, or redirect in the action. Reproduced 4/40 under CPU load before the fix; 60/60 and the full import spec 70/70 under the same load after. Parag merges.

## 2026-12-02 - Settings Advanced client navigation

Clicking Advanced from another Settings section intermittently left the page on Job search (~50–80% failure in isolation, also hitting the hands-free E2E under load). `SettingsPage` awaited `loadCatalog` at the page root while `/app/settings` has `loading.tsx`, causing Next.js 15.5.29's same-path query-string navigation to stream in two chunks separated by the catalog fetch (~80–120ms) and intermittently drop the client transition; PR #87's 2s lookup bound does not prevent this. Moved async section loading into a `<Suspense key={section}>` child inside `SettingsFrame` and added `SettingsSectionReady` so hash-fragment jumps still open and focus controls once the section mounts. Verified with typecheck, 1,458 unit tests, 20x hands-free E2E, 3x Settings E2E (48/48), and repeated full E2E runs (92/92). PR opened for QA before Parag reviews and merges.

## 2026-12-02 - Full interview Pause & leave

A second press while the landing refresh was in flight could strand the full room on both desktop and phone. Direct full and single-question room exits now load `/app/interview` in one browser navigation, which reads fresh session data without combining App Router push and refresh. The browser regression holds the first response, presses again, and checks that Resume reopens the exact saved session and draft. The original QA run had no pause trace, so its trigger is unknown.

## 2026-12-02 - Pipeline analytics (Overview › Analytics)

Designed first on a canvas ("JobSearch — Pipeline analytics view": desktop, phone, empty state), then built on branch `feat/pipeline-analytics`. New third Overview tab: totals, a Sankey of applied → shortlisted → interviewed → final round → offer with rejected / no reply / withdrawn / waiting branching off at each stage, clickable bands listing their applications, stage-by-stage rates with the biggest drop-off, weekly applications with median days to reply / interview / offer, and shortlist rate by referral / careers page / job board. Range and role-family filters.

Data: migration 0027 `application_stage_events` + trigger (records every stage change from every path) with a backfill for existing rows; schema.sql mirrored; FakeDb emulates the trigger and seeded FakeDbs get the same backfill. Setting `ANALYTICS_NO_REPLY_DAYS` (registry + .env.example). Job board hosts are data (`data/analytics/job-boards.json`). Tests: flow, sankey, settings, stage-events repo, seed backfill; full suite green; checked in the local demo at desktop and phone width.

Next: run `npm run db:migrate` (or let db.yml apply 0027 on merge) before the tab shows real history; applications closed before 0027 show as "stop not recorded". Not built from the design: the phone-specific vertical funnel (the phone gets the same chart in a sideways scroll box) and the empty-state ghost chart. Not committed yet.

## 2026-12-02 - Interview direct start

The Interview landing now starts General practice directly, remembers a valid per-user last context, resumes owned full/question sessions by exact ID, and lists one Start/Resume per application. Questions have direct Practise/title actions and optional modal Notes; edits save before practice and still guard closing. Options are inline, default to Type/Neutral/spoken questions off, and never request the mic on entry. Existing preparation/history/technical/case URLs stay available. The AgentAvatar renderer, scoring and per-turn server actions are reused, not replaced.

Fresh sessions retain paused sessions (including quick mocks older than a day); unfinished sessions remain accessible from the landing. Joining replaces the URL with its resume ID; drafts and elapsed time remain browser-local, separate from server transcript writes. No migration or provider change.

PRs #83 and #85 are merged; #85 includes QA's #84 and 62d7542 tests. Follow-up PR #87 from current main fixes its final legacy edges: shared-template mocks without recorded roles retain readable local drafts even after company closure, never arbitrary-role Resume/Try again. Prepared role IDs differ: their owned question record identifies the exact job. These now resume with submitted turns and draft intact; the server rejects any other job without rewriting the session on read. Closed/deleted legacy role contexts retain local draft recovery. Red/green browser regressions cover each case. All 1,460 units, typecheck, production build and 93 E2Es pass. Hosted CI exposed an Advanced-settings navigation stalled on public model discovery; each optional catalogue fetch now has a two-second budget, retaining public-list and empty-list fallback, with two red/green unit regressions. Hosted CI and QA retest remain; Parag merges. Full-room clock tests wait for the joined session URL before advancing time because optional preparation also has a Your answer field.

The Ledgerline E2E setup now checks the General practice choice instead of reselecting it. Playwright's synthetic change started a competing preparation navigation; holding its response until Cases opened reproduced a return to Questions and the missing Ledgerline link. The test now checks that Cases is current before opening the case. No product changes.

## 2026-12-01 - Interview workspace integration

Merged current main into the Interview workspace branch, retaining paged/bounded repository reads and MCP skills. Case progress uses summaries and loads only the selected case transcript; full reports retain their saved delivery metadata. Quick-mock cleanup selects status along with timestamps so bounded reads still preserve finished, unscored transcripts. Parag reviews and merges PR #71.

## 2026-11-29 - Interview preparation workspace

QA passed the redesign on desktop and phone. Its remaining cosmetic finding is fixed: the completed quick-mock interviewer card shows Interview over, not Paused, while retaining the frozen duration during scoring. The delayed-scoring browser regression checks both the clock and terminal label.

QA's final four regressions: company/role navigation and full-mock launch share a transition state, so a mock cannot open the previous company while new preparation is loading. A missing question bookmark shows an explicit unavailable notice and the question list instead of silently displaying another question. Quick mocks keep local elapsed time beside their unsent drafts on Save & leave; server turns/end store validated duration in existing session JSON. Resume excludes time away, scoring stores duration in the existing attempt column, and history exposes it in Review question. Saving browser-local progress never rewrites the server transcript, and total session duration is not used to judge the first answer's pace or length. No migration or provider change.

Final review regressions: shared legacy company-question history is explicitly labelled as company practice with no recorded role, rather than displaying whichever role is selected now. Hands-free completion reads the current elapsed-time ref rather than the microphone callback's captured React state. Completed report measurements are snapshotted before scoring, including sessions already closed by the final turn; scoring retries retain the authoritative duration and complete voice summary even if the client resends only earlier turns. Unit/action regressions cover scoring failures for both running and already-closed sessions; workspace E2Es cover role switching and hands-free completion.

QA follow-up: reopened full reports retain measured duration, numeric voice summaries and number-drift warnings in the existing session JSON; filler/hedge counts and delivery signals are recomputed from the saved transcript without another model call. History rows have one score denominator, a real server timestamp for newly saved question attempts, and a visible next improvement. Job-ad fallback questions remain available after explicit role selection when that role lacks a prepared round; shared company-level notes are labelled. Stale bookmarks use the server-resolved application, and a changed draft after a lost response is rejected visibly rather than silently discarded when ending a short mock.

Interview now leads with a company/role chooser, searchable question list and Your answer / Model answer / Role-play materials. Mobile opens a separate question detail view. Written answers retain independent freeform and STAR drafts and guard dirty navigation. Past sessions combines saved full reports and question attempts; `application` disambiguates roles and `report` opens the selected full session, including saved transcripts whose feedback needs retrying.

Full and single-question mocks use setup dialogs and focused rooms. The existing AgentAvatar renderer and interview domain remain unchanged; reduced motion uses its static fallback. Unsent room drafts are retained in sessionStorage, while submitted turns and plans stay server-side. Single-question resumes check ownership and stable question ids, and turn-count retries do not append the same answer again. Interviewer ratings survive closing and reopening the transcript. No schema or provider changes.

When several applications share a company, selection is explicit; the selected application's stable role-question ids are shown. An explicit saved-report company-question deep link also opens its exact topic, disclosing that legacy company notes are shared. Bank topics from a job plan route to General practice rather than silently selecting another company question. Full mocks can still use the chosen role's job-ad plan. The prepared-round/job-ad distinction stays visible. QA Engineer bot review follows the PR before Parag reviews and merges.

Review follow-up: all question-material drafts share one navigation guard outside hidden panels; save continues only after every dirty material succeeds, and discard restores saved freeform/STAR state. Typing a speech correction replaces the combined transcript in both rooms, and microphone start/playback callbacks read the current input mode. Ending an unscored short mock persists its owned closed session and pending text, replay-checks stale drafts, and keeps its transcript through abandoned-session cleanup. Shared company-question mocks carry the selected owned application through server-side resume, turns and feedback; their resume keys include that application. QA's workspace tests are pulled in alongside regressions for these cases; no live provider or schema changes.

## 2026-11-30 - Merge main into list query bounds

Merged `main` into the list-query-bounds branch, preserving both the repository-query work and the middleware session-cookie update. The follow-up merge with the MCP skills update likewise resolved only a work-log conflict and retained both notes. PR #68 goes to QA before review.

QA added coverage for the case list score and reopened debrief, and for fetching an older role interview after newer unrelated interviews fill the global recent-transcript window.

## 2026-11-29 - Skills over MCP

The 2026-07-28 MCP path serves application events, interview-round prep and weekly review as static skills. The legacy handshake and tool payloads are unchanged. The [MCP guide](MCP.md#skills-over-mcp) explains how to publish another skill.

## 2026-11-28 - Skip middleware auth without a session cookie

Middleware skips the Supabase client when there is no session cookie or chunk. Settings return paths and public demo lease renewal still run; workspace pages and APIs still enforce access through `getWorkspace()`.

## List query bounds

Repository lists request named columns. Recent-history reads have explicit limits; lookup, dedupe, saved-state, and aggregate inputs read all rows in ordered pages. The case library loads progress only and fetches one session when a case is opened.

## Quick mock interview token ledger

Quick mock follow-ups request usage in the AI Gateway stream and log the reported prompt and completion counts to `interview-follow-up`, even when a completed reply cannot be parsed and another model is tried. Canned demo and code-only replies do not generate a ledger entry. Quick-mock review freezes elapsed time before scoring, then adopts the server's saved duration so live, resumed and history reports agree even with delayed feedback.

## 2026-11-28 - Settings search flake

After a same-section search result focuses its target, Chromium can deliver `hashchange` after the next search starts. Settings preserves input entered at the new fragment. The Settings browser test holds back the Cities hash event until the microphone query has been entered.

## 2026-11-27 - Settings redesign

QA follow-up for PR #61: Settings dialogs portal to the Settings frame so search cannot hide them; canceling a guarded jump shows the unsaved draft. Dark placeholders use the Settings secondary text color, and mobile controls use a 44px minimum. Browsers can open an Advanced disclosure for a URL fragment before hydration, so only those closed-by-default disclosures ignore the expected attribute difference.

The workspace gear opens Job search at `/app/settings`; other sections use `?section=`. Old Assistant and Sourcing URLs redirect. Settings saves validate the actual merged values for each reader group touched by the edit, even when its controls span sections; untouched groups remain unchanged. Saving a pause or related control validates the pause pair even if missing settings turn hands-free off at runtime. Restore app defaults clears overrides, not deployment values; unset weekly goals remain blank. The slate dark palette is scoped to Settings. Verified claims remain in the profile; Assistant keys are shown only during creation. Rerun a first-time Settings `Saved.` e2e timeout before debugging it.

## 2026-11-27 - Per-user AI call limit

Code scan finding (signed-in users could make unlimited AI calls on the shared key). `aiWrite`, `aiLlm` and the MCP posting reader now take one call from a per-user sliding window before reaching a provider (`AI_CALL_LIMIT`, default 100, per `AI_CALL_WINDOW_SECONDS`, default 3600; deployment env only). The count lives in `ai_calls`, written only by `take_ai_call` (migration 0025, security definer, never resets inside the window). The quick mock interview session is stored in `interview_mock_sessions` and deleted once scored; `mockTurnAction`/`mockFeedbackAction` take `sessionId`. Run `npm run db:migrate` for 0025.

## 2026-11-27 - Agent token columns are server-managed

Migration 0024 replaces the `own rows` policy on `api_tokens`: owners may select, delete and set `revoked_at` (not clear it). Tokens are made only through `create_api_token(p_user_id, p_name, p_token_hash, p_scope, p_days)`, which accepts 30/90/365 days and sets expiry and the rate-limit window itself; `insertApiToken` calls it. A signed-in user can no longer PATCH `window_count`, `expires_at` or `scope` over REST. Check on a disposable Supabase database with `psql -f supabase/tests/api_tokens.sql`; run `npm run db:migrate` on the live project after merge.

## 2026-11-27 - Demo workspace budget

Security finding fix: a public demo visitor's in-memory FakeDb now refuses writes past `DEMO_DB_LIMITS` in `lib/db/demo.ts` (500 rows per table, 200k characters per record, 2M characters per workspace; the seed is about 65k). The refusal comes back as a normal `{error}`. `GET /demo` allows 10 new visitor ids per client address per 10 minutes on each instance and answers 429 after that; an existing valid visitor cookie is never throttled.

## 2026-11-27 - Posting length cap before the model

Security finding (cost amplification): job-posting text reached the paid LLM with only a 40-character minimum. `extractRole` (lib/services/read-role.ts) now refuses text over `MAX_POSTING_CHARS` (30,000) with `PostingTooLongError` before any model call, so every path (`/api/jd`, `createFromJd`, `readPostingAction`, save-to-pipeline, MCP upserts, Role insights reads) is covered. `/api/jd` answers 413; the server actions return the error's message, and an over-long paste is not stored. Role insights batches skip postings over the cap so they never take a slot. A per-user daily quota against the token ledger is not done yet.

## 2026-11-27 - Interviewer ratings keyed per user

Migration 0022 makes `interviewer_ratings` unique on (user_id, session_id, turn_index) and its "own rows" policy only accepts a row whose session belongs to the caller; it deletes existing rows that point at another user's session. `rateInterviewerLine` upserts on `user_id,session_id,turn_index`. Run `npm run db:migrate` to apply it to the live project.

## 2026-11-27 - Settings checked on read

Saved settings are now checked every time they are read, not only on save. A user can write their own `user_settings` row through PostgREST and skip the form. `settingsEnv` drops any stored value that breaks its registry bounds or choices, any group the app's own `*FromEnv` readers reject, and any model outside `allowedModels`. A dropped value falls back to the deployment's. The model allow-list is `AI_GATEWAY_ALLOWED_MODELS` when set, else the preference lists; the deployment's own models and the built-in defaults are always allowed. The Settings page offers only allowed models. Migration 0023 adds a `NOT VALID` check limiting `values` to at most 64 env-style keys with string values of at most 200 characters (mirrored in schema.sql). Run `npm run db:migrate` to apply it.

## 2026-11-26 - Workspace content polish

Today is the first workspace tab after JobSearch (Overview) and before Pipeline. Overview remains the default workspace landing page.

PR #51 QA covers clicking Today and returning to Overview on desktop, and tapping Today and checking the current page in the phone menu. Live Google OAuth remains outside the credential-free browser suite.

Pipeline Role insights now shows when its tab is opening, explains which roles are excluded and how to get a posting read, and shows an empty state when no read roles match a filter. Opening the tab makes no model calls; one projected query finds unread postings. Safe kits still store neither posting text nor extracts.

PR #52 QA covers the PostgREST query shape and the demo path from a safe kit excluded from Role insights to a separately pasted posting counted after reload. This does not exercise live sign-in or Supabase data.

Companies, Today, kits and the audited workspace pages now lead with records and actions. Today keeps the existing /app/watchlist route. Company removal explains its scope before confirmation and still offers Undo. Kits still require exact-content review and actual-submission confirmation. Home's hero shows only the recommended task and its link, without unrelated interview context.

Home's roles recommendation uses the same Ranked list as Today, including picked roles retained outside the ranking limit, rather than counting every new or shortlisted posting.

QA follow-up: the Assistant demo sign-in link is in the first setup step, Weekly goals points to “This week” on the Overview streak cards, and company research and classic application stage controls start their accessible names with the visible text.

The public demo lost newly prepared kits when a request reached another instance. With the same existing server signing secret configured on every instance, the visitor carries a bounded, signed cookie for sample-role triage, verified claims, and kits (including review and submission). The two-hour lease renews on workspace navigations at most every 15 minutes, not on Server Actions, prefetches, or internal action redirects. Other demo edits remain process-local; local FakeDb development mode and live Supabase are unchanged. A two-FakeDb regression and a local two-process browser check cover direct kit revisits.

Newer journals merge kits by application ID and patch only journal-owned fields. Missing entries do not delete warm data. This also restores kits prepared elsewhere when the receiving worker is already warm for that visitor. Removing a target journals the cleared picks, so Undo on another instance does not restore them. The journal cookie persists across browser restarts and expires and renews alongside the visitor cookie.

The signed Playwright workspace subset passed on both baselines (origin/main and `524ee6c`, 17 each), but failed with asynchronous Node-side HMACs (8 failed). Request traces showed no journal replays and the same FakeDb for mutations and renders, including stale UI on responses that wrote no cookies. Switching Node-side lease and journal HMACs to synchronous crypto resolved the reproduced failures (17 passed); middleware retains Edge-compatible Web Crypto and the same lease format.

PR #50 QA adds coverage for the Today bookmark, workspace headings and action labels, signed kit revisits across two browser-test server processes, visitor isolation, and journal size and unsigned-demo limits. See `docs/E2E.md` for ports and scope.

## 2026-11-26 - Daily sourcing and company list import

Companies → Import list reviews one CSV or visible XLSX worksheet in a browser worker. Only confirmed, mapped organization fields reach the server; migration 0021 applies target changes as one transaction and keeps a minimal receipt for retry and Undo. Undo removes unchanged memberships and unprepared picks, not company records, research, Network or applications. Run `LOCAL_DEMO_MODE=true npm run dev` without Supabase to try the flow with the included templates.

Import review follow-up: CSV delimiter selection favors consistent multi-column samples. Migration 0021 uses root Unicode lowercasing for new import identities without changing the legacy sourcing normalization. Run `psql -f supabase/tests/company_import.sql` on a disposable Supabase database with the schema applied to check the Unicode import RPC.

The Companies page's Last import banner can be dismissed in this browser. The receipt ID scopes the local preference, so the next import still shows its banner. After dismissal, Undo import and View result are below the target list.

PR #48 QA checks that the full result is unaffected by dismissal and that blocked browser storage allows dismissal for the current page without saving it across reload. On reload, the list renders before the receipt preference is read, without flashing the banner; open tabs sync dismissal through the browser storage event.

PR #46 QA adds browser coverage for a stale import across two tabs and scoped Undo, plus unit coverage for ambiguous mapping, ignored formula columns, and payload shape validation.

Today ranks active target-company postings, with saved triage and an editable daily maximum. Companies owns public research and links to private Network. Picked roles can become Saved safe kits; optional drafts/research wait for the user's Claude, and only explicit confirmation records Applied. Apply additive migration 0020 before live use. The pilot stores structured evidence/answer categories and official citations, not arbitrary prose or full posting snapshots.

Board replacements keep saved applications, reject checks from the previous configuration, and hide postings from the disconnected board. Confirming submission with different materials does not preserve withdrawn evidence in the kit.

PR #45 QA adds demo-browser coverage for reversible Pick and Later, answer-request persistence, and confirming different materials, plus unit coverage for ranking exclusions and submission guards. See `docs/E2E.md` for the browser screen map and live-service limits.

## 2026-11-26 - Threat model refresh

Rewrote `SECURITY_MODEL.md` from the threat model behind the 2026-11-26 security scan: same owner answers, now with nine named components (adds MCP agent API and Demo mode), the fail-closed Supabase rule, and a Security Invariants section per vulnerability class. Open findings from that scan: no posting-length cap on `/api/jd` / `createFromJd`, and `interviewer_ratings` unique key missing `user_id`.

## 2026-11-25 - Fail closed without Supabase

Middleware and workspace resolution refuse requests without the Supabase URL and publishable key. To use the shared CVbuilder workspace locally without credentials, opt in with `LOCAL_DEMO_MODE=true npm run dev`. A production build can be made without credentials, but production requests cannot use the local demo. The fictional public demo still uses `DEMO_MAX_VISITORS` on configured deployments.

# Daily drill

A phone-first speaking drill at `/app/interview/drill`, linked from the top of the Interview tab. Built
for one problem: a candidate who knows their material but is not articulate when answering. Duolingo
shaped: one lesson a day, a path of stages, XP, a streak, levels.

## The lesson

Four stages, in order, each one answer shape (`lib/drill/stages.ts`):

| Stage | Trains | Target | Questions a day | Checks |
|---|---|---|---|---|
| Headline | one sentence, then stop | 3–12 s | 4 | headline, short, land |
| Probe | short direct follow-up answers | 20–40 s | 3 | headline, count, overlap, land |
| Story | the user's stories, result first, right numbers | 60–90 s | 2 | result, count, facts, land |
| Scenario | structured thinking on a customer problem | 60–90 s | 1 | headline, count, risk, land |

Per question: speak (`lib/drill/dictation.ts`: browser dictation, restarted after phone pauses; Done waits up to 1.5 s for the recognizer's last words before checking; or type) → one model call
checks the transcript (`lib/drill/check.ts`) → score 1–5, the stage's checks, **one fix**, a
restructured version from the user's own words (dropped if it states a quantity they didn't say: `lib/drill/quantities.ts` compares values, so 10k = ten thousand but not 10 million, and catches spelled-out numbers except counts like "two reasons") →
"Try again with the fix" or "Continue". When every question of a stage has an answer, the stage
feedback (`lib/drill/review.ts`) shows: rules (average of best tries, redos that improved, most-missed
check) plus one model call for what went well / the pattern / the focus for the next stage. Saved, so
asked once per stage per day; falls back to rules only.

## Questions

The user's own questions tagged `drill:<stage>` (`interview_custom_questions.tag`, with their model
answer from `interview_model_answers`) replace that stage's starters
(`data/interview/drill-starters.json`, generic on purpose). Agents add them with MCP
`add_custom_question` + `set_model_answer`. Lesson order (`lib/drill/plan.ts`): today's answered
questions stay; the rest are never-asked first, then lowest latest score, then longest ago - using
answers before today only, so it is stable through the day. Questions answered today stay in the lesson even if the pool changed since (a first own question replaces the starters); a gone question is rebuilt from its answer's snapshot and can still be retried.

A lesson is one local day. The page reloads the lesson when it comes back on a new day, and a question left open overnight refuses to check (keeping the draft) and offers today's lesson, so an answer is never filed under yesterday.

## Progress (`lib/drill/progress.ts`)

XP = 2 per point of score, +5 when a redo beats the previous try, +10 per completed stage; daily goal
100 XP. Streak = consecutive days with an answer, alive until the end of the day after. Level per stage
from all-time stage XP (thresholds 40/120/250/450/700). "Mastered" = latest score 4+.

## Data

Migration 0032: `interview_drill_attempts` (one row per checked answer, `day` = the browser's local
date, bounded to ±36 h of the server by `acceptDay`) and `interview_drill_reviews` (one per user, day,
stage). Owner-only RLS. Service `lib/services/drill.ts`, repo `lib/repos/drill.ts`, actions
`app/app/interview/drill/actions.ts`. Model calls go through `aiWrite` (tasks `drill-check`,
`drill-review`, canned in the demo) and log estimated tokens under modules `drill-check` / `drill-review`.

Not built: audio (tone, pace beyond words per minute), MCP read-back of drill attempts, editing a
question's stage in the app (only via the tag), reminders.

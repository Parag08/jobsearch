# Browser end-to-end tests

From the repo root with Node.js 22:

```sh
npm ci
npx playwright install chromium       # on a fresh Linux runner: add --with-deps
npm run test:e2e
npx playwright show-report
```

Playwright builds Next.js once and runs separate processes at `localhost:3100` and `localhost:3101` to check revisits across instances. Set `E2E_PORT` to move both ports (the second is one higher); stop other Next.js processes in the same checkout first because they share the build directory. The suite enters through `/demo`, not the shared local sample workspace. Each test has a fresh browser context and a separate copy of Maya's fictional data. Tests drive the real UI, Next.js server actions and downloads, with the app's in-memory demo database and built-in deterministic AI replies. The test processes use placeholder Supabase settings and a shared test-only signing key for demo cookies; no external service credentials are needed.

Run a file or filter by behavior with `npm run test:e2e -- e2e/interview.spec.ts` or `npm run test:e2e -- -g "Today"`; add `--headed` to see Chromium. CI uploads the HTML report, including screenshots, videos and traces for unexpected failures. The known transcript regression also attaches its screenshot. Add tests by following the screen's primary action through to a visible result, and check reload or a connected screen for persisted writes. Do not share a demo session or make tests depend on execution order.

Interview navigation regressions retain interim dictation through Back/resume in both rooms. Legacy coverage creates a pre-role shared company mock, adds a second job, and verifies its draft stays readable without unsafe Resume/Try again, including after both jobs close. An older prepared role-question mock resumes its exact recorded job, transcript and draft, rejects a mismatched job, and retains a readable draft after closure. Full-room helpers wait for the joined session URL before advancing the fake clock: the preparation page also has a Your answer field.

The [interim draft regression](../e2e/interview-interim-draft.spec.ts) checks that Pause & leave → Resume restores the exact draft in the same full or single-question room on desktop and phone, both with and without a finalized speech result.

## Screen map

| Screen | What it is for | Browser check |
|---|---|---|
| Landing `/` | Explain JobSearch and offer entry to sign-in or the demo | Verify the Google sign-in button; enter and leave the demo, then verify its session is cleared. |
| Sign-in `/signin` | Start a personal workspace through Google | Check that the Google sign-in button is enabled without starting OAuth. |
| Architecture `/architecture` | Explore how the app's layers and workflows fit together | Select Tailor the CV, advance its step, and return to the whole system. |
| Not found | Recover from an invalid link or missing record | Follow the recovery links from an unknown route and a missing application. |
| Overview `/app/home` | See the next recommended task, progress, streaks and market evidence | Check the Open link's accessible name starts with its visible label. Switch Progress and Insights, then follow the Pipeline shortcut. |
| Pipeline `/app` | Track jobs by stage | Paste a job; verify its stage and that closed and applied jobs land in the right groups. |
| Application `/app/applications/[id]` | Manage pipeline records and prepare safe kits for picked roles | Save a next step and close a record; reopen a freshly saved kit in a different server process and verify another demo visitor cannot open it. Download PII-free content, request a letter or a limited portal answer, confirm manual submission with reviewed or different materials, and verify a frozen version survives closing. |
| Today `/app/watchlist` | Rank and triage sourced roles | Check Today is the first desktop tab after the JobSearch wordmark (Overview), opens the shortlist, and is marked current until returning to Overview. Verify the old bookmark still works. Persist and reverse Pick role, Later and Dismiss; check the Pick role accessible name starts with its visible label; change the daily maximum and prepare a kit only after picking. |
| Companies `/app/companies` and `/app/companies/[id]` | Manage targets, job boards and shared public research | Validate target details, remove and restore a target, replace a board, and explicitly request research. |
| Company list import `/app/companies/import` | Map and review CSV or XLSX rows before adding targets | Fix or skip CSV rows, map a visible XLSX worksheet on mobile, link an existing company, recover from a stale review without a partial write, and undo only imported targets. Dismiss Last import without a reload flash, sync open tabs, and keep actions below the list without dismissing the next import. |
| Network `/app/network` | Manage contacts, conversations and follow-ups | Add a contact, log a conversation, verify the follow-up and history, and check visitor isolation. |
| Role insights `/app?view=insights` | Find recurring requirements and compare them with existing evidence | Open from Pipeline and check the loading indicator. Filter by title, clear the filter, and verify that an excluded safe kit stays excluded while its separately pasted posting appears in the summary after reload. |
| Experience `/app/bank` | Maintain the evidence bank used for CVs and interviews | Add, edit, reload and delete a quantified point. |
| Interview `/app/interview` | Prepare for a company, practise questions and cases, and review feedback | Start or resume General practice, a role interview, or a single question directly, without entering Options or Notes. Verify role resume rejects a session from another application, and on a touch phone starting a fresh quick mock preserves the original session link, transcript and draft. Choose a company and explicitly select a role when there are multiple applications. Search and filter questions, keep written drafts and the model answer separate, and rebuild a stale role-play. Protect dirty answers on navigation and return from mobile detail to the list. Practise a custom question, open Technical, finish a case and check its score on the case list, verify company-scoped history and exact report links, and download ratings. |
| Interview room `/app/interview` | Pause and resume a running mock | [Pause & leave regression](../e2e/interview-pause-leave.spec.ts): press twice before the landing response in full mocks on desktop and phone and in single-question mocks on phone. Verify Resume reopens the same session and draft. Verify browser Back after leaving a full mock also restores the exact draft. |
| Settings `/app/settings` | Configure Job search, Goals & follow-ups, Interview, CV & evidence, Assistant, and Advanced preferences from the far-right gear | Verify the 44px gear, six sections, Appearance picker, section search (clean and with unsaved changes), unsaved-change guard and Back protection, offline retry, multi-section save/reset isolation, Interview pause validation, CV export + verified-claim attestation + layout tuning jump, Assistant demo setup and mobile touch targets, and `/app/agent` + `/app/settings/sourcing` + signed-out redirects. |
| Workspace page titles | Orient visitors without repeating navigation | Check the main heading is unique and the navigation label isn't repeated in an eyebrow. |
| Mobile workspace navigation | Reach the same screens on small displays | Check the menu starts with Overview, Today, and Pipeline. Tap Today, check that the menu closes and identifies Today as current when reopened, continue to Pipeline, and dismiss the menu with Escape. |

## Limits

The suite does not exercise live Google OAuth, Supabase persistence or RLS, authenticated MCP key lifecycle, actual job-board refresh, live AI providers, or microphone/audio. Those need a separate test workspace and credentials; never test writes against the owner's workspace. Chromium covers desktop and an emulated phone viewport, not other browser engines. The architecture test drives the controls, not WebGL rendering fidelity.

[Known transcript regression](https://github.com/Parag08/jobsearch/pull/32): hiding and reopening a finished full-mock transcript resets the visible rating even though the backend persisted it. Only that assertion is marked as expected to fail. The separate download and report re-open test still checks persistence. Remove the expected-failure annotation when the regression is fixed.

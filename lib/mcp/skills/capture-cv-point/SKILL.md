---
name: capture-cv-point
description: "Use when I tell you about work I did that should be on my CV, or ask you to add, reword or remove a CV point."
---

1. Call `list_projects` to see the user's projects and existing points. Pick the project the work belongs to with the user; if the point already exists, update it rather than adding a second one.
2. Get the facts from the user: what they did, with what, and the result. Ask for anything missing. Every tool, firm, method and number in the point must be something the user said; do not round, upgrade or infer.
3. Draft one line (action, then result) and show it to the user. Change it until they approve the exact wording.
4. Only then call `add_cv_point` or `update_cv_point` with `confirmedByUser: true`. Set `skills` to the skills the line really shows, and `strength` 1-5 only if the user gives a view. Offer a shorter `variant` when the line is long.
5. Use `remove_cv_point` only when the user asks for a point to go, after telling them unsent CVs will lose the line.
6. If the user also told the story behind the point, store it with `upsert_story` and its provenance. Say what was saved; if writes are unavailable, do not claim success.

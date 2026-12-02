import { appLink, expect, test } from "./demo";

test("first visit starts general practice in one click and refresh resumes the same room", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  const start = page.getByRole("region", { name: "Start practice" });
  await expect(start.getByRole("heading", { name: "General practice" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Preparing for" })).toHaveCount(0);
  await start.getByRole("link", { name: "Start interview", exact: true }).click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const session = new URL(page.url()).searchParams.get("session");
  expect(session).toBeTruthy();
  await answer.fill("My unfinished introduction, kept for later.");
  // Reload immediately: do not give a delayed storage timer time to run.
  await page.reload();
  await expect(answer).toHaveValue("My unfinished introduction, kept for later.");
  expect(new URL(page.url()).searchParams.get("session")).toBe(session);
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await expect(start.getByRole("link", { name: "Resume interview", exact: true })).toBeVisible();
  await start.getByRole("link", { name: "Start fresh", exact: true }).click();
  await expect(answer).toHaveValue("");
  expect(new URL(page.url()).searchParams.get("session")).not.toBe(session);
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.getByText("Paused sessions (2)", { exact: true }).click();
  const old = page.locator(`a[href*="session=${session}"]`).filter({ hasText: "Resume full interview" });
  await old.click();
  await expect(answer).toHaveValue("My unfinished introduction, kept for later.");
});

test("each listed role starts directly with the exact application context", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  const roles = page.getByRole("region", { name: "Your interviews" });
  const row = roles.getByRole("article").filter({ hasText: "Kestrel AI" }).first();
  const start = row.getByRole("link", { name: /^Start / });
  const applicationId = new URL((await start.getAttribute("href"))!, "https://example.test").searchParams.get("application");
  await start.click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("application")).toBe(applicationId);
  await expect(page.locator("[data-interview-room]")).toContainText("Kestrel AI");
});

test("shared company questions launch and resume for an explicit role when two jobs share a company", async ({ demo: page }) => {
  await page.goto("/app/watchlist");
  await page.getByRole("button", { name: "Pick role Product Manager, Growth", exact: true }).click();
  await page.getByRole("button", { name: "Prepare 1 kit", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/applications\//);
  await page.goto("/app/interview?view=prepare&prep=orchard-commerce");
  const application = await page.getByRole("combobox", { name: "Role", exact: true }).getByRole("option", { name: "Strategy and Growth Manager", exact: true }).getAttribute("value");
  expect(application).toBeTruthy();
  const question = "company:orchard-commerce:role";
  await page.goto(`/app/interview?${new URLSearchParams({ application: application!, q: question, mock: "1", launch: "start" })}`);
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  await answer.fill("The exact role and its shared question stay together.");
  const session = new URL(page.url()).searchParams.get("session");
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true }).click();
  await expect(answer).toHaveValue("The exact role and its shared question stay together.");
  const resumed = new URL(page.url());
  expect(resumed.searchParams.get("application")).toBe(application);
  expect(resumed.searchParams.get("q")).toBe(question);
  expect(resumed.searchParams.get("session")).toBe(session);
});

test("question title and Practise launch directly; Resume keeps question type and unsent draft", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  const questions = page.getByRole("complementary", { name: "Questions" });
  const practise = questions.getByRole("link", { name: /^Practise / }).first();
  const questionId = new URL((await practise.getAttribute("href"))!, "https://example.test").searchParams.get("q");
  await practise.click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const session = new URL(page.url()).searchParams.get("session");
  await answer.fill("An unfinished single-question answer.");
  await page.reload();
  await expect(answer).toHaveValue("An unfinished single-question answer.");
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true }).click();
  await expect(answer).toHaveValue("An unfinished single-question answer.");
  const resumed = new URL(page.url());
  expect(resumed.searchParams.get("session")).toBe(session);
  expect(resumed.searchParams.get("mock")).toBe("1");
  expect(resumed.searchParams.get("full")).toBeNull();
  expect(resumed.searchParams.get("q")).toBe(questionId);
});

test("ending a short mock does not replace an older paused interview", async ({ demo: page }) => {
  await page.goto("/app/interview");
  await page.getByRole("link", { name: "Start interview", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  const pausedId = new URL(page.url()).searchParams.get("session");
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.getByRole("complementary", { name: "Questions" }).getByRole("link", { name: /^Practise / }).first().click();
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("Just a start.");
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  await expect(page.getByText(/There wasn't enough said to give feedback/)).toBeVisible();
  await page.getByRole("button", { name: "Back to Interview", exact: true }).click();
  const resume = page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true });
  await expect(resume).toHaveAttribute("href", new RegExp(`session=${pausedId}`));
});

test("starting from an old report replaces its URL with the new resumable interview", async ({ demo: page }) => {
  await page.goto("/app/interview");
  await page.getByRole("link", { name: "Start interview", exact: true }).click();
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("I led an onboarding pilot after interviewing customers about the hand-offs. I chose a shared queue with support and tracked how quickly customers received help through the new process.");
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  await expect(page.getByRole("link", { name: "Retry focus question" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Interview", exact: true }).click();
  await page.getByRole("link", { name: "Past sessions", exact: true }).click();
  await page.getByRole("link", { name: "Review session", exact: true }).click();
  await page.getByRole("button", { name: "Start a new interview", exact: true }).click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  await answer.fill("A fresh interview, not the old report.");
  expect(new URL(page.url()).searchParams.get("report")).toBeNull();
  await page.reload();
  await expect(answer).toHaveValue("A fresh interview, not the old report.");
});

test("optional Notes keep independent drafts and save before one-click practice", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  const notes = page.getByRole("link", { name: /^Notes for / }).first();
  await notes.click();
  const dialog = page.getByRole("dialog", { name: "Question notes", exact: true });
  const answer = dialog.getByRole("textbox", { name: "Your answer", exact: true });
  await answer.fill("I led a fictional onboarding pilot with customer interviews.");
  await dialog.getByRole("tab", { name: "STAR", exact: true }).click();
  await dialog.getByRole("textbox", { name: /^Situation/ }).fill("The onboarding hand-offs were confusing.");
  await dialog.getByRole("tab", { name: "Freeform", exact: true }).click();
  await expect(answer).toHaveValue("I led a fictional onboarding pilot with customer interviews.");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  const guard = page.getByRole("dialog", { name: "Save your changes?", exact: true });
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(answer).toHaveValue("I led a fictional onboarding pilot with customer interviews.");
  await dialog.getByRole("button", { name: "Practise question", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await notes.click();
  await expect(answer).toHaveValue("I led a fictional onboarding pilot with customer interviews.");
  await dialog.getByRole("tab", { name: "STAR", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: /^Situation/ })).toHaveValue("The onboarding hand-offs were confusing.");
});

test("Options are inline, quiet by default, and never request microphone permission", async ({ demo: page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "__micCalls", { value: 0, writable: true });
    const win = window as unknown as { __micCalls: number };
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { win.__micCalls++; throw new Error("Microphone must be explicit"); };
  });
  await page.goto("/app/interview");
  await page.getByRole("button", { name: "Options", exact: true }).click();
  const options = page.getByRole("region", { name: "Interview options" });
  await expect(options.getByRole("combobox", { name: "Your answers" })).toHaveValue("type");
  await expect(options.getByRole("combobox", { name: "Interviewer style" })).toHaveValue("neutral");
  await expect(options.getByRole("checkbox", { name: "Interviewer speaks" })).not.toBeChecked();
  await options.getByRole("combobox", { name: "Interviewer style" }).selectOption("friendly");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Start interview", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __micCalls: number }).__micCalls)).toBe(0);
});

for (const width of [320, 390, 768]) test(`direct practice and Notes fit a ${width}px viewport`, async ({ demo: page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Interview", exact: true }).click();
  const start = page.getByRole("link", { name: "Start interview", exact: true });
  await expect(start).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("link", { name: /^Notes for / }).first().click();
  await expect(page.getByRole("dialog", { name: "Question notes", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

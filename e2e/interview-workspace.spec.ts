import type { Page } from "@playwright/test";
import { appLink, expect, test } from "./demo";

async function preparation(page: Page) {
  await appLink(page, "Interview").click();
  await page.getByRole("combobox", { name: "Preparing for" }).selectOption("general");
}

function questionLinks(page: Page) {
  return page.getByRole("complementary", { name: "Questions" }).getByRole("link").filter({ has: page.locator("span[title]") });
}

async function fullRoom(page: Page) {
  await page.getByRole("link", { name: /^(Start mock interview|Resume interview)$/ }).click();
  const setup = page.getByRole("dialog", { name: "Mock setup" });
  await setup.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await setup.getByRole("button", { name: /^(Start interview|Resume interview)$/ }).click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Question material" })).toBeHidden();
}

test("question search, independent drafts and dirty-navigation recovery", async ({ demo: page }) => {
  await preparation(page);
  const links = questionLinks(page);
  await links.nth(0).click();
  const notes = "I interviewed customers and owned the rollout decision.";
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(page.getByRole("button", { name: "Save answer" })).toBeDisabled();
  await answer.fill(notes);
  await page.getByRole("tab", { name: "STAR", exact: true }).click();
  await page.getByRole("textbox", { name: /^Situation/ }).fill("The onboarding flow lost new customers.");
  await page.getByRole("tab", { name: "Freeform" }).click();
  await expect(answer).toHaveValue(notes);
  await page.getByRole("button", { name: "Model answer", exact: true }).click();
  await expect(answer).toBeHidden();
  await page.getByRole("button", { name: "Your answer", exact: true }).click();
  await expect(answer).toHaveValue(notes);

  await links.nth(1).click();
  const guard = page.getByRole("dialog", { name: "Save your changes?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(answer).toHaveValue(notes);
  await links.nth(1).click();
  await guard.getByRole("button", { name: "Save & continue" }).click();
  await expect(guard).toBeHidden();
  await expect(answer).not.toHaveValue(notes);
  await links.nth(0).click();
  await expect(answer).toHaveValue(notes);
  await page.getByRole("tab", { name: "STAR", exact: true }).click();
  await expect(page.getByRole("textbox", { name: /^Situation/ })).toHaveValue("The onboarding flow lost new customers.");
  await page.getByRole("tab", { name: "Freeform" }).click();
  // A mode switch also counts as an edit, so save before testing the filter.
  const save = page.getByRole("button", { name: "Save answer" });
  if (await save.isEnabled()) await save.click();
  await page.getByRole("button", { name: "With notes", exact: true }).click();
  await expect(links.nth(0)).toContainText("Notes written");
  await page.getByRole("searchbox", { name: "Find a question" }).fill("no-question-matches-this-search");
  await expect(page.getByText("No matching questions.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(links.nth(0)).toBeVisible();
  await answer.fill("These edits should be discarded.");
  // An intentionally cancelled traversal never emits the load event goBack waits for.
  await page.evaluate(() => history.back());
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(answer).toHaveValue("These edits should be discarded.");
  await links.nth(1).click();
  await guard.getByRole("button", { name: "Discard edits" }).click();
  await links.nth(0).click();
  await expect(answer).toHaveValue(notes);
});

test("Back protects an answer without the Navigation API", async ({ demo: page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined }));
  await page.reload();
  await preparation(page);
  const links = questionLinks(page);
  await links.nth(0).click();
  const first = page.url();
  await links.nth(1).click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await answer.fill("Keep these notes when I press the browser Back button.");
  await page.evaluate(() => history.back());
  const guard = page.getByRole("dialog", { name: "Save your changes?" });
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(answer).toHaveValue("Keep these notes when I press the browser Back button.");
  await page.evaluate(() => history.back());
  await guard.getByRole("button", { name: "Discard edits" }).click();
  await expect(page).toHaveURL(first);
});

test("mobile questions use list then detail without horizontal overflow", async ({ demo: page }, testInfo) => {
  await preparation(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const questions = page.getByRole("complementary", { name: "Questions" });
  await expect(questions).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeHidden();
  await questionLinks(page).nth(0).click();
  await expect(questions).toBeHidden();
  await expect(page.getByRole("button", { name: "Your answer", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const screenshot = testInfo.outputPath("interview-mobile-detail.png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await testInfo.attach("mobile question detail", { path: screenshot, contentType: "image/png" });
  await page.getByRole("link", { name: /Back to questions/ }).click();
  await expect(questions).toBeVisible();
});

test("full rooms save unfinished answers, resume and recover a failed send", async ({ demo: page }, testInfo) => {
  await preparation(page);
  await fullRoom(page);
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  const draft = "I interviewed twelve customers, compared their setup problems, and chose a smaller pilot. I owned the decision and measured completion each week.";
  await answer.fill(draft);
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("dialog", { name: "Leave this session?" }).getByRole("button", { name: "Save & leave" }).click();
  await fullRoom(page);
  await expect(answer).toHaveValue(draft);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator("canvas")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("interview-room.png"), fullPage: true });
  let blocked = false;
  await page.route("**/app/interview?**", async (route) => {
    if (!blocked && route.request().method() === "POST") { blocked = true; await route.abort("failed"); }
    else await route.continue();
  });
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry answer" })).toBeVisible();
  await expect(answer).toHaveValue(draft);
  await page.getByRole("button", { name: "Retry answer" }).click();
  await expect(answer).toHaveValue("");
  await page.getByRole("button", { name: "Show transcript" }).click();
  await expect(page.getByRole("list", { name: "Transcript" }).getByText(draft, { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("dialog", { name: "Leave this session?" }).getByRole("button", { name: "Discard session" }).click();
  await page.getByRole("dialog", { name: "Discard session?" }).getByRole("button", { name: "Discard session" }).click();
  await expect(page.getByRole("link", { name: "Start mock interview" })).toBeVisible();
});

test("past sessions opens the selected report rather than the newest one", async ({ demo: page }) => {
  await preparation(page);
  const reports: string[] = [];
  const answers = [
    "I owned the customer research for the onboarding pilot. I interviewed twelve customers and compared their setup problems. I chose the smallest change and checked completion rates each week, then shared the result with my team.",
    "I resolved a disagreement over our release plan. I met each engineer to understand the risk, compared two options, and proposed a smaller launch. We tested it with new customers and agreed on a clear rollback decision.",
  ];
  for (const answer of answers) {
    await fullRoom(page);
    await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(answer);
    await page.getByRole("button", { name: "End & review", exact: true }).click();
    await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
    await expect(page.getByRole("link", { name: "Retry focus question" })).toBeVisible();
    await expect(page).toHaveURL(/report=/);
    reports.push(new URL(page.url()).searchParams.get("report")!);
    await page.getByRole("button", { name: "Back to prepare" }).click();
  }
  await page.getByRole("link", { name: "Past sessions", exact: true }).click();
  const review = page.getByRole("link", { name: "Review session", exact: true });
  await expect(review).toHaveCount(2);
  await page.locator(`a[href*="report=${reports[0]}"]`).click();
  await expect(page).toHaveURL(new RegExp(`report=${reports[0]}`));
  await page.getByRole("button", { name: "Show transcript" }).click();
  const transcript = page.getByRole("list", { name: "Transcript" });
  await expect(transcript.getByText(answers[0], { exact: true })).toBeVisible();
  await expect(transcript.getByText(answers[1], { exact: true })).toHaveCount(0);
});

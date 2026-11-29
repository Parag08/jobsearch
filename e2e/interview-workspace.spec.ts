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

test("a company with two applications requires an explicit role selection", async ({ demo: page }) => {
  await appLink(page, "Today").click();
  await page.getByRole("button", { name: "Pick role Product Manager, Growth", exact: true }).click();
  await page.getByRole("button", { name: "Prepare 1 kit", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/applications\//);
  await appLink(page, "Interview").click();

  const company = page.getByRole("combobox", { name: "Preparing for" });
  await company.selectOption({ label: "Orchard Commerce" });
  const role = page.getByRole("combobox", { name: "Role", exact: true });
  await expect(role).toHaveValue("");
  await expect(page.getByText("Choose a role to see its questions and saved sessions.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Question material" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Start mock interview" })).toBeHidden();

  for (const title of ["Strategy and Growth Manager", "Product Manager, Growth"]) {
    await role.selectOption({ label: title });
    await expect(role.locator("option:checked")).toHaveText(title);
    await expect(page).toHaveURL(/[?&]application=.+/);
    await expect(page.getByText("Choose a role to see its questions and saved sessions.")).toBeHidden();
    await expect.soft(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(questionLinks(page).first()).toBeVisible();
  }
  await questionLinks(page).filter({ hasText: "Why this role" }).click();
  const otherRolePrompt = await page.getByRole("heading", { name: /Why the .* role at Orchard Commerce/ }).innerText();
  await page.getByRole("link", { name: "Practise question" }).click();
  await page.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await page.getByRole("combobox", { name: "Most follow-up questions" }).selectOption("0");
  await page.getByRole("button", { name: "Start interview", exact: true }).click();
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("I led an onboarding pilot after interviewing customers about the hand-offs. I chose a shared queue with support and tracked how quickly customers received help through the new process.");
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await page.getByRole("button", { name: "Back to prepare" }).click();
  await page.getByRole("combobox", { name: "Role", exact: true }).selectOption({ label: "Strategy and Growth Manager" });
  await page.getByRole("link", { name: "Past sessions", exact: true }).click();
  const history = page.getByRole("region", { name: "Past sessions" });
  await expect(history.getByText(/Shared company practice.*role not recorded/)).toBeVisible();
  await expect(history.getByText(otherRolePrompt, { exact: true })).toHaveCount(0);
  await expect(history.getByText(/Why the .* role at Orchard Commerce/).filter({ visible: true })).toHaveCount(0);
});

test("a searched question keeps written notes separate from its reference and rebuilt role-play", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  await page.getByRole("combobox", { name: "Preparing for" }).selectOption({ label: "Kestrel AI" });
  const search = page.getByRole("searchbox", { name: "Find a question" });
  await search.fill("product decision");
  const links = questionLinks(page);
  await expect(links).toHaveCount(1);
  await expect(links).toContainText("A product you shipped");
  await links.click();
  await expect(page.getByRole("heading", { name: "Tell me about a product decision you made that you are proud of." })).toBeVisible();

  const material = page.getByRole("navigation", { name: "Question material" });
  const open = (name: string) => material.getByRole("button", { name, exact: true }).click();
  const notes = "My notes: I owned the pilot and interviewed customers about the hand-offs.";
  const written = page.getByRole("textbox", { name: "Your answer", exact: true });
  await written.fill(notes);
  await page.getByRole("button", { name: "Save answer", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  await open("Model answer");
  await expect(page.getByText("Prepared by your agent from your evidence")).toBeVisible();
  await expect(page.getByRole("blockquote", { name: "Model answer" })).toContainText("At Quillpay refunds took nine days");
  await open("Role-play");
  await expect(page.getByText("Example exchange · not a live interview")).toBeVisible();
  await page.getByRole("button", { name: "Build the role-play" }).click();
  const exchange = page.getByRole("list", { name: "Role-play" });
  await expect(exchange.getByText(/At Quillpay refunds took nine days/)).toBeVisible();

  await open("Model answer");
  const revised = "I piloted a shared queue with the support team. I reviewed the customer hand-offs each week.";
  await page.getByRole("button", { name: "Edit model answer" }).click();
  await page.getByRole("textbox", { name: "Model answer", exact: true }).fill(revised);
  await page.getByRole("button", { name: "Save model answer" }).click();
  await expect(page.getByText("Written by you", { exact: true })).toBeVisible();
  await expect(page.getByRole("blockquote", { name: "Model answer" })).toHaveText(revised);

  await open("Role-play");
  const stale = page.getByText("Your model answer has changed since this was built. Rebuild to match it.");
  await expect(stale).toBeVisible();
  await expect(exchange.getByText(/At Quillpay refunds took nine days/)).toBeVisible();
  await page.getByRole("button", { name: "Rebuild", exact: true }).click();
  await expect(stale).toBeHidden();
  await expect(exchange.getByText("I piloted a shared queue with the support team.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(written).toHaveValue(notes);
  await open("Role-play");
  await expect(exchange.getByText("I piloted a shared queue with the support team.", { exact: true })).toBeVisible();
});

test("past sessions keeps a company's question practice out of other preparation contexts", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  const company = page.getByRole("combobox", { name: "Preparing for" });
  await company.selectOption({ label: "Kestrel AI" });
  await questionLinks(page).filter({ hasText: "Your background" }).click();
  const prompt = "Walk me through your background.";
  await expect(page.getByRole("heading", { name: prompt, exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Practise question" }).click();
  await page.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await page.getByRole("combobox", { name: "Most follow-up questions" }).selectOption("0");
  await page.getByRole("button", { name: "Start interview", exact: true }).click();
  const response = "I moved from operations to product after leading a customer research pilot. I mapped the team's hand-offs and tracked how quickly customers received help.";
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(response);
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await page.getByRole("button", { name: "Back to prepare" }).click();

  const past = page.getByRole("link", { name: "Past sessions", exact: true });
  const history = page.getByRole("region", { name: "Past sessions" });
  await past.click();
  const session = history.getByRole("article").filter({ hasText: prompt });
  await expect(session).toHaveCount(1);
  await session.getByText("Review question", { exact: true }).click();
  await session.getByText("Transcript", { exact: true }).click();
  await expect(session.getByText(response, { exact: false })).toBeVisible();

  for (const label of ["Orchard Commerce", "General practice", "Kestrel AI"]) {
    await company.selectOption({ label });
    await expect(past).not.toHaveAttribute("aria-current", "page");
    await past.click();
    await expect(past).toHaveAttribute("aria-current", "page");
    await expect(history).toBeVisible();
    await expect(session).toHaveCount(label === "Kestrel AI" ? 1 : 0);
  }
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

test("hidden answer materials keep visible navigation guards and save both drafts", async ({ demo: page }) => {
  await preparation(page);
  await page.getByRole("combobox", { name: "Preparing for" }).selectOption("kestrel-ai");
  const links = questionLinks(page);
  await links.nth(0).click();
  await page.getByRole("button", { name: "Model answer", exact: true }).click();
  await page.getByRole("button", { name: "Edit model answer", exact: true }).click();
  const model = "My revised model answer uses a different real example and no invented numbers.";
  await page.getByRole("textbox", { name: "Model answer", exact: true }).fill(model);
  await links.nth(1).click();
  const guard = page.getByRole("dialog", { name: "Save your changes?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Your answer", exact: true }).click();
  const notes = "My personal answer stays separate from the reference example.";
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(notes);
  await page.getByRole("button", { name: "Role-play", exact: true }).click();
  await links.nth(1).click();
  await expect(guard).toBeVisible();
  await page.route("**/app/interview**", async (route) => {
    if (route.request().method() === "POST") await route.abort("failed");
    else await route.continue();
  });
  await guard.getByRole("button", { name: "Save & continue" }).click();
  await expect(guard.getByRole("alert")).toContainText("Could not save all changes");
  await page.unroute("**/app/interview**");
  await guard.getByRole("button", { name: "Save & continue" }).click();
  await expect(guard).toHaveCount(0);
  await links.nth(0).click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toHaveValue(notes);
  await page.getByRole("button", { name: "Model answer", exact: true }).click();
  await expect(page.getByRole("blockquote", { name: "Model answer" })).toContainText(model);
});

test("discarding mobile notes also resets a question that stays mounted", async ({ demo: page }) => {
  await preparation(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await questionLinks(page).nth(0).click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  const saved = await answer.inputValue();
  await answer.fill("These discarded notes must not reappear as saved.");
  await page.getByRole("link", { name: /Back to questions/ }).click();
  await page.getByRole("dialog", { name: "Save your changes?" }).getByRole("button", { name: "Discard edits" }).click();
  await questionLinks(page).nth(0).click();
  await expect(answer).toHaveValue(saved);
  await expect(page.getByRole("button", { name: "Save answer", exact: true })).toBeDisabled();
});

for (const full of [false, true]) {
  test(`typed corrections replace interim speech in ${full ? "full" : "single-question"} rooms`, async ({ demo: page }) => {
    await page.addInitScript(() => {
      (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = class {
        onresult: ((event: unknown) => void) | null = null;
        constructor() {
          window.addEventListener("test-speech", (e) => this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: (e as CustomEvent<string>).detail }, isFinal: false }] }));
        }
        start() {}
        stop() {}
        abort() {}
      };
    });
    await page.reload();
    await preparation(page);
    if (full) await fullRoom(page);
    else {
      await questionLinks(page).nth(0).click();
      await page.getByRole("link", { name: "Practise question" }).click();
      const setup = page.getByRole("dialog", { name: "Practise question" });
      await setup.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
      await setup.getByRole("button", { name: "Start interview", exact: true }).click();
    }
    await page.getByRole("button", { name: "Voice", exact: true }).click();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-speech", { detail: "the incorrect original words" })));
    const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
    await expect(answer).toHaveValue("the incorrect original words");
    const corrected = "I corrected the transcription before sending my answer.";
    await answer.fill(corrected);
    await expect(answer).toHaveValue(corrected);
    await page.getByRole("button", { name: "Send answer", exact: true }).click();
    await page.getByRole("button", { name: "Show transcript", exact: true }).click();
    await expect(page.getByRole("list", { name: "Transcript" }).getByText(corrected, { exact: true })).toBeVisible();
  });
}

test("an ended short question mock stays finished when reopened", async ({ demo: page }) => {
  await preparation(page);
  await questionLinks(page).nth(0).click();
  const start = async () => {
    await page.getByRole("link", { name: "Practise question" }).click();
  };
  await start();
  await page.getByRole("dialog", { name: "Practise question" }).getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await page.getByRole("button", { name: "Start interview", exact: true }).click();
  const short = "I only started this thought.";
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(short);
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  const notice = page.getByText(/There wasn't enough said to give feedback/);
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Back to prepare", exact: true }).click();
  await start();
  await page.getByRole("button", { name: "Resume interview", exact: true }).click();
  await expect(notice).toBeVisible();
  await expect(page.getByRole("button", { name: "Send answer", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Show transcript", exact: true }).click();
  await expect(page.getByRole("list", { name: "Transcript" }).getByText(short, { exact: true })).toBeVisible();
});

test("a job-plan bank topic reopens that exact general-practice question", async ({ demo: page }) => {
  await preparation(page);
  await page.getByRole("combobox", { name: "Preparing for" }).selectOption({ label: "Orchard Commerce" });
  await fullRoom(page);
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("I mapped the customer hand-offs with the team and interviewed the people managing each queue. We piloted a shared process and checked the outstanding cases every week before deciding whether to expand it.");
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  await page.locator("summary").filter({ hasText: "The path the interview took" }).click();
  const bankTopic = page.locator('details a[href*="prep=general"]').first();
  const prompt = (await bankTopic.innerText()).trim();
  const href = await bankTopic.getAttribute("href");
  await bankTopic.click();
  await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await expect(page.getByRole("combobox", { name: "Preparing for" })).toHaveValue("general");
  await expect(page.getByRole("heading", { name: prompt, exact: true })).toBeVisible();
});

test("switching to Type during spoken playback cannot restart the microphone", async ({ demo: page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { SpeechRecognition: unknown; micStarts: number; finishSpeech?: () => void };
    w.micStarts = 0;
    w.SpeechRecognition = class { start() { w.micStarts += 1; } stop() {} };
    Object.defineProperty(window, "speechSynthesis", { value: {
      cancel() {},
      getVoices() { return []; },
      speak(u: SpeechSynthesisUtterance) {
        u.onstart?.(new Event("start") as SpeechSynthesisEvent);
        w.finishSpeech = () => u.onend?.(new Event("end") as SpeechSynthesisEvent);
      },
    } });
  });
  await page.route("**/api/tts", (route) => route.fulfill({ status: 501, body: "" }));
  await page.reload();
  await preparation(page);
  await page.getByRole("link", { name: "Start mock interview", exact: true }).click();
  const setup = page.getByRole("dialog", { name: "Mock setup" });
  await setup.getByRole("combobox", { name: /Your answers/ }).selectOption("voice");
  await setup.getByRole("button", { name: "Start interview", exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { finishSpeech?: unknown }).finishSpeech)).toBe("function");
  const corrected = "I am typing my own answer while the interviewer finishes speaking.";
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(corrected);
  await page.evaluate(async () => {
    (window as unknown as { finishSpeech: () => void }).finishSpeech();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.getByRole("button", { name: "Type", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => (window as unknown as { micStarts: number }).micStarts)).toBe(0);
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toHaveValue(corrected);
});

test("a stale application bookmark uses the role resolved by the preparation page", async ({ demo: page }) => {
  await page.goto("/app/interview?prep=orchard-commerce&application=closed-role&q=company:orchard-commerce:role&mock=1");
  const setup = page.getByRole("dialog", { name: "Practise question" });
  await setup.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await setup.getByRole("button", { name: "Start interview", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  await expect(page.getByText("Unknown question.", { exact: true })).toHaveCount(0);
});

test("past sessions shows a date and a single score denominator for both mock types", async ({ demo: page }) => {
  await appLink(page, "Interview").click();
  await page.getByRole("combobox", { name: "Preparing for" }).selectOption({ label: "Kestrel AI" });
  const answer = "I led an onboarding pilot after interviewing customers about the hand-offs. I worked with support to test a shared queue and tracked how quickly customers received help.";

  await fullRoom(page);
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(answer);
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  await expect(page.getByRole("link", { name: "Retry focus question" })).toBeVisible();
  await page.getByRole("button", { name: "Back to prepare" }).click();

  await questionLinks(page).filter({ hasText: "Your background" }).click();
  await page.getByRole("link", { name: "Practise question" }).click();
  await page.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await page.getByRole("combobox", { name: "Most follow-up questions" }).selectOption("0");
  await page.getByRole("button", { name: "Start interview", exact: true }).click();
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(answer);
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await page.getByRole("button", { name: "Back to prepare" }).click();

  await page.getByRole("link", { name: "Past sessions", exact: true }).click();
  const history = page.getByRole("region", { name: "Past sessions" });
  for (const kind of ["Full mock", "Single question"]) {
    const row = history.getByRole("article").filter({ hasText: kind });
    await expect(row).toHaveCount(1);
    await expect.soft(row.getByText(/\b\d{4}-\d{2}-\d{2}\b/), `${kind} shows its session date`).toBeVisible();
    const score = row.getByText(/^\d+(?:\.\d+)?\s*\/\s*5\b/).filter({ visible: true });
    await expect.soft(score, `${kind} shows one score out of five`).toHaveText(/^\d+(?:\.\d+)?\s*\/\s*5(?: · Review)?$/);
  }
});

test("a saved full mock report restores the live elapsed time and filler feedback", async ({ demo: page }) => {
  await page.clock.install();
  await preparation(page);
  await fullRoom(page);
  await page.clock.fastForward(21_000);

  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(
    "Um, I led an onboarding pilot after interviewing customers about the hand-offs. Uh, I chose a shared queue and tracked how quickly customers received help.",
  );
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  await expect(page.getByRole("link", { name: "Retry focus question" })).toBeVisible();

  const progress = page.getByText(/^\d+ of \d+ topics · \d+:\d{2}$/);
  const liveProgress = await progress.innerText();
  expect(liveProgress).not.toMatch(/ · 0:00$/);
  const fillers = page.getByText(/^Fillers and delivery/);
  await expect(fillers).toBeVisible();
  const liveSummary = await fillers.innerText();
  await fillers.click();
  const breakdown = page.getByRole("listitem").filter({ hasText: /\d+ in \d+ words.*“um”/ });
  await expect(breakdown).toBeVisible();
  const liveBreakdown = await breakdown.innerText();

  await page.getByRole("button", { name: "Back to prepare" }).click();
  await page.getByRole("link", { name: "Past sessions", exact: true }).click();
  await page.getByRole("link", { name: "Review session", exact: true }).click();
  await expect(page.getByRole("link", { name: "Retry focus question" })).toBeVisible();
  await expect.soft(progress, "reopened report preserves elapsed time").toHaveText(liveProgress);
  await expect(fillers, "reopened report preserves Fillers and delivery").toHaveText(liveSummary, { useInnerText: true });
  await fillers.click();
  await expect(breakdown).toHaveText(liveBreakdown, { useInnerText: true });
});

test("hands-free completion saves the current duration rather than the microphone-start clock", async ({ demo: page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { testMic: { onresult: (event: unknown) => void }; SpeechRecognition: unknown };
    w.SpeechRecognition = class {
      onresult = () => {};
      start() { w.testMic = this; }
      stop() {}
      abort() {}
    };
  });
  await page.reload();
  await appLink(page, "Settings").click();
  await page.getByRole("link", { name: "Advanced", exact: true }).click();
  await page.getByText("Interview controls", { exact: true }).click();
  for (const [name, value] of [["Short-answer threshold", "1"], ["Interrupt long answers after", "50"], ["Microphone quiet level", "0.05"]]) {
    await page.getByRole("spinbutton", { name, exact: true }).fill(value);
  }
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Interview", exact: true }).click();
  for (const [name, value] of [["Pause after a finished answer", "0.3"], ["Pause after an unfinished answer", "0.3"], ["Follow-ups per topic", "0"], ["Follow-ups per interview", "0"]]) {
    await page.getByRole("spinbutton", { name, exact: true }).fill(value);
  }
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();
  await page.clock.install();
  await preparation(page);
  await page.getByRole("link", { name: "Start mock interview", exact: true }).click();
  const setup = page.getByRole("dialog", { name: "Mock setup" });
  await setup.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await setup.getByRole("combobox", { name: /Your answers/ }).selectOption("voice");
  await setup.getByRole("button", { name: "Start interview", exact: true }).click();
  for (let turn = 0; turn < 2; turn++) {
    await expect(page.getByRole("button", { name: "Voice", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { testMic: unknown }).testMic))).toBe(true);
    await page.clock.fastForward(21_000);
    await page.evaluate((index) => {
      const mic = (window as unknown as { testMic: { onresult: (event: unknown) => void } }).testMic;
      mic.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: `In my ${index === 0 ? "first" : "second"} project, I led an onboarding pilot after interviewing customers about the hand-offs. I chose a shared queue with support and tracked how quickly customers received help through the new process.` }], { isFinal: true })] });
    }, turn);
    await page.clock.fastForward(500);
    if (turn === 0) await expect(page.getByText(/^2 of 2 topics/)).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Retry focus question" })).toBeVisible();
  await expect(page.getByText(/^2 of 2 topics · 0:4[2-9]$/)).toBeVisible();
});

test("starting a full mock while changing company cannot open the previous company", async ({ demo: page }) => {
  await page.goto("/app/interview?prep=kestrel-ai");
  const company = page.getByRole("combobox", { name: "Preparing for" });
  const name = { name: "Start mock interview", exact: true };
  const start = page.getByRole("link", name).or(page.getByRole("button", name));
  await expect(company).toHaveValue("kestrel-ai");
  await expect(start).toBeEnabled();

  const orchardPreparation = (url: URL) => url.pathname === "/app/interview" && url.searchParams.get("prep") === "orchard-commerce" && !url.searchParams.has("full");
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route(orchardPreparation, async (route) => {
    await pending;
    await route.continue();
  });

  try {
    const requested = page.waitForRequest((request) => orchardPreparation(new URL(request.url())));
    await company.selectOption({ label: "Orchard Commerce" });
    await requested;
    if (!(await start.isVisible()) || !(await start.isEnabled())) {
      release();
      await expect(company).toHaveValue("orchard-commerce");
    }
    await start.click();
    const setup = page.getByRole("dialog", { name: "Mock setup" });
    await expect(setup, "Mock setup must belong to the selected company").toContainText("Orchard Commerce");
  } finally {
    release();
  }
});

async function beginTimedQuickMock(page: Page, followUps: string) {
  await page.clock.install();
  await page.goto("/app/interview?prep=kestrel-ai");
  await questionLinks(page).filter({ hasText: "Your background" }).click();
  await page.getByRole("link", { name: "Practise question" }).click();
  const setup = page.getByRole("dialog", { name: "Practise question" });
  await setup.getByRole("checkbox", { name: "Interviewer speaks" }).uncheck();
  await setup.getByRole("combobox", { name: "Most follow-up questions" }).selectOption(followUps);
  await setup.getByRole("button", { name: "Start interview", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toBeVisible();
  await page.clock.fastForward(27_000);
  const clock = page.getByText(/^Single-question mock · \d+:\d{2}$/);
  await expect(clock).not.toHaveText("Single-question mock · 0:00");
  return clock;
}

test("saving an unfinished quick mock keeps elapsed time locally without rewriting the server transcript", async ({ demo: page }) => {
  const clock = await beginTimedQuickMock(page, "1");
  const elapsed = await clock.innerText();
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("An unfinished answer I will continue.");
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  const writes: string[] = [];
  const observe = (request: import("@playwright/test").Request) => { if (request.method() === "POST" && request.headers()["next-action"]) writes.push(request.url()); };
  page.on("request", observe);
  await page.getByRole("button", { name: "Save & leave", exact: true }).click();
  await expect(page.getByRole("link", { name: "Practise question" })).toBeVisible();
  page.off("request", observe);
  expect(writes).toEqual([]);
  await page.getByRole("link", { name: "Practise question" }).click();
  await page.getByRole("button", { name: "Resume interview", exact: true }).click();
  await expect(clock).toHaveText(elapsed);
  await expect(page.getByRole("textbox", { name: "Your answer", exact: true })).toHaveValue("An unfinished answer I will continue.");
});

test("ending a scorable quick mock freezes its duration during delayed scoring", async ({ demo: page }) => {
  const clock = await beginTimedQuickMock(page, "1");
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("I led an onboarding pilot after interviewing customers about the hand-offs. I chose a shared queue with support and tracked how quickly customers received help through the new process.");
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  const elapsed = await clock.innerText();
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/app/interview**", async (route) => {
    if (route.request().headers()["next-action"] && route.request().postData()?.includes('"voice":')) await gate;
    await route.continue();
  });
  try {
    const requested = page.waitForRequest((request) => Boolean(request.headers()["next-action"] && request.postData()?.includes('"voice":')));
    await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
    await requested;
    await page.clock.fastForward(20_000);
    await expect(clock).toHaveText(elapsed);
  } finally { release(); }
  await expect(page.getByRole("button", { name: "Back to prepare", exact: true })).toBeVisible();
  await expect(clock).toHaveText(elapsed);
  await expect(page.getByText("Interview over", { exact: true })).toBeVisible();
  await expect(page.getByText("Paused", { exact: true })).toHaveCount(0);
});

test("resuming an ended unscored quick mock restores its elapsed time", async ({ demo: page }) => {
  const clock = await beginTimedQuickMock(page, "1");
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("I only started this thought.");
  await page.getByRole("button", { name: "End & review", exact: true }).click();
  await page.getByRole("dialog", { name: "End & review?" }).getByRole("button", { name: "End & review", exact: true }).click();
  const notice = page.getByText(/There wasn't enough said to give feedback/);
  await expect(notice).toBeVisible();
  const elapsed = await clock.innerText();
  await page.getByRole("button", { name: "Back to prepare", exact: true }).click();
  await page.reload();
  await page.getByRole("link", { name: "Practise question" }).click();
  await page.getByRole("button", { name: "Resume interview", exact: true }).click();
  await expect(notice).toBeVisible();
  await expect(clock, "Resumed quick mock retains the original elapsed time").toHaveText(elapsed);
});

test("history review of a scored quick mock shows its duration", async ({ demo: page }) => {
  const clock = await beginTimedQuickMock(page, "0");
  await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(
    "I moved from operations to product after leading a customer research pilot. I mapped the team's hand-offs and tracked how quickly customers received help.",
  );
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Back to prepare", exact: true })).toBeVisible();
  const elapsed = (await clock.innerText()).split(" · ")[1];
  const [minutes, seconds] = elapsed.split(":").map(Number);
  const duration = new RegExp(`\\b(?:${elapsed}|${minutes * 60 + seconds}\\s*(?:s|sec(?:ond)?s?))\\b`, "i");
  await page.getByRole("button", { name: "Back to prepare", exact: true }).click();
  await page.getByRole("link", { name: "Past sessions", exact: true }).click();
  const history = page.getByRole("region", { name: "Past sessions" });
  const review = history.locator("details").filter({ has: page.getByText("Review question", { exact: true }) });
  await review.getByText("Review question", { exact: true }).click();
  await expect(review, "Reviewed quick mock shows the duration from its live debrief").toContainText(duration, { useInnerText: true });
});

test("a stale question bookmark cannot silently show another question under the missing ID", async ({ demo: page }) => {
  const staleId = "missing-demo-question";
  await page.goto(`/app/interview?prep=general&q=${staleId}`);
  const notice = page.getByText(/question (?:was )?not found|question (?:is )?no longer available|unknown question/i);
  const selected = questionLinks(page).and(page.locator('[aria-current="true"]'));
  await expect.poll(async () => {
    if (await notice.first().isVisible()) return "consistent";
    const requestedId = new URL(page.url()).searchParams.get("q");
    const href = await selected.count() ? await selected.getAttribute("href") : null;
    const shownId = href ? new URL(href, page.url()).searchParams.get("q") : null;
    return shownId && requestedId !== staleId && requestedId === shownId ? "consistent" : { requestedId, shownId };
  }, { message: "A missing question bookmark shows a notice or updates the URL to the displayed question" }).toBe("consistent");
});

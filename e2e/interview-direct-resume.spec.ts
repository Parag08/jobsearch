import { devices, type Locator } from "@playwright/test";
import { appLink, expect, test } from "./demo";

async function elapsedSeconds(clock: Locator) {
  const [minutes, seconds] = (await clock.innerText()).split(" · ")[1].split(":").map(Number);
  return minutes * 60 + seconds;
}

test("a role row resumes its own full interview and rejects a session for a different application", async ({ demo: page }) => {
  await page.clock.install();
  await appLink(page, "Interview").click();
  const roles = page.getByRole("region", { name: "Your interviews" });
  const kestrel = roles.getByRole("article").filter({ hasText: "Kestrel AI · Product Manager, Developer Platform" });
  const start = kestrel.getByRole("link", { name: /^Start Kestrel AI/ });
  const other = roles.getByRole("link", { name: /^Start Atlas Mobility/ });
  const otherApplication = new URL((await other.getAttribute("href"))!, page.url()).searchParams.get("application")!;
  await start.click();

  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  const original = new URL(page.url());
  expect(original.searchParams.get("application")).toBeTruthy();
  expect(original.searchParams.get("application")).not.toBe(otherApplication);
  expect(original.searchParams.get("session")).toBeTruthy();
  const clock = page.getByText(/^\d+ of \d+ topics · \d+:\d{2}$/);
  await page.clock.fastForward(27_000);
  const sent = "I interviewed developers about their setup problems and led a smaller pilot to measure onboarding completion.";
  await answer.fill(sent);
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent answers saved" })).toBeVisible();
  await answer.fill("My notes for the Kestrel interview, not the Atlas interview.");
  const beforePause = await elapsedSeconds(clock);
  expect(beforePause).toBeGreaterThanOrEqual(27);
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();

  const resume = kestrel.getByRole("link", { name: /^Resume Kestrel AI/ });
  await expect(resume).toHaveAttribute("href", `${original.pathname}${original.search}`);
  await page.clock.fastForward(60_000);
  const wrongRole = new URL(original);
  wrongRole.searchParams.set("application", otherApplication);
  await page.goto(wrongRole.href);
  await expect(page.locator("[data-interview-room]").getByRole("alert")).toContainText("That interview belongs to a different practice context.");
  await expect(answer).toHaveCount(0);

  await page.getByRole("button", { name: "Back to Interview", exact: true }).click();
  await resume.click();
  await expect(answer).toHaveValue("My notes for the Kestrel interview, not the Atlas interview.");
  await expect(page).toHaveURL(original.href);
  const resumed = await elapsedSeconds(clock);
  expect(resumed).toBeGreaterThanOrEqual(beforePause);
  expect(resumed).toBeLessThan(beforePause + 30);
  await page.getByRole("button", { name: "Show transcript", exact: true }).click();
  await expect(page.getByRole("list", { name: "Transcript", exact: true }).getByText(sent, { exact: true })).toBeVisible();
});

test.describe("on a touch phone", () => {
  const { viewport, deviceScaleFactor, hasTouch, isMobile, userAgent } = devices["Pixel 7"];
  test.use({ viewport: { ...viewport, width: 390 }, deviceScaleFactor, hasTouch, isMobile, userAgent });

  test("starting a fresh quick mock preserves the paused role question and its submitted answer", async ({ demo: page }) => {
    await page.clock.install();
    await page.getByRole("button", { name: "Overview", exact: true }).tap();
    await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Interview", exact: true }).tap();
    const start = page.getByRole("region", { name: "Start practice" });
    const question = "Walk me through your background.";
    const questions = page.getByRole("complementary", { name: "Questions" });
    await questions.getByRole("searchbox", { name: "Find a question" }).fill(question);
    await questions.getByRole("link", { name: `Practise ${question}`, exact: true }).tap();
    const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
    await expect(answer).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("img", { name: /^AI interviewer,/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const original = new URL(page.url());
    expect(original.searchParams.get("application")).toBeTruthy();
    expect(original.searchParams.get("q")).toMatch(/^role:/);
    expect(original.searchParams.get("mock")).toBe("1");
    expect(original.searchParams.get("session")).toBeTruthy();

    const clock = page.getByText(/^Single-question mock · \d+:\d{2}$/);
    await page.clock.fastForward(27_000);
    const sent = "I started in operations research and led customer interviews before moving into product.";
    await answer.fill(sent);
    await page.getByRole("button", { name: "Send answer", exact: true }).tap();
    await expect(page.getByRole("status").filter({ hasText: "Sent answers saved" })).toBeVisible();
    await answer.fill("An unfinished response to the follow-up.");
    const beforePause = await elapsedSeconds(clock);
    expect(beforePause).toBeGreaterThanOrEqual(27);
    const pause = page.getByRole("button", { name: "Pause & leave", exact: true });
    await pause.tap();

    const resume = start.getByRole("link", { name: "Resume interview", exact: true });
    await expect(resume).toHaveAttribute("href", `${original.pathname}${original.search}`);
    await start.getByRole("link", { name: "Start fresh", exact: true }).tap();
    await expect(answer).toHaveValue("");
    const fresh = new URL(page.url());
    expect(fresh.searchParams.get("session")).toBeTruthy();
    expect(fresh.searchParams.get("session")).not.toBe(original.searchParams.get("session"));
    expect(fresh.searchParams.get("q")).toBe(original.searchParams.get("q"));
    await pause.tap();
    await expect(start.getByRole("link", { name: "Resume interview", exact: true })).toBeVisible();
    await page.clock.fastForward(60_000);
    await page.getByText("Paused sessions (2)", { exact: true }).tap();
    await page.getByRole("link", { name: `Resume question · ${question}`, exact: true })
      .and(page.locator(`a[href="${original.pathname}${original.search}"]`)).tap();

    await expect(page).toHaveURL(original.href);
    await expect(answer).toHaveValue("An unfinished response to the follow-up.");
    const resumed = await elapsedSeconds(clock);
    expect(resumed).toBeGreaterThanOrEqual(beforePause);
    expect(resumed).toBeLessThan(beforePause + 30);
    await page.getByRole("button", { name: "Show transcript", exact: true }).tap();
    await expect(page.getByRole("list", { name: "Transcript", exact: true })).toContainText(sent);
  });
});

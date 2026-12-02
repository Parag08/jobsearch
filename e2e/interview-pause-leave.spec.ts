import type { Page } from "@playwright/test";
import { expect, test } from "./demo";

async function holdLanding(page: Page) {
  let releaseLanding!: () => void;
  const landing = new Promise<void>((resolve) => { releaseLanding = resolve; });
  let landingRequested = false;
  await page.route((url) => url.pathname === "/app/interview" && !url.searchParams.has("full") && !url.searchParams.has("mock"), async (route) => {
    const request = route.request();
    const tree = decodeURIComponent(request.headers()["next-router-state-tree"] ?? "");
    // Hold the final landing load, not any earlier App Router navigation or prefetch.
    if (request.isNavigationRequest() || tree.includes('"refetch"')) {
      landingRequested = true;
      await landing;
    }
    await route.continue();
  });
  return { wait: () => expect.poll(() => landingRequested).toBe(true), release: releaseLanding };
}

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const viewports = [
  { name: "desktop", viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false },
  { name: "phone", ...phone },
];

for (const { name, ...options } of viewports) {
  test.describe(name, () => {
    test.use(options);

    test("a second Pause & leave before navigation finishes still returns to Resume", async ({ demo: page }) => {
      await page.goto("/app/interview");
      const start = page.getByRole("region", { name: "Start practice" });
      await start.getByRole("link", { name: "Start interview", exact: true }).click();
      const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
      const draft = "I want to finish this answer when I return.";
      await answer.fill(draft);
      const roomUrl = page.url();
      const session = new URL(roomUrl).searchParams.get("session");
      expect(session).toBeTruthy();

      const pause = page.getByRole("button", { name: "Pause & leave", exact: true });
      await expect(pause).toBeEnabled();
      await pause.scrollIntoViewIfNeeded();
      const button = (await pause.boundingBox())!;
      const x = button.x + button.width / 2;
      const y = button.y + button.height / 2;
      const press = () => options.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);

      const landing = await holdLanding(page);
      try {
        await press();
        await landing.wait();
        await press();
      } finally {
        landing.release();
      }

      await expect(page).toHaveURL(/\/app\/interview$/);
      await expect(answer).toHaveCount(0);
      const resume = start.getByRole("link", { name: "Resume interview", exact: true });
      await expect(resume).toHaveAttribute("href", new RegExp(`session=${session}`));
      await resume.click();
      await expect(page).toHaveURL(roomUrl);
      await expect(answer).toHaveValue(draft);
    });
  });
}

test.describe("single-question phone mock", () => {
  test.use(phone);

  test("a second Pause & leave still returns to the same room and draft", async ({ demo: page }) => {
    await page.goto("/app/interview");
    await page.getByRole("complementary", { name: "Questions" }).getByRole("link", { name: /^Practise / }).first().click();
    const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
    const draft = "This single-question answer is still in progress.";
    await answer.fill(draft);
    await expect(page).toHaveURL(/[?&]session=/);
    const roomUrl = page.url();

    const pause = page.getByRole("button", { name: "Pause & leave", exact: true });
    await expect(pause).toBeEnabled();
    await pause.scrollIntoViewIfNeeded();
    const button = (await pause.boundingBox())!;
    const press = () => page.touchscreen.tap(button.x + button.width / 2, button.y + button.height / 2);

    const landing = await holdLanding(page);
    try {
      await press();
      await landing.wait();
      await press();
    } finally {
      landing.release();
    }

    await expect(page).toHaveURL(/\/app\/interview$/);
    await expect(answer).toHaveCount(0);
    await page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true }).click();
    await expect(page).toHaveURL(roomUrl);
    await expect(answer).toHaveValue(draft);
  });
});

test("Back after a full-interview Pause & leave reopens the exact unfinished draft", async ({ demo: page }) => {
  await page.goto("/app/interview");
  const start = page.getByRole("region", { name: "Start practice" });
  await start.getByRole("link", { name: "Start interview", exact: true }).click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  const draft = "I'm still working on the answer to this interview question.";
  await answer.fill(draft);
  await expect(page).toHaveURL(/[?&]session=/);
  const roomUrl = page.url();
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await expect(start.getByRole("link", { name: "Resume interview", exact: true })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(roomUrl);
  await expect(answer).toHaveValue(draft);
});

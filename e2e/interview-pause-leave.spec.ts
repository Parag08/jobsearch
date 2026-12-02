import { expect, test } from "./demo";

const viewports = [
  { name: "desktop", viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false },
  { name: "phone", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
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

      let releaseLanding!: () => void;
      const landing = new Promise<void>((resolve) => { releaseLanding = resolve; });
      let landingRequested = false;
      await page.route((url) => url.pathname === "/app/interview" && !url.searchParams.has("full"), async (route) => {
        const request = route.request();
        const tree = decodeURIComponent(request.headers()["next-router-state-tree"] ?? "");
        // Hold the final landing load, not any earlier App Router navigation or prefetch.
        if (request.isNavigationRequest() || tree.includes('"refetch"')) {
          landingRequested = true;
          await landing;
        }
        await route.continue();
      });
      try {
        await press();
        await expect.poll(() => landingRequested).toBe(true);
        await press();
      } finally {
        releaseLanding();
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

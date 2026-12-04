import { expect, test } from "./demo";

for (const phone of [false, true]) test.describe(phone ? "phone" : "desktop", () => {
  test.use({ viewport: { width: phone ? 390 : 1280, height: 844 }, hasTouch: phone, isMobile: phone });

  for (const full of [false, true]) for (const interimOnly of [false, true]) test(`Pause & leave keeps ${interimOnly ? "interim-only" : "interim"} dictation in a ${full ? "full" : "single-question"} interview`, async ({ demo: page }) => {
    await page.addInitScript(() => {
      (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = class {
        onresult: ((event: unknown) => void) | null = null;
        constructor() {
          window.addEventListener("test-speech", (event) => {
            const { transcript, isFinal } = (event as CustomEvent<{ transcript: string; isFinal: boolean }>).detail;
            this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript }, isFinal }] });
          });
        }
        start() {}
        stop() {}
        abort() {}
      };
    });
    await page.goto("/app/interview");
    const start = page.getByRole("region", { name: "Start practice" });
    if (full) await start.getByRole("link", { name: "Start interview", exact: true }).click();
    else await page.getByRole("complementary", { name: "Questions" }).getByRole("link", { name: /^Practise / }).first().click();
    const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
    await expect(answer).toBeVisible();
    const session = new URL(page.url()).searchParams.get("session");
    expect(session).toBeTruthy();

    await page.getByRole("button", { name: "Voice", exact: true }).click();
    const speak = (transcript: string, isFinal: boolean) => page.evaluate((detail) => window.dispatchEvent(new CustomEvent("test-speech", { detail })), { transcript, isFinal });
    const final = "I first spoke to the team.";
    const interim = "We agreed to run a short pilot.";
    if (!interimOnly) await speak(final, true);
    await speak(interim, false);
    const draft = interimOnly ? interim : `${final} ${interim}`;
    await expect(answer).toHaveValue(draft);

    const pause = page.getByRole("button", { name: "Pause & leave", exact: true });
    if (phone) await pause.tap(); else await pause.click();
    await expect(page).toHaveURL(/\/app\/interview$/);
    const resume = start.getByRole("link", { name: "Resume interview", exact: true });
    await expect(resume).toHaveAttribute("href", new RegExp(`session=${session}`));
    await resume.click();
    await expect(answer).toHaveValue(draft);
    expect(new URL(page.url()).searchParams.get("session")).toBe(session);
  });
});

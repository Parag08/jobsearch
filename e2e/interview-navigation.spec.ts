import { expect, test } from "./demo";

for (const full of [false, true]) test(`workspace navigation preserves interim dictation in ${full ? "full" : "question"} interviews`, async ({ demo: page }) => {
  await page.addInitScript(() => {
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = class {
      onresult: ((event: unknown) => void) | null = null;
      constructor() {
        window.addEventListener("test-speech", (event) => this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: (event as CustomEvent<string>).detail }, isFinal: false }] }));
      }
      start() {}
      stop() {}
      abort() {}
    };
  });
  await page.goto("/app/interview");
  if (full) await page.getByRole("link", { name: "Start interview", exact: true }).click();
  else await page.getByRole("complementary", { name: "Questions" }).getByRole("link", { name: /^Practise / }).first().click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  await page.getByRole("button", { name: "Voice", exact: true }).click();
  const dictated = "These dictated words have not been finalised or sent.";
  await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("test-speech", { detail })), dictated);
  await expect(answer).toHaveValue(dictated);
  // Back to the landing is client-side navigation: React unmounts without pagehide.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/interview$/);
  await page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true }).click();
  await expect(answer).toHaveValue(dictated);
});

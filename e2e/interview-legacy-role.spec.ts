import { expect, test } from "./demo";

test("a legacy role-question mock resumes its recorded role with submitted turns and a draft", async ({ demo: page }) => {
  await page.goto("/app/interview");
  const practice = page.getByRole("complementary", { name: "Questions" }).getByRole("link", { name: /^Practise / }).and(page.locator('a[href*="q=role%3A"]')).first();
  const original = new URL((await practice.getAttribute("href"))!, page.url());
  const other = page.getByRole("region", { name: "Your interviews" }).getByRole("link", { name: /^Start Atlas Mobility/ });
  const otherApplication = new URL((await other.getAttribute("href"))!, page.url()).searchParams.get("application")!;
  let legacyCreated = false;
  await page.route("**/app/interview?**", async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.postData()?.includes('"maxFollowUps"')) {
      const args = JSON.parse(request.postData()!) as { applicationId?: string }[];
      delete args[0].applicationId;
      legacyCreated = true;
      return route.continue({ postData: JSON.stringify(args) });
    }
    return route.continue();
  });
  await practice.click();
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  expect(legacyCreated).toBe(true);
  await page.unroute("**/app/interview?**");
  const session = new URL(page.url()).searchParams.get("session");
  const sent = "I interviewed developers about setup problems and led a smaller onboarding pilot.";
  await answer.fill(sent);
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent answers saved" })).toBeVisible();
  await answer.fill("My unfinished reply to the follow-up.");
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  // The legacy exception accepts only the job in the owned role-question record.
  await page.route("**/app/interview?**", async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.postData()?.includes('"sessionId"') && request.postData()?.includes('"questionId"')) {
      const args = JSON.parse(request.postData()!) as { applicationId?: string }[];
      args[0].applicationId = otherApplication;
      return route.continue({ postData: JSON.stringify(args) });
    }
    return route.continue();
  });
  await page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true }).click();
  await expect(page.locator("[data-interview-room]").getByRole("alert")).toContainText("That interview could not be found.");
  await expect(answer).toHaveCount(0);
  await page.unroute("**/app/interview?**");
  await page.getByRole("button", { name: "Retry joining", exact: true }).click();
  await expect(answer).toHaveValue("My unfinished reply to the follow-up.");
  const resumed = new URL(page.url());
  expect(resumed.searchParams.get("session")).toBe(session);
  expect(resumed.searchParams.get("q")).toBe(original.searchParams.get("q"));
  expect(resumed.searchParams.get("application")).toBe(original.searchParams.get("application"));
  await page.getByRole("button", { name: "Show transcript", exact: true }).click();
  await expect(page.getByRole("list", { name: "Transcript", exact: true }).getByText(sent, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.goto(`/app/applications/${original.searchParams.get("application")}`);
  await page.getByText("Close application…", { exact: true }).click();
  await page.getByRole("button", { name: "I withdrew", exact: true }).click();
  await expect(page.getByText("Close application…", { exact: true })).toHaveCount(0);
  await page.goto("/app/interview");
  await page.getByText("Older company sessions (1)", { exact: true }).click();
  await page.getByRole("button", { name: "View saved draft", exact: true }).click();
  await expect(page.getByText("My unfinished reply to the follow-up.", { exact: true })).toBeVisible();
});

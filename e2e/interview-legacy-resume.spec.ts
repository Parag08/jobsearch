import { expect, test } from "./demo";

test("an older shared-question session resumes without inventing a role after another job is added", async ({ demo: page }) => {
  const question = "company:orchard-commerce:role";
  let legacyCreated = false;
  // Reproduce the pre-role schema: old clients omitted applicationId when starting mocks.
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
  await page.goto(`/app/interview?${new URLSearchParams({ q: question, mock: "1", launch: "start" })}`);
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toBeVisible();
  expect(legacyCreated).toBe(true);
  await page.unroute("**/app/interview?**");
  const session = new URL(page.url()).searchParams.get("session");
  await answer.fill("An older shared-company answer with no recorded role.");
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.goto("/app/watchlist");
  await page.getByRole("button", { name: "Pick role Product Manager, Growth", exact: true }).click();
  await page.getByRole("button", { name: "Prepare 1 kit", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/applications\//);
  await page.goto("/app/interview");
  const resume = page.getByRole("region", { name: "Start practice" }).getByRole("link", { name: "Resume interview", exact: true });
  await expect(resume).toHaveAttribute("href", new RegExp(`session=${session}`));
  await resume.click();
  await expect(answer).toHaveValue("An older shared-company answer with no recorded role.");
  expect(new URL(page.url()).searchParams.get("application")).toBeNull();
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  await page.getByRole("link", { name: "Start fresh", exact: true }).click();
  await expect(answer).toHaveValue("");
  expect(new URL(page.url()).searchParams.get("session")).not.toBe(session);
});

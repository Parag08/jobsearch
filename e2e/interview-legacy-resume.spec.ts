import { expect, test } from "./demo";

test("an older unscoped company session keeps its draft without resuming or retrying under another role", async ({ demo: page }) => {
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
  await expect(page.getByRole("link", { name: "Resume interview", exact: true })).toHaveCount(0);
  await page.getByText("Older company sessions (1)", { exact: true }).click();
  await page.getByRole("button", { name: "View saved draft", exact: true }).click();
  await expect(page.getByText("An older shared-company answer with no recorded role.", { exact: true })).toBeVisible();
  // A stale direct bookmark must not reopen the unsafe room or offer its Try again action.
  await page.goto(`/app/interview?${new URLSearchParams({ q: question, mock: "1", launch: "resume", session: session! })}`);
  await expect(answer).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toHaveCount(0);
  await page.goto("/app/interview");
  const orchard = page.getByRole("region", { name: "Your interviews" }).getByRole("article").filter({ hasText: "Orchard Commerce" });
  const applicationIds = await orchard.getByRole("link", { name: /^Start / }).evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("application")!));
  const role = page.getByRole("region", { name: "Your interviews" }).getByRole("article").filter({ hasText: "Orchard Commerce · Product Manager, Growth" });
  await role.getByRole("link", { name: /^Start / }).click();
  await expect(answer).toBeVisible();
  await expect(answer).toHaveValue("");
  expect(new URL(page.url()).searchParams.get("session")).not.toBe(session);
  expect(new URL(page.url()).searchParams.get("application")).toBeTruthy();
  await page.getByRole("button", { name: "Pause & leave", exact: true }).click();
  for (const application of applicationIds) {
    await page.goto(`/app/applications/${application}`);
    await page.getByText("Close application…", { exact: true }).click();
    await page.getByRole("button", { name: /^(I withdrew|I’m not applying)$/ }).click();
    await expect(page.getByText("Close application…", { exact: true })).toHaveCount(0);
  }
  await page.goto("/app/interview");
  await page.getByText("Older company sessions (1)", { exact: true }).click();
  await page.getByRole("button", { name: "View saved draft", exact: true }).click();
  await expect(page.getByText("An older shared-company answer with no recorded role.", { exact: true })).toBeVisible();
});

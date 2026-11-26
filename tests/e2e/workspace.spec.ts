import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const prefix = "/projects/demo-store";

async function navigate(page: Page, label: string) {
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  if (!await nav.isVisible()) await page.getByRole("button", { name: "Open navigation" }).click();
  await nav.getByRole("link", { name: label, exact: true }).click();
}

test("analyst follows a drop-off into a path and exports a sourced story", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Journey overview" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Checkout drop-off" })).toBeVisible();
  const stage = page.getByRole("button", { name: /Purchase completed/ });
  await stage.focus();
  await page.keyboard.press("Enter");
  await expect(stage).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Purchase drop-off" })).toBeVisible();
  await page.getByRole("link", { name: "Explore paths" }).click();
  await expect(page.getByRole("heading", { name: "Journey paths" })).toBeVisible();
  await expect(page.getByLabel("Anchor event")).toHaveValue("checkout_started");
  await expect(page.getByRole("table")).toContainText("Shipping viewed");
  await page.getByLabel("Direction").selectOption("before");
  await expect(page.getByRole("table")).toContainText("Added to cart");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Journey overview" })).toBeVisible();
  await page.getByRole("link", { name: "Open evidence story" }).click();
  await expect(page.getByRole("heading", { name: "Fact ledger" })).toBeVisible();
  await expect(page.getByText(/that reached.*did not reach/)).toBeVisible();
  await page.getByLabel("Analyst annotation").fill("Verify the checkout tracking plan.");
  await page.getByRole("button", { name: "Pin story" }).click();
  await expect(page.getByText("Evidence story pinned.")).toBeVisible();
  await expect(page.getByText("Verify the checkout tracking plan.")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^pathstory-funnel-.*\.json$/);
  const stream = await download.createReadStream();
  expect(stream).not.toBeNull();
  let contents = "";
  for await (const chunk of stream!) contents += chunk;
  const report = JSON.parse(contents);
  expect(report.fact.eligible).toBeGreaterThan(report.fact.completed);
  expect(contents).not.toContain("anonymous_id");
  await page.getByRole("link", { name: "Reopen source query" }).click();
  await expect(page.getByRole("heading", { name: "Funnel definition" })).toBeVisible();
  await page.getByLabel("Count by").selectOption("visitor");
  await expect(page.getByText(/eligible visitors completed/)).toBeVisible();
  if (process.env.PATHSTORY_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("funnels.png"), fullPage: true });
});

test("developer runs consent, delivery, redaction and deletion in the static demo", async ({ page }) => {
  const collectRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/v1/collect")) collectRequests.push(request.url()); });
  await page.goto("/sdk/");
  await page.getByRole("link", { name: "Open sample store" }).click();
  await page.getByRole("button", { name: "View product Arc Side Table" }).click();
  await expect(page.getByText("There are no analytics events in this tab.")).toBeVisible();
  await page.getByRole("button", { name: "Enable analytics" }).click();
  await page.getByRole("button", { name: "View product Arc Side Table" }).click();
  await page.getByRole("button", { name: "Add to cart Arc Side Table" }).click();
  await page.getByRole("button", { name: "Start checkout" }).click();
  await page.getByLabel("Optional order note").fill("a private fictional note");
  await page.getByRole("button", { name: "Complete sample purchase" }).click();
  await expect(page.getByRole("cell", { name: "accepted", exact: true }).first()).toBeVisible();
  const subject = await page.getByText("Demo subject").locator("code").innerText();
  await page.getByRole("button", { name: "Withdraw consent" }).click();
  await expect(page.getByRole("button", { name: "Flush events" })).toBeDisabled();
  expect(collectRequests).toEqual([]);
  await page.getByRole("link", { name: "Open debugger" }).click();
  await expect(page.getByRole("heading", { name: "Collector stream" })).toBeVisible();
  await expect(page.locator(".event-detail pre")).toContainText(subject);
  await expect(page.locator(".event-detail pre")).not.toContainText("a private fictional note");
  await navigate(page, "Privacy & settings");
  await page.getByLabel("Subject identifier").fill(subject);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete subject" }).click();
  await expect(page.getByText(/Deletion complete.*events removed/)).toBeVisible();
  await navigate(page, "Events");
  await expect(page.locator(".event-detail pre")).not.toContainText(subject);
});

test("governance removes a fictional timeline, then restores the reset fixture", async ({ page }) => {
  await page.goto(`${prefix}/people/`);
  const profile = page.getByRole("button", { name: /Studio shopper A/ });
  await expect(profile).toBeVisible();
  await navigate(page, "Privacy & settings");
  await page.getByLabel("Subject identifier").fill("anon-00001");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete subject" }).click();
  await expect(page.getByText(/Deletion complete/)).toBeVisible();
  await navigate(page, "People");
  await expect(profile).toHaveCount(0);
  await navigate(page, "Privacy & settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("The original demo dataset was restored.")).toBeVisible();
  await navigate(page, "People");
  await expect(profile).toBeVisible();
});

test("direct routes, reflow, keyboard access and accessibility", async ({ page }, testInfo) => {
  await page.goto("/");
  if (process.env.PATHSTORY_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("overview.png"), fullPage: true, scale: "css" });
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
  await page.getByLabel("Report date range").selectOption("second");
  await page.getByRole("button", { name: "Compare previous period" }).click();
  await expect(page.getByRole("table", { name: "Activity comparison between the current and preceding period" })).toBeVisible();
  await page.goto(`${prefix}/retention/`);
  await expect(page.getByRole("heading", { name: "Return by cohort" })).toBeVisible();
  await page.getByLabel("Interval").selectOption("week");
  await expect(page.getByRole("table")).toContainText("Week 1");
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
});

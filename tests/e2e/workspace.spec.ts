import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const prefix = "/projects/demo-store";

async function navigate(page: Page, label: string) {
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  if (!await nav.isVisible()) await page.getByRole("button", { name: "Open navigation" }).click();
  const link = nav.getByRole("link", { name: label, exact: true });
  const target = new URL(await link.getAttribute("href") ?? "", page.url());
  await link.click();
  // Wait for the client navigation to finish so later checks cannot pass against the previous page.
  await expect(page).toHaveURL((url) => url.pathname === target.pathname && url.search === target.search);
  // The mobile menu closes after navigation, so match the current link even while it is hidden.
  await expect(page.locator('nav[aria-label="Workspace navigation"] a[aria-current="page"]')).toHaveText(label);
}

test("analyst follows a drop-off into a path and exports a sourced story", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Journey overview" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cart drop-off" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Added to cart.*Largest drop-off/, pressed: true })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Query details" })).toBeVisible();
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

test("a visitor creates a fresh browser project and verifies its first event", async ({ page }) => {
  await page.goto("/");
  const projects = page.getByRole("link", { name: "Manage analytics projects" });
  if (!await projects.isVisible()) await page.getByRole("button", { name: "Open navigation" }).click();
  await projects.click();
  await expect(page.getByRole("heading", { name: "Analytics projects" })).toBeVisible();
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Project name").fill("Launchpad");
  await page.getByLabel("Allowed origins").fill("https://launchpad.example");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: "Tracking setup" })).toBeVisible();
  const project = new URL(page.url()).searchParams.get("project");
  expect(project).toMatch(/^project-[a-f0-9]{32}$/);
  await expect(page.locator(".snippet")).toContainText(project!);
  await page.getByRole("button", { name: "Send test event" }).click();
  await expect(page.getByText("Test event accepted.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Open event debugger" }).click();
  await expect(page.getByRole("heading", { name: "Test receipt" })).toBeVisible();
  const receipt = new URL(page.url()).searchParams.get("testReceipt");
  expect(receipt).toMatch(/^[a-f0-9-]{36}$/);
  await expect(page.locator(".event-detail pre")).toContainText(project!);
  await expect(page.locator(".event-detail pre")).toContainText(receipt!);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Test receipt" })).toBeVisible();
  await expect(page.locator(".event-detail pre")).toContainText(receipt!);
  await expect(page.locator(".event-detail pre")).not.toContainText("anonymous_id");
  await navigate(page, "Overview");
  await expect(page.getByRole("heading", { name: "From app open to signup" })).toBeVisible();
  await expect(page.locator(".metric").filter({ hasText: "Accepted events" }).locator(".metric-value")).toHaveText("0");
  await page.goto(`${prefix}/events/`);
  await expect(page.locator(".event-detail pre:visible")).toContainText('"project_id": "demo-store"');
});

test("five setup receipts leave seeded analytics and exported facts identical", async ({ page }) => {
  const now = new Date("2026-11-05T12:00:00Z");
  await page.clock.setFixedTime(now);
  const views = ["overview", "funnels", "paths", "retention"];
  async function snapshot() {
    const results: string[] = [];
    for (const view of views) {
      await page.goto(`${prefix}/${view}/`);
      await expect(page.getByRole("heading", { name: { overview: "Activity summary", funnels: "Conversion results", paths: "Path graph", retention: "Return by cohort" }[view] })).toBeVisible();
      results.push(await page.locator("main").innerText());
    }
    await page.goto(`${prefix}/stories/`);
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
    const stream = await file.createReadStream();
    let contents = "";
    for await (const chunk of stream!) contents += chunk;
    return [...results, contents];
  }
  const baseline = await snapshot();
  const receiptUrls = new Set<string>();
  for (let index = 0; index < 5; index++) {
    await page.goto("/sdk/");
    await page.getByRole("button", { name: "Send test event" }).click();
    await expect(page.getByText("Test event accepted.", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: "Open event debugger" }).click();
    await expect(page.getByRole("heading", { name: "Test receipt" })).toBeVisible();
    const id = new URL(page.url()).searchParams.get("testReceipt");
    await expect(page.locator(".event-detail pre")).toContainText(id!);
    receiptUrls.add(page.url());
  }
  expect(receiptUrls.size).toBe(5);
  expect(await snapshot()).toEqual(baseline);
  await page.clock.setFixedTime(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  await page.goto([...receiptUrls][0]);
  await expect(page.getByText("This test receipt has expired or is unavailable in the current project.")).toBeVisible();
});

test("custom report dates are validated, inclusive in UTC, and preserved in a share link", async ({ page }) => {
  await page.goto("/");
  const dateRange = page.getByLabel("Report date range");
  await expect(dateRange).toBeEnabled();
  await dateRange.focus();
  await dateRange.selectOption("choose");
  const dialog = page.getByRole("dialog", { name: "Choose report dates" });
  const start = dialog.getByLabel("Start date");
  const end = dialog.getByLabel("End date");
  await expect(start).toBeFocused();
  await start.fill("2026-11-07");
  await end.fill("2026-11-06");
  await dialog.getByRole("button", { name: "Apply dates" }).click();
  await expect(dialog.getByRole("alert")).toContainText("on or after the start date");
  await end.fill("2026-11-10");
  await dialog.getByRole("button", { name: "Apply dates" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Report date range")).toBeFocused();
  await page.getByRole("button", { name: "Share report" }).click();
  const link = new URL(await page.getByLabel("Report link").inputValue());
  expect(link.searchParams.get("start")).toBe("2026-11-07T00:00:00.000Z");
  expect(link.searchParams.get("end")).toBe("2026-11-11T00:00:00.000Z");
  await page.goto(link.toString());
  await expect(page.getByLabel("Report date range")).toHaveValue("custom");
  await expect(page.getByRole("button", { name: /Nov 10, .* accepted events/ })).toBeVisible();
});

test("report links restore the date range and selected step, and search opens a page", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Report date range").selectOption("second");
  await page.getByRole("button", { name: /Purchase completed/ }).click();
  await page.getByRole("button", { name: "Compare previous period" }).click();
  await page.getByRole("button", { name: "Share report" }).click();
  const link = await page.getByLabel("Report link").inputValue();
  expect(new URL(link).searchParams.get("focus")).toBe("3");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Share report" })).toBeFocused();
  await page.goto(link);
  await expect(page.getByLabel("Report date range")).toHaveValue("second");
  await expect(page.getByRole("heading", { name: "Purchase drop-off" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Period comparison" })).toBeVisible();
  const chart = page.getByRole("group", { name: "Daily event counts" });
  const selectedBar = chart.getByRole("button", { pressed: true });
  const original = await selectedBar.getAttribute("aria-label");
  await selectedBar.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(selectedBar).not.toHaveAttribute("aria-label", original!);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Find a workspace page" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search pages" }).fill("retention");
  await page.getByRole("searchbox", { name: "Search pages" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Retention", exact: true })).toBeVisible();
});

test("browser projects created in separate tabs are preserved and synchronized", async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto("/projects/"), other.goto("/projects/")]);
  await Promise.all([page.getByRole("button", { name: "New project" }).click(), other.getByRole("button", { name: "New project" }).click()]);
  await Promise.all([page.getByLabel("Project name").fill("First tab project"), other.getByLabel("Project name").fill("Second tab project")]);
  await Promise.all([page.getByRole("button", { name: "Create project" }).click(), other.getByRole("button", { name: "Create project" }).click()]);
  for (const tab of [page, other]) {
    await expect(tab.getByRole("heading", { name: "Tracking setup" })).toBeVisible();
    await tab.goto("/projects/");
    await expect(tab.getByRole("link", { name: "First tab project", exact: true })).toBeVisible();
    await expect(tab.getByRole("link", { name: "Second tab project", exact: true })).toBeVisible();
  }

  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Project name").fill("Live cross-tab project");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(other.getByRole("link", { name: "Live cross-tab project", exact: true })).toBeVisible();
});

test("models revenue from the selected funnel stage without changing the evidence", async ({ page }) => {
  await page.goto(`${prefix}/funnels/`);
  const scenario = page.getByRole("region", { name: "Funnel revenue opportunity" });
  await scenario.getByLabel("Expected value per final conversion (USD)").fill("50");
  await expect(scenario.getByText("$98.27", { exact: true })).toBeVisible();
  await expect(scenario.getByText("319 of 461 sessions reached this step (69.2%).")).toBeVisible();
  await page.getByRole("button", { name: /Purchase completed/ }).click();
  await expect(scenario.getByText("$118.00", { exact: true })).toBeVisible();
  await expect(scenario.getByText("$6,800.00", { exact: true })).toBeVisible();
  await scenario.getByLabel("Hypothetical uplift (percentage points)").fill("100");
  await expect(scenario.getByText("Uplift capped at 100% stage conversion.")).toBeVisible();
  await page.getByRole("button", { name: /Product viewed/ }).click();
  await expect(scenario.getByText("Select a funnel step after the entry step.")).toBeVisible();
});

test("imports A/B assignments locally and screens sample ratio mismatch", async ({ page }) => {
  const collectorRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/v1/")) collectorRequests.push(request.url()); });
  await page.goto(`${prefix}/experiments/`);
  const results = page.getByRole("region", { name: "Sample ratio check" });
  await page.getByRole("button", { name: "Mismatch 65/35", exact: true }).click();
  await expect(results.getByText(/Sample ratio mismatch/)).toBeVisible();
  await expect(results.getByText("A: 65% · B: 35%")).toBeVisible();
  await expect(results.getByText("10,000 unique assignments analyzed", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Balanced 80/20", exact: true }).click();
  await expect(results.getByText("Allocation within threshold.")).toBeVisible();

  const rows = Array.from({ length: 20 }, (_, index) => `unit-${index},${index % 2 === 0 ? "A" : "B"}`);
  await page.getByLabel("Expected allocation to A (%)").fill("50");
  await page.getByLabel("Import assignment CSV").setInputFiles({
    name: "assignments.csv", mimeType: "text/csv", buffer: Buffer.from(["unit_id,variant", ...rows, "unit-0,A"].join("\n")),
  });
  await expect(results.getByText("Imported assignments", { exact: true })).toBeVisible();
  await expect(results.getByText("20 unique assignments analyzed · Repeated rows ignored: 1")).toBeVisible();
  await expect(results.getByText("Allocation within threshold.")).toBeVisible();
  await page.getByLabel("Expected allocation to A (%)").fill("99");
  await expect(results.getByText(/Insufficient sample/)).toBeVisible();
  expect(collectorRequests).toEqual([]);
});

test("measures time to first value with thresholded comparison and an aggregate export", async ({ page }, testInfo) => {
  const collectorRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/v1/")) collectorRequests.push(request.url()); });
  await page.goto(`${prefix}/funnels/`);
  await page.getByRole("link", { name: "Measure time from product viewed to purchase completed" }).click();
  await expect(page.getByRole("heading", { name: "Activation timing" })).toBeVisible();
  await expect(page.getByLabel("Start event")).toHaveValue("product_viewed");
  await expect(page.getByLabel("Activation event")).toHaveValue("purchase_completed");
  await page.getByLabel("Completion window").selectOption("168");
  const reading = "62 of 168 eligible visitors reached purchase completed within 7 days of their first product viewed (36.9%). Median 9 min; 90th percentile 1 d.";
  await expect(page.getByText(reading)).toBeVisible();
  await expect(page.locator(".metric").filter({ hasText: "Still in window" }).locator(".metric-value")).toHaveText("120");
  const distribution = page.getByRole("table", { name: /Elapsed time from entry to activation among 62/ });
  await expect(distribution.getByRole("row", { name: /5 min to 30 min 51/ })).toBeVisible();

  await page.getByLabel("Compare entry categories").selectOption("furniture,lighting");
  const comparison = page.getByRole("table", { name: "Activation rate and timing by entry category" });
  await expect(comparison.getByRole("row", { name: /Furniture 72 30 41.7%/ })).toBeVisible();
  await expect(comparison.getByRole("row", { name: /Lighting 48 16 33.3%/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Query details" })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^pathstory-activation-[0-9a-f]{8}\.json$/);
  let contents = "";
  for await (const chunk of (await download.createReadStream())!) contents += chunk;
  const report = JSON.parse(contents);
  expect(report.fact).toMatchObject({ query_version: "activation-v1", eligible: 168, activated: 62, percentile_method: "nearest-rank" });
  expect(report.comparison).toHaveLength(2);
  expect(contents).not.toMatch(/anonymous_id|event_id|anon-/);

  await page.getByLabel("Activation event").selectOption("product_viewed");
  await expect(page.getByText("Choose different start and activation events.")).toHaveAttribute("role", "alert");
  await page.getByLabel("Activation event").selectOption("add_to_cart");
  await page.getByLabel("Start event").selectOption("checkout_started");
  await expect(page.getByLabel("Compare entry categories")).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
  if (process.env.PATHSTORY_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("activation.png"), fullPage: true });
  expect(collectorRequests).toEqual([]);
});

test("compares activation before and after a release and withholds open windows", async ({ page }, testInfo) => {
  const collectorRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/v1/")) collectorRequests.push(request.url()); });
  await page.goto(`${prefix}/overview/`);
  await navigate(page, "Release monitoring");
  await expect(page.getByRole("heading", { name: "Release monitoring", level: 1 })).toBeVisible();
  const reading = "In the 7 days after release checkout-2, 30% of 120 visitors reached purchase completed within 1 day of their first product viewed, against 30.6% of 144 in the 7 days before (down 0.6 percentage points).";
  await expect(page.getByText(reading)).toBeVisible();
  const windows = page.getByRole("table", { name: "Activation in the windows before and after the release" });
  await expect(windows.getByRole("row", { name: /Before Nov 1 – 7, 2026 144 44 30.6%/ })).toBeVisible();
  await expect(windows.getByRole("row", { name: /After Nov 8 – 14, 2026 120 36 30%/ })).toBeVisible();
  await expect(windows.getByRole("row", { name: /Change .*0.6 pts/ })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^pathstory-release-[0-9a-f]{8}\.json$/);
  let contents = "";
  for await (const chunk of (await download.createReadStream())!) contents += chunk;
  const report = JSON.parse(contents);
  expect(report.fact).toMatchObject({ query_version: "release-v1", status: "compared", source_event_count: 1308 });
  expect(report.pre.eligible).toBe(144);
  expect(contents).not.toMatch(/anonymous_id|event_id|anon-/);

  await page.getByLabel("Deployed at (UTC)").fill("2026-11-10T00:00");
  await expect(page.getByText("Release checkout-2 is still collecting data: its 7-day post-release window has not ended.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export JSON" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Release", exact: true }).fill("bad release");
  await expect(page.getByText(/Use 1 to 64 letters/)).toHaveAttribute("role", "alert");
  await page.getByRole("textbox", { name: "Release", exact: true }).fill("checkout-2");
  await page.getByLabel("Window on each side").selectOption("1");
  await expect(page.getByText("The completion window must be shorter than each comparison window.")).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
  if (process.env.PATHSTORY_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("releases.png"), fullPage: true });
  expect(collectorRequests).toEqual([]);
});

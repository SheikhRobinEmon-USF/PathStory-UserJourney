import { expect, test } from "@playwright/test";

test("authorized collector receives opted-in browser events and deletes them", async ({ page }) => {
  test.skip(process.env.PATHSTORY_LIVE_E2E !== "1", "Requires the local API and PostgreSQL");
  await page.goto("/");
  await page.getByRole("button", { name: "Connect local collector" }).click();
  await page.getByLabel("Username").fill(process.env.PATHSTORY_LIVE_USER ?? "");
  await page.getByLabel("Password").fill(process.env.PATHSTORY_LIVE_PASSWORD ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Local collector", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Sample store", exact: true }).click();
  const unconsented = page.waitForRequest((request) => request.url().endsWith("/v1/collect"), { timeout: 500 }).catch(() => null);
  await page.getByRole("button", { name: "View product Arc Side Table" }).click();
  expect(await unconsented).toBeNull();
  await page.getByRole("button", { name: "Enable analytics" }).click();
  await page.getByRole("button", { name: "View product Arc Side Table" }).click();
  const response = page.waitForResponse((result) => result.url().endsWith("/v1/collect"));
  await page.getByRole("button", { name: "Flush events" }).click();
  expect((await response).ok()).toBe(true);
  await expect(page.getByRole("cell", { name: "accepted", exact: true }).first()).toBeVisible();
  const subject = await page.getByText("Demo subject").locator("code").innerText();
  await page.getByRole("button", { name: "Withdraw consent" }).click();
  await page.getByRole("link", { name: "Open debugger" }).click();
  await expect(page.locator(".event-detail")).toContainText("Browser");
  await expect(page.locator(".event-detail pre")).toContainText(subject);
  await page.getByRole("link", { name: "Privacy & settings", exact: true }).click();
  await page.getByLabel("Subject identifier").fill(subject);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete subject" }).click();
  await expect(page.getByText("Deletion complete. 2 events removed; reports recomputed.")).toBeVisible();
  await page.getByRole("link", { name: "Events", exact: true }).click();
  await expect(page.locator(".event-detail pre")).not.toContainText(subject);
});

test("an admin verifies an isolated receipt and refreshes normal collection", async ({ page }) => {
  test.skip(process.env.PATHSTORY_LIVE_E2E !== "1", "Requires the local API and PostgreSQL");
  await page.goto("/");
  await page.getByRole("button", { name: "Connect local collector" }).click();
  await page.getByLabel("Username").fill(process.env.PATHSTORY_LIVE_USER ?? "");
  await page.getByLabel("Password").fill(process.env.PATHSTORY_LIVE_PASSWORD ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Local collector", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Manage analytics projects" }).click();
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Project name").fill("Live integration test");
  await page.getByLabel("Allowed origins").fill(new URL(page.url()).origin);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: "Tracking setup" })).toBeVisible();
  await expect(page.getByText("Collector endpoint", { exact: true })).toBeVisible();
  const project = new URL(page.url()).searchParams.get("project");
  const receipt = page.waitForResponse((response) => response.url().endsWith("/test-receipts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Send test event" }).click();
  const first = await receipt;
  expect(first.ok()).toBe(true);
  const event = first.request().postDataJSON().events[0];
  await expect(page.getByText("Test event accepted.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Open event debugger" }).click();
  await expect(page.getByRole("heading", { name: "Test receipt" })).toBeVisible();
  await expect(page.locator(".event-detail pre")).toContainText(event.event_id);
  await expect(page.locator(".event-detail pre")).not.toContainText("anonymous_id");
  expect(new URL(page.url()).searchParams.get("testReceipt")).toBe(event.event_id);
  await page.getByRole("link", { name: "All events" }).click();
  await expect(page.getByText(/No accepted events yet/)).toBeVisible();

  const eventId = crypto.randomUUID();
  const second = await page.request.post(new URL("/v1/collect", first.url()).toString(), {
    headers: { Origin: new URL(page.url()).origin },
    data: { events: [{ ...event, event_id: eventId, occurred_at: new Date().toISOString() }] },
  });
  expect(await second.json()).toMatchObject({ results: [{ status: "accepted" }] });
  await page.getByRole("button", { name: "Refresh events" }).click();
  await expect(page.getByRole("button", { name: "App opened" })).toHaveCount(1);
  await expect(page.locator(".event-detail pre")).toContainText(eventId);
  await expect(page.locator(".event-detail pre")).toContainText(project!);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.locator(".metric").filter({ hasText: "Accepted events" }).locator(".metric-value")).toHaveText("1");
});

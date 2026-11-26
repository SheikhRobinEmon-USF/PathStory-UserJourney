import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PATHSTORY_BROWSER_URL ?? "http://localhost:3100";
const executablePath = process.env.PATHSTORY_CHROMIUM;
const live = process.env.PATHSTORY_LIVE_E2E === "1";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30000,
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure",
    launchOptions: executablePath ? { executablePath } : undefined },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 940 } } },
    { name: "mobile", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", reducedMotion: "reduce" },
      testIgnore: live ? "**/live.spec.ts" : undefined },
  ],
  webServer: process.env.PATHSTORY_BROWSER_URL ? undefined : {
    command: "python3 -m http.server 3100 --bind 127.0.0.1 --directory apps/web/out",
    url: baseURL, reuseExistingServer: !process.env.CI, stdout: "ignore", stderr: "ignore",
  },
});

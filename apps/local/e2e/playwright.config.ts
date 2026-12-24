import { defineConfig, devices } from "@playwright/test";

/**
 * The local app's heavy checks, run by hand and never in CI: how it looks (`pnpm test:visual`) and how fast it draws
 * (`pnpm test:speed`), on the production build, against servers on a made-up sample (e2e/setup.ts). The screenshots they compare
 * with are this machine's, kept in e2e/.shots (git-ignored): the first run records them, `--update-snapshots` records them again.
 */
export default defineConfig({
  globalSetup: "./setup.ts",
  testDir: ".",
  // Side by side, each worker on a sample and a server of its own (e2e/test.ts); a fifth of the cores, so the machine stays yours;
  // test:speed takes one worker, as it measures time
  fullyParallel: true,
  workers: "20%",
  reporter: "list",
  snapshotPathTemplate: "{testDir}/.shots/{arg}{ext}",
  updateSnapshots: "missing",
  timeout: 60_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  // Playwright 1.66 hands the device's 1920px screen to the page, which the app's Auto size reads as a big screen
  // (zoom 1.1); without it the screen follows each test's viewport, as before
  use: {
    ...devices["Desktop Chrome"],
    deviceScaleFactor: 1,
    screen: undefined,
  },
});

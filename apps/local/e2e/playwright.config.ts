import { defineConfig, devices } from "@playwright/test";

/**
 * The local app's heavy checks, run by hand and never in CI: how it looks (`pnpm test:visual`) and how fast it draws
 * (`pnpm test:speed`), on the production build, against a server on a made-up sample (e2e/setup.ts). The screenshots they compare
 * with are this machine's, kept in e2e/.shots (git-ignored): the first run records them, `--update-snapshots` records them again.
 */
export default defineConfig({
  globalSetup: "./setup.ts",
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  snapshotPathTemplate: "{testDir}/.shots/{arg}{ext}",
  updateSnapshots: "missing",
  timeout: 60_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  use: { ...devices["Desktop Chrome"], deviceScaleFactor: 1 },
});

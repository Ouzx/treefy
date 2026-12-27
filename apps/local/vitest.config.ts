import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { importSource: "preact", runtime: "automatic" } },
  // A few workers, and time: the speed budget times its reads, turbo runs every package's tests at once, and only a test that hangs may run out of it
  // The heavy checks in e2e/ are Playwright's, run by hand (e2e/playwright.config.ts)
  test: {
    // Coverage, its thresholds just under what the tests reach today, raised as they rise (ADR-114); Vitest 5.1.2 stopped counting shared/emojis.json, so statements and lines read a few points lower
    coverage: {
      provider: "v8",
      reporter: ["text-summary"],
      thresholds: { statements: 40, branches: 30, functions: 32, lines: 40 },
    },
    exclude: [...configDefaults.exclude, "e2e/**"],
    maxWorkers: 4,
    setupFiles: ["@treefy/core/test/clean"],
    testTimeout: 120_000,
  },
});

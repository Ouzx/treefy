import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { importSource: "preact", runtime: "automatic" } },
  // A few workers, and time: the speed budget times its reads, and turbo runs every package's tests at once
  // The heavy checks in e2e/ are Playwright's, run by hand (e2e/playwright.config.ts)
  test: {
    // Coverage, its thresholds just under what the tests reach today, raised as they rise (ADR-114)
    coverage: {
      provider: "v8",
      reporter: ["text-summary"],
      thresholds: { statements: 47, branches: 30, functions: 32, lines: 48 },
    },
    exclude: [...configDefaults.exclude, "e2e/**"],
    maxWorkers: 4,
    setupFiles: ["@treefy/core/test/clean"],
    testTimeout: 30_000,
  },
});

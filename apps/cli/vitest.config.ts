import { defineConfig } from "vitest/config";

// Time: each test starts the CLI in Bun, while turbo runs every package's tests at once. The verbs' files run one at a time, as
// the one file they were split from did: all at once, a CI runner's few cores let a test that starts the CLI many times run out
export default defineConfig({
  test: {
    // Coverage, its thresholds just under what the tests reach today, raised as they rise (ADR-114)
    coverage: {
      provider: "v8",
      reporter: ["text-summary"],
      thresholds: { statements: 80, branches: 56, functions: 75, lines: 80 },
    },
    fileParallelism: false,
    setupFiles: ["@treefy/core/test/clean"],
    testTimeout: 120_000,
  },
});

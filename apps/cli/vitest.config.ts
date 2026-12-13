import { defineConfig } from "vitest/config";

// Time: each test starts the CLI in Bun, while turbo runs every package's tests at once. The verbs' files run one at a time, as
// the one file they were split from did: all at once, a CI runner's few cores let a test that starts the CLI many times run out
export default defineConfig({
  test: {
    fileParallelism: false,
    setupFiles: ["@treefy/core/test/clean"],
    testTimeout: 30_000,
  },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { importSource: "preact", runtime: "automatic" } },
  // A few workers, and time: the speed budget times its reads, and turbo runs every package's tests at once
  test: {
    maxWorkers: 4,
    setupFiles: ["@treefy/core/test/clean"],
    testTimeout: 30_000,
  },
});

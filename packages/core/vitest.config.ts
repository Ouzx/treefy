import { defineConfig } from "vitest/config";

// A few workers, as turbo runs every package's tests at once, and time enough for a slow machine: only a test that hangs runs out of
// it. One that holds what it does to a time holds what it costs, not the clock (test/fixture.ts#cost)
export default defineConfig({
  test: {
    // Coverage, its thresholds just under what the tests reach today, raised as they rise (ADR-114)
    coverage: {
      provider: "v8",
      reporter: ["text-summary"],
      thresholds: { statements: 94, branches: 87, functions: 92, lines: 94 },
    },
    maxWorkers: 4,
    setupFiles: ["./test/clean.ts"],
    testTimeout: 120_000,
  },
});

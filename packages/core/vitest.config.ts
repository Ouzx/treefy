import { defineConfig } from "vitest/config";

// A few workers, and time: some tests time themselves (by the main machine's clock, more on CI: test/fixture.ts#slow), and
// turbo runs every package's tests at once
export default defineConfig({
  test: {
    // Coverage, its thresholds just under what the tests reach today, raised as they rise (ADR-114)
    coverage: {
      provider: "v8",
      reporter: ["text-summary"],
      thresholds: { statements: 89, branches: 80, functions: 87, lines: 89 },
    },
    maxWorkers: 4,
    setupFiles: ["./test/clean.ts"],
    testTimeout: 30_000,
  },
});

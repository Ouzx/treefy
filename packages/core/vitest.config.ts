import { defineConfig } from "vitest/config";

// A few workers, and time: some tests time themselves (by the main machine's clock, more on CI: test/fixture.ts#slow), and
// turbo runs every package's tests at once
export default defineConfig({
  test: { maxWorkers: 4, setupFiles: ["./test/clean.ts"], testTimeout: 30_000 },
});

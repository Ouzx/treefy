import { defineConfig } from "vitest/config";

// A few workers: some tests time themselves, and turbo runs every package's tests at once
export default defineConfig({
  test: { maxWorkers: 4, setupFiles: ["./test/clean.ts"] },
});

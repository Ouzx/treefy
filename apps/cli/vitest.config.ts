import { defineConfig } from "vitest/config";

// Time: each test starts the CLI in Bun, while turbo runs every package's tests at once
export default defineConfig({
  test: { setupFiles: ["@treefy/core/test/clean"], testTimeout: 30_000 },
});

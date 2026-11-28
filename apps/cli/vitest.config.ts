import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { setupFiles: ["@treefy/core/test/clean"] },
});

import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// VS Code's API is the editor's own at run time, never a package: the tests stand a fake in for it. Each test file's fixture repos
// are removed after it.
export default defineConfig({
  resolve: {
    alias: {
      vscode: fileURLToPath(new URL("test/vscode.ts", import.meta.url)),
    },
  },
  test: { setupFiles: ["@treefy/core/test/clean"], testTimeout: 30_000 },
});

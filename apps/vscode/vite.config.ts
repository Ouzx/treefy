import { defineConfig } from "vite";

/**
 * The extension, which VS Code's extension host requires as CommonJS (build), and the preview's script, a plain one (--mode preview).
 * The extension runs on Node: its built-ins and VS Code's API come from the host, the rest is bundled in.
 */
export default defineConfig(({ mode }) => ({
  build: {
    emptyOutDir: mode !== "preview",
    lib:
      mode === "preview"
        ? {
            entry: "src/preview.ts",
            fileName: () => "preview.js",
            formats: ["iife"],
            name: "treefy",
          }
        : {
            entry: "src/extension.ts",
            fileName: () => "extension.js",
            formats: ["cjs"],
          },
    minify: false,
    ...(mode !== "preview" && {
      rollupOptions: { external: ["vscode", /^node:/] },
      target: "node22",
    }),
  },
}));

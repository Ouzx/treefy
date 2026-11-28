import { defineConfig } from "vite";

/** The extension, which VS Code's extension host requires as CommonJS (build), and the preview's script, a plain one (--mode preview). */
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
  },
}));

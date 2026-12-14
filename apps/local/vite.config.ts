import { join } from "node:path";

import { defineConfig } from "vite";

const app = join(import.meta.dirname, "app");
const named = {
  assetFileNames: "[name]-[hash][extname]",
  chunkFileNames: "[name]-[hash].js",
  entryFileNames: "[name]-[hash].js",
};

/**
 * The app, Preact through Oxc's JSX: its page, with the highlighter's worker beside it as worker.js, each grammar a file of its own
 * that the worker reads the first time a file needs it; or, in `page` mode, the page a snapshot inlines, one script and one
 * stylesheet.
 */
export default defineConfig(({ mode }) => ({
  base: "./",
  build: {
    // A snapshot's page holds its fonts too, as data: it opens with nothing beside it
    assetsInlineLimit: mode === "page" ? 1_000_000 : undefined,
    // A snapshot's page holds every grammar
    chunkSizeWarningLimit: 2000,
    cssCodeSplit: mode !== "page",
    emptyOutDir: true,
    // The page preloads the chunks it imports; no import made later preloads anything, so the worker's code never reaches for a
    // document it hasn't
    modulePreload: {
      polyfill: false,
      resolveDependencies: (_file, deps, { hostType }) =>
        hostType === "html" ? deps : [],
    },
    outDir: join(import.meta.dirname, "dist", mode === "page" ? "page" : ""),
    rolldownOptions:
      mode === "page"
        ? { output: { ...named, codeSplitting: false } }
        : {
            input: {
              index: join(app, "index.html"),
              worker: join(app, "worker.ts"),
            },
            output: {
              ...named,
              entryFileNames: (chunk) =>
                chunk.name === "worker" ? "worker.js" : named.entryFileNames,
            },
          },
  },
  oxc: { jsx: { importSource: "preact", runtime: "automatic" } },
  root: app,
  // In dev, /@fs/ serves only what the app loads, never the rest of the checkout (apps/api/.dev.vars among it): no key guards
  // the page's files
  server: {
    fs: {
      allow: [
        import.meta.dirname,
        ...[
          "apps/cli/shared",
          "packages/core",
          "packages/look",
          "node_modules",
        ].map((p) => join(import.meta.dirname, "../..", p)),
      ],
    },
  },
}));

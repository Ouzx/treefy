import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  // `.astro` files too, through Oxfmt's bundled prettier-plugin-astro (needs `@astrojs/compiler-rs`).
  astro: true,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    // treefy's Markdown: Oxfmt's printer breaks its tables (`\\|`) and its fences in fences; its tree docs, the spec, the
    // design history and the skills (skills/sloth, linked into the user's own setup, is never edited here) stay as written
    "FORMAT.md",
    "design/**",
    "skills/**",
    "docs/{change,index,notes,pane,pr,reply,repo,review,tree,web}.md",
    // Orkide's flows, its tree docs
    "docs/flows/**",
    // The tree docs of treefy's own site
    "docs/{downloads,landing,pictures,publish-previews,site,try}.md",
    // Written by apps/local/icons.ts, and a table of every emoji GitHub knows
    "apps/local/app/lib/charmed.ts",
    "apps/local/emojis.json",
    // The tour's sample, as apps/local/sample.ts writes it
    "apps/local/app/sample.json",
  ],
  // Tailwind v4 reads the theme (custom utilities like `text-display`) from the stylesheet.
  sortTailwindcss: {
    ...(typeof ultracite.sortTailwindcss === "object"
      ? ultracite.sortTailwindcss
      : {}),
    attributes: ["class:list"],
    functions: [
      "clsx",
      "cva",
      "tw",
      "twMerge",
      "cn",
      "twJoin",
      "tv",
      "buttonVariants",
    ],
    stylesheet: "./packages/ui/src/styles/globals.css",
  },
});

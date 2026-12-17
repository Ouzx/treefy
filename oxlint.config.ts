import { defineConfig } from "oxlint";
import astro from "ultracite/oxlint/astro";
import core from "ultracite/oxlint/core";
import { jsPluginSettings, selectJsPlugins } from "ultracite/oxlint/js-plugins";
import react from "ultracite/oxlint/react";
import shadcn from "ultracite/oxlint/shadcn";
import vitest from "ultracite/oxlint/vitest";

const jsPlugins = selectJsPlugins(["react-doctor"]);

/** Generated sources are owned by their generators and must not be hand-edited to satisfy lint. */
const generated = [
  "packages/db/src/schema/auth.ts",
  "packages/i18n/src/paraglide/**",
  "**/worker-configuration.d.ts",
  "packages/ui/src/tokens/tokens.ts",
  "apps/local/app/shared/charmed.ts",
];

/** treefy's parts keep treefy's own rules (CLAUDE.md); Orkide's apps and packages keep Orkide's. */
const treefy = ["apps/cli/**", "apps/local/**", "packages/core/**", "mod/**"];

/**
 * Rules off for treefy's folders, rather than its working code rewritten: treefy's parts keep treefy's own rules (CLAUDE.md).
 * Each group says why.
 */
const treefyRules = [
  {
    // Key order is meaning in treefy's code: tables read in order, JSON written in order, orderings.
    files: treefy,
    rules: {
      "eslint/sort-keys": "off",
    },
  },
  {
    // The local app is Preact with a stylesheet of its own, not React, Tailwind or shadcn.
    files: treefy,
    rules: {
      "react-doctor/async-await-in-loop": "off",
      "react-doctor/async-defer-await": "off",
      "react-doctor/effect-needs-cleanup": "off",
      "react-doctor/js-cache-property-access": "off",
      "react-doctor/js-combine-iterations": "off",
      "react-doctor/js-index-maps": "off",
      "react-doctor/js-set-map-lookups": "off",
      "react-doctor/no-adjust-state-on-prop-change": "off",
      "react-doctor/no-array-index-as-key": "off",
      "react-doctor/no-barrel-import": "off",
      "react-doctor/no-derived-useState": "off",
      "react-doctor/no-effect-chain": "off",
      "react-doctor/no-giant-component": "off",
      "react-doctor/no-json-parse-stringify-clone": "off",
      "react-doctor/prefer-html-dialog": "off",
      "react-doctor/prefer-module-scope-pure-function": "off",
      "react-doctor/prefer-module-scope-static-value": "off",
      "react-doctor/rerender-lazy-state-init": "off",
      "react-doctor/rerender-state-only-in-handlers": "off",
      "react-doctor/server-sequential-independent-await": "off",
      "react-hooks/exhaustive-deps": "off",
      "react/function-component-definition": "off",
      "react/globals": "off",
      "react/hook-use-state": "off",
      "react/immutability": "off",
      "react/jsx-handler-names": "off",
      "react/jsx-key": "off",
      "react/jsx-no-useless-fragment": "off",
      "react/no-danger": "off",
      "react/no-object-type-as-default-prop": "off",
      "react/no-unescaped-entities": "off",
      "react/no-unstable-nested-components": "off",
      "react/purity": "off",
      "react/todo": "off",
      "shadcn/no-inline-styles": "off",
      "shadcn/no-unknown-classes": "off",
    },
  },
  {
    // The app's keyboard model is its own (keys on rows, panes and the box); these would have every control rewritten.
    files: treefy,
    rules: {
      "jsx-a11y/click-events-have-key-events": "off",
      "jsx-a11y/control-has-associated-label": "off",
      "jsx-a11y/interactive-supports-focus": "off",
      "jsx-a11y/mouse-events-have-key-events": "off",
      "jsx-a11y/no-static-element-interactions": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
    },
  },
  {
    // Their fixes change what the code does: an in-place sort or reverse, a handler set rather than added, a node returned, a surrogate pair, a coercion, a regex read in another mode, a worker's postMessage, an async dropped, an assignment to .at() or a list with no .at(), a renamed catch shadowing a name, a list turned into a set.
    files: treefy,
    rules: {
      "eslint/eqeqeq": "off",
      "eslint/no-eq-null": "off",
      "eslint/require-await": "off",
      "eslint/require-unicode-regexp": "off",
      "promise/prefer-catch": "off",
      "typescript/consistent-type-definitions": "off",
      "typescript/method-signature-style": "off",
      "unicorn/catch-error-name": "off",
      "unicorn/no-array-reverse": "off",
      "unicorn/no-array-sort": "off",
      "unicorn/no-useless-collection-argument": "off",
      "unicorn/no-useless-undefined": "off",
      "unicorn/prefer-add-event-listener": "off",
      "unicorn/prefer-at": "off",
      "unicorn/prefer-code-point": "off",
      "unicorn/prefer-dom-node-append": "off",
      "unicorn/prefer-dom-node-dataset": "off",
      "unicorn/prefer-math-trunc": "off",
      "unicorn/prefer-number-properties": "off",
      "unicorn/prefer-query-selector": "off",
      "unicorn/prefer-set-has": "off",
      "unicorn/prefer-spread": "off",
      "unicorn/prefer-structured-clone": "off",
      "unicorn/require-post-message-target-origin": "off",
    },
  },
  {
    // treefy's style, kept rather than rewritten: function declarations, ! after a checked index, comma and void expressions, nested ternaries, awaits that run in order, helpers where they're used, files named for their component, the CLI's and the scripts' output on the console, a type imported and re-exported.
    files: treefy,
    rules: {
      "eslint/complexity": "off",
      "eslint/default-case": "off",
      "eslint/func-style": "off",
      "eslint/no-await-in-loop": "off",
      "eslint/no-bitwise": "off",
      "eslint/no-control-regex": "off",
      "eslint/no-empty": "off",
      "eslint/no-empty-function": "off",
      "eslint/no-inline-comments": "off",
      "eslint/no-loop-func": "off",
      "eslint/no-multi-assign": "off",
      "eslint/no-nested-ternary": "off",
      "eslint/no-param-reassign": "off",
      "eslint/no-plusplus": "off",
      "eslint/no-promise-executor-return": "off",
      "eslint/no-return-assign": "off",
      "eslint/no-script-url": "off",
      "eslint/no-sequences": "off",
      "eslint/no-shadow": "off",
      "eslint/no-template-curly-in-string": "off",
      "eslint/no-unmodified-loop-condition": "off",
      "eslint/no-unused-expressions": "off",
      "eslint/no-use-before-define": "off",
      "eslint/no-void": "off",
      "eslint/prefer-destructuring": "off",
      "eslint/prefer-named-capture-group": "off",
      "import/no-cycle": "off",
      "import/unambiguous": "off",
      "no-console": "off",
      "node/callback-return": "off",
      "oxc/erasing-op": "off",
      "oxc/no-accumulating-spread": "off",
      "promise/avoid-new": "off",
      "promise/no-nesting": "off",
      "promise/no-return-wrap": "off",
      "promise/param-names": "off",
      "promise/prefer-await-to-callbacks": "off",
      "promise/prefer-await-to-then": "off",
      "typescript/no-dynamic-delete": "off",
      "typescript/no-explicit-any": "off",
      "typescript/no-non-null-assertion": "off",
      "typescript/prefer-for-of": "off",
      "unicorn/consistent-function-scoping": "off",
      "unicorn/custom-error-definition": "off",
      "unicorn/filename-case": "off",
      "unicorn/import-style": "off",
      "unicorn/new-for-builtins": "off",
      "unicorn/no-array-fill-with-reference-type": "off",
      "unicorn/no-array-for-each": "off",
      "unicorn/no-array-reduce": "off",
      "unicorn/no-await-expression-member": "off",
      "unicorn/no-immediate-mutation": "off",
      "unicorn/no-magic-array-flat-depth": "off",
      "unicorn/no-new-array": "off",
      "unicorn/no-object-as-default-parameter": "off",
      "unicorn/prefer-array-flat-map": "off",
      "unicorn/prefer-array-some": "off",
      "unicorn/prefer-export-from": "off",
      "unicorn/prefer-module": "off",
    },
  },
  {
    // Rules new with Ultracite 8 and react-doctor 0.9.23, read against treefy's code and kept off rather than the working, tested code rewritten:
    // the promises are handled by a rejection callback, a .catch or on purpose left to run; the refs are Preact's own handler tables set in
    // render and read in events; the Maps and lists are read where a key or match is known to be there; the JSON read is the app's own; the
    // swaps and drags are written as they read; the app has no server rendering, so its window and navigator are always there.
    files: treefy,
    rules: {
      "promise/always-return": "off",
      "promise/catch-or-return": "off",
      "react-doctor/no-boolean-toggle-without-functional-update": "off",
      "react-doctor/no-floating-then-in-jsx-handler": "off",
      "react-doctor/no-non-null-assertion-on-maybe-undefined-result": "off",
      "react-doctor/no-ref-current-in-render": "off",
      "react-doctor/no-set-state-after-await-in-effect": "off",
      "react-doctor/no-side-effect-in-state-updater-function": "off",
      "react-doctor/no-unguarded-browser-global-at-module-scope": "off",
      "react-doctor/no-unguarded-browser-global-in-render-or-hook-init": "off",
      "react-doctor/no-unsafe-json-parse": "off",
      "unicorn/no-unreadable-array-destructuring": "off",
    },
  },
  {
    // treefy's tests as written: `test` at the top, many expects to a case, expects in branches and loops, a message after
    // the value; toEqual, toBe(true) and expect(await …) kept, as toStrictEqual, toBeTruthy and .resolves test something else.
    // The mod's tests are claude plugin test's, with a test and an expect of their own.
    files: treefy,
    plugins: ["vitest"],
    rules: {
      "vitest/consistent-test-it": "off",
      "vitest/expect-expect": "off",
      "vitest/max-expects": "off",
      "vitest/no-conditional-expect": "off",
      "vitest/prefer-describe-function-title": "off",
      "vitest/prefer-each": "off",
      "vitest/prefer-expect-resolves": "off",
      "vitest/prefer-importing-vitest-globals": "off",
      "vitest/prefer-strict-equal": "off",
      "vitest/prefer-to-be-falsy": "off",
      "vitest/prefer-to-be-truthy": "off",
      "vitest/require-to-throw-message": "off",
      "vitest/require-top-level-describe": "off",
      "vitest/valid-expect": "off",
    },
  },
  {
    // A name starting with _ is there to be ignored.
    files: treefy,
    rules: {
      "eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          ignoreRestSiblings: true,
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
];

export default defineConfig({
  extends: [core, react, astro, vitest, shadcn, jsPlugins],
  ignorePatterns: [...(core.ignorePatterns ?? []), ...generated],
  jsPlugins: [...(jsPlugins.jsPlugins ?? []), ...(shadcn.jsPlugins ?? [])],
  overrides: [
    {
      // Hono/Astro middleware call `await next()` and then continue; that is not a Node callback.
      files: ["apps/**", "packages/**"],
      rules: { "node/callback-return": "off" },
    },
    {
      // Column order in a table definition is the DDL column order; it is meaningful, not alphabetical.
      files: ["packages/db/src/schema/**", "packages/db/src/columns.ts"],
      rules: { "eslint/sort-keys": "off" },
    },
    {
      // Drizzle needs one module exposing every table (drizzle-kit, relations, auth adapter).
      files: ["packages/db/src/schema/index.ts"],
      rules: { "oxc/no-barrel-file": "off" },
    },
    {
      // shadcn registry code keeps its upstream shape, so `shadcn add --diff` stays readable.
      files: ["packages/ui/src/shadcn/**"],
      rules: {
        "eslint/eqeqeq": "off",
        "eslint/func-style": "off",
        "eslint/sort-keys": "off",
        "jsx-a11y/label-has-associated-control": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "react-doctor/no-array-index-as-key": "off",
        "react/function-component-definition": "off",
        "shadcn/no-arbitrary-values": "off",
        "shadcn/no-restyle": "off",
        // Parked (components.md): it may name utilities of the previous look that no longer exist.
        "shadcn/no-unknown-classes": "off",
      },
    },
    {
      // Playwright specs import `test`/`expect` from `@playwright/test`, not from Vitest.
      files: ["apps/web/e2e/**"],
      plugins: ["vitest"],
      rules: {
        "vitest/prefer-each": "off",
        "vitest/prefer-importing-vitest-globals": "off",
      },
    },
    {
      // Polling for readiness is inherently sequential.
      files: ["apps/web/scripts/preview-stack.ts"],
      rules: {
        "eslint/no-await-in-loop": "off",
        "promise/avoid-new": "off",
      },
    },
    {
      // Astro components are PascalCase by convention (`<BaseLayout>`, `<Seo>`).
      files: ["**/*.astro"],
      rules: { "unicorn/filename-case": "off" },
    },
    ...treefyRules,
  ],
  settings: jsPluginSettings,
});

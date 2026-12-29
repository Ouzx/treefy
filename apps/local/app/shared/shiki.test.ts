import { readFileSync } from "node:fs";
import { join } from "node:path";

import { bundledLanguages } from "shiki";
import { createHighlighterCore } from "shiki/core";
import dark from "shiki/dist/themes/github-dark-default.mjs";
import light from "shiki/dist/themes/github-light-default.mjs";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { expect, test } from "vitest";

import type { Tok } from "./highlight";
import { highlight } from "./shiki";

const app = (path: string) =>
  readFileSync(join(import.meta.dirname, "..", path), "utf-8");
const repo = (path: string) =>
  readFileSync(join(import.meta.dirname, "../../../..", path), "utf-8");

// treefy's code colors, as the sheet sets them on :root: each role a light and a dark
const root = /^:root\s*\{([^}]*)\}/m.exec(app("shared/palettes.css"))![1]!;
const roles = Object.fromEntries(
  [
    ...root.matchAll(
      /--(syn-[\w-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/g
    ),
  ].map(([, n, l, d]) => [n!, [l!, d!]])
);

/** Code in each language the app colors: the repo's own files where it has one, made-up lines where it hasn't. */
const SAMPLES: Record<string, string> = {
  typescript: app("store.ts"),
  tsx: app("modules/settings/Settings.tsx"),
  javascript:
    "// a note\nimport x from './x.js'\nexport default async function go(a = 1, { b } = {}) {\n  const re = /a+\\d/g; let s = `n ${a}`\n  return new Map([[1, true], [2, null]]).get(a) ?? x?.y\n}\nclass A extends B { #p = 1; static get q() { return this.#p } }\n<div className=\"a\">{b}</div>",
  css: app("shared/code.css"),
  json: repo("package.json"),
  markdown: repo("docs/decisions.md").split("\n").slice(0, 200).join("\n"),
  html: app("index.html"),
  yaml: repo("lefthook.yml"),
  shellscript: repo("scripts/install.sh"),
  python:
    '# a note\n@dataclass\nclass Cup(Base):\n    """A cup."""\n    size: int = 3\n    def pour(self, n: float) -> str:\n        return f"{n:.2f} {self.size!r}" if n > 0 else None\nprint(len([x ** 2 for x in range(10)]), True)',
  rust: "// a note\nuse std::fmt;\n#[derive(Debug)]\npub struct Cup<'a> { size: u8, name: &'a str }\nimpl fmt::Display for Cup<'_> {\n    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result { write!(f, \"{}\", self.size) }\n}\nconst MAX: u32 = 0xff; let r = Some(1).unwrap_or(2);",
  go: 'package main\n// a note\nimport "fmt"\ntype Cup struct { Size int `json:"size"` }\nfunc (c *Cup) Pour(n float64) (string, error) {\n\tconst max = 3\n\treturn fmt.Sprintf("%d", c.Size), nil\n}',
  csharp:
    '// a note\nusing System;\nnamespace Tea { [Serializable] public record Cup(int Size) { public string Pour(double n) => $"{n} {Size}"; } }\nvar list = new List<int> { 1, 2 }; if (list is null) throw new ArgumentException("x");',
  sql: "-- a note\nCREATE TABLE cups (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT 'tea');\nSELECT c.name, COUNT(*) FROM cups AS c WHERE c.id > 3 GROUP BY 1 ORDER BY 2 DESC;",
  toml: '# a note\n[tool.cup]\nname = "tea"\nsize = 3\nhot = true\nwhen = 2026-12-15\nlist = [1, 2.5, "x"]\n[[steps]]\nkey.dotted = { a = 1 }',
  xml: '<?xml version="1.0"?>\n<!-- a note -->\n<cups xmlns:t="urn:t"><cup size="3" t:hot="true">tea &amp; milk</cup><![CDATA[x < y]]></cups>',
};

/** GitHub's two themes, as the app colored code with before, every language the samples hold loaded, as the app's are by then. */
const gh = createHighlighterCore({
  themes: [light, dark],
  engine: createJavaScriptRegexEngine(),
  langs: Object.keys(SAMPLES).map((l) => bundledLanguages[l as never]),
});

/** Each character's color in light and dark, and its font style, as GitHub's two themes color a block. */
async function github(lang: string, code: string) {
  const s = await gh;
  const chars = (theme: string) =>
    s
      .codeToTokensBase(code, {
        lang,
        theme,
        tokenizeMaxLineLength: 2000,
        // Whole however slow the machine: past half a second on a line it would stop, as a grammar's rules are first compiled
        tokenizeTimeLimit: 0,
      })
      .map((line) =>
        line.flatMap((t) =>
          [...t.content].map(() => [t.color!.toLowerCase(), t.fontStyle ?? 0])
        )
      );
  return {
    light: chars("github-light-default"),
    dark: chars("github-dark-default"),
  };
}

/** Each character's color in light and dark, and its font style, as the app colors a block: its roles as treefy's palette sets them. */
async function ours(lang: string, code: string) {
  const lines: Tok[][] = [];
  // Once before, so its grammar's rules are compiled: under load that alone can take a line past the time it has
  await highlight(lang, code, () => {});
  await highlight(lang, code, (toks) => lines.push(...toks));
  const look = (style = "") => {
    const role = /color:var\(--(syn-[\w-]+)\)/.exec(style)?.[1] ?? "syn-fg";
    const font =
      (/font-style:italic/.test(style) ? 1 : 0) |
      (/font-weight:bold/.test(style) ? 2 : 0) |
      (/text-decoration:[^;]*underline/.test(style) ? 4 : 0) |
      (/text-decoration:[^;]*line-through/.test(style) ? 8 : 0);
    return { colors: roles[role]!, font };
  };
  const chars = (mode: 0 | 1) =>
    lines.map((line) =>
      line.flatMap((t) => {
        const { colors, font } = look(t.style);
        return [...t.text].map(() => [colors[mode], font]);
      })
    );
  return { light: chars(0), dark: chars(1) };
}

test("code is colored by roles, each a CSS variable a palette sets: treefy's give every character GitHub's color, light and dark, as before", async () => {
  expect(Object.keys(roles).toSorted()).toEqual(
    [
      "syn-comment",
      "syn-constant",
      "syn-fg",
      "syn-function",
      "syn-invalid",
      "syn-keyword",
      "syn-string",
      "syn-tag",
      "syn-type",
    ].toSorted()
  );
  // Every language loaded first, as GitHub's are: a Markdown fence is colored by its language's grammar once that is loaded
  for (const lang of Object.keys(SAMPLES)) {
    await highlight(lang, "a", () => {});
  }
  for (const [lang, code] of Object.entries(SAMPLES)) {
    const want = await github(lang, code);
    const got = await ours(lang, code);
    expect(got.light, `${lang}, light`).toEqual(want.light);
    expect(got.dark, `${lang}, dark`).toEqual(want.dark);
  }
});

test("a token's style names its role, never a color: one style for every theme and mode, so the worker's copy needs no theme", async () => {
  const toks: Tok[] = [];
  await highlight(
    "typescript",
    "export const a = 'b' // c",
    (c) => void toks.push(...c.flat())
  );
  const styles = toks.flatMap((t) => (t.style ? [t.style] : []));
  expect(styles.length).toBeGreaterThan(2);
  for (const s of styles) {
    expect(s).toMatch(/^color:var\(--syn-[a-z]+\)$/);
  }
});

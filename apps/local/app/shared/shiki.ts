import { createHighlighterCore } from "shiki/core";
import type {
  GrammarState,
  HighlighterCore,
  LanguageInput,
  ThemedToken,
} from "shiki/core";
import dark from "shiki/dist/themes/github-dark-default.mjs";
import light from "shiki/dist/themes/github-light-default.mjs";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

import type { Tok } from "./highlight";

/** Each language's grammar, read the first time a file needs it: in the build, a file of its own. HTML's brings JavaScript's and CSS's along, XML's Java's. */
const GRAMMARS: Record<string, LanguageInput> = {
  csharp: () => import("shiki/dist/langs/csharp.mjs"),
  css: () => import("shiki/dist/langs/css.mjs"),
  go: () => import("shiki/dist/langs/go.mjs"),
  html: () => import("shiki/dist/langs/html.mjs"),
  javascript: () => import("shiki/dist/langs/javascript.mjs"),
  json: () => import("shiki/dist/langs/json.mjs"),
  markdown: () => import("shiki/dist/langs/markdown.mjs"),
  python: () => import("shiki/dist/langs/python.mjs"),
  rust: () => import("shiki/dist/langs/rust.mjs"),
  shellscript: () => import("shiki/dist/langs/shellscript.mjs"),
  sql: () => import("shiki/dist/langs/sql.mjs"),
  toml: () => import("shiki/dist/langs/toml.mjs"),
  tsx: () => import("shiki/dist/langs/tsx.mjs"),
  typescript: () => import("shiki/dist/langs/typescript.mjs"),
  xml: () => import("shiki/dist/langs/xml.mjs"),
  yaml: () => import("shiki/dist/langs/yaml.mjs"),
};

/** The lines a chunk holds after the first, about 100 ms of coloring. */
const CHUNK = 1000;
/** A line this long or longer stays plain: minified code or data, which would hold up its chunk. */
const LONGEST = 2000;

let shiki: Promise<HighlighterCore> | undefined;
const loaded: Record<string, Promise<void>> = {};
/**
 * A token's inline style, its colors as CSS light-dark() and without Shiki's own custom properties; none for text in the theme's
 * own color (`plain`), which the code's own color draws (styles.css, .src), so a row holds fewer elements.
 */
const styleOf = (t: ThemedToken, plain: string) => {
  const css = Object.entries(t.htmlStyle ?? {}).filter(
    ([k]) => !k.startsWith("--")
  );
  return css.length === 1 &&
    css[0]![0] === "color" &&
    css[0]![1].toLowerCase() === plain
    ? undefined
    : css.map(([k, v]) => `${k}:${v}`).join(";") || undefined;
};

/** A line's tokens, those of one style in a row joined into one. */
const joined = (line: Tok[]) =>
  line.reduce<Tok[]>((out, t) => {
    const last = out.at(-1);
    if (last && last.style === t.style) {
      out[out.length - 1] = { ...last, text: last.text + t.text };
    } else {
      out.push(t);
    }
    return out;
  }, []);

/**
 * Code's lines as tokens, colored as VS Code's grammars and GitHub's themes read them, a chunk of lines at a time: the first
 * `first` lines, then CHUNK more each, each chunk going on from the grammar's state where the one before ended, so a comment or
 * a string over a boundary stays one. Each chunk is colored in a task of its own, so other work has its turn between them, and
 * goes to `each`. False for a language with no grammar.
 */
export async function highlight(
  lang: string,
  code: string,
  each: (toks: Tok[][]) => void,
  first = CHUNK
): Promise<boolean> {
  const grammar = GRAMMARS[lang];
  if (!grammar) {
    return false;
  }
  const s = await (shiki ??= createHighlighterCore({
    themes: [light, dark],
    engine: createJavaScriptRegexEngine(),
  }));
  await (loaded[lang] ??= s.loadLanguage(grammar));
  const lines = code.split("\n");
  let grammarState: GrammarState | undefined;
  for (let at = 0, size = first; at < lines.length; at += size, size = CHUNK) {
    await new Promise((turn) => setTimeout(turn, 0));
    const out = s.codeToTokens(lines.slice(at, at + size).join("\n"), {
      lang,
      themes: { light: "github-light-default", dark: "github-dark-default" },
      defaultColor: "light-dark()",
      grammarState,
      tokenizeMaxLineLength: LONGEST,
    });
    grammarState = out.grammarState;
    // The theme's own color, as Shiki names it: light-dark(#1f2328, #e6edf3), then its custom properties
    const plain = (out.fg ?? "").split(";")[0]!.toLowerCase();
    each(
      out.tokens.map((line) =>
        joined(line.map((t) => ({ text: t.content, style: styleOf(t, plain) })))
      )
    );
  }
  return true;
}

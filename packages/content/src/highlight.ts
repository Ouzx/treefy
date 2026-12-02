import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import ini from "highlight.js/lib/languages/ini";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

import { escapeHtml } from "./extensions.ts";

/**
 * Server-side highlighting for code blocks. Only these grammars are bundled, which keeps the
 * Worker small; their aliases (`ts`, `tsx`, `jsx`, `sh`, `html`, `toml`, `yml`, `py`, `rs`, …)
 * resolve too. Tokens come out as `hljs-*` classes, never inline styles, so the hashed CSP holds
 * and each skin colours them in CSS.
 */
const highlighter = hljs.newInstance();
for (const [name, grammar] of Object.entries({
  bash,
  css,
  diff,
  ini,
  javascript,
  json,
  markdown,
  python,
  rust,
  sql,
  typescript,
  xml,
  yaml,
})) {
  highlighter.registerLanguage(name, grammar);
}
highlighter.registerAliases(["shell"], { languageName: "bash" });

/** Whether a code block's language has a bundled grammar. */
export const isHighlightable = (language: unknown): language is string =>
  typeof language === "string" &&
  highlighter.getLanguage(language) !== undefined;

/**
 * A code block as HTML: highlighted when its language is known, otherwise plain escaped text.
 * Focusable, so a keyboard can scroll a line wider than the sheet (like `.table-scroll`).
 */
export const renderCodeBlock = (code: string, language: unknown): string =>
  isHighlightable(language)
    ? `<pre tabindex="0"><code class="language-${language}">${highlighter.highlight(code, { ignoreIllegals: true, language }).value}</code></pre>`
    : `<pre tabindex="0"><code>${escapeHtml(code)}</code></pre>`;

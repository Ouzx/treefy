import { readFileSync } from "node:fs";

import { expect, test } from "vitest";
import { OnigScanner, OnigString, loadWASM } from "vscode-oniguruma";
import { INITIAL, Registry, parseRawGrammar } from "vscode-textmate";

await loadWASM(
  readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"))
    .buffer as ArrayBuffer
);

const file = (name: string) => new URL(`../${name}`, import.meta.url).pathname;
/** VS Code's Markdown grammar, as far as the injection sees it: fenced code blocks, scoped as Markdown scopes them. */
const markdown = JSON.stringify({
  scopeName: "text.html.markdown",
  patterns: [
    {
      begin: "^(`{3,})(.*)$",
      end: "^\\1\\s*$",
      name: "markup.fenced_code.block.markdown",
    },
  ],
});
const injection = JSON.parse(readFileSync(file("package.json"), "utf-8"))
  .contributes.grammars[0];
const registry = new Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (s: string[]) => new OnigScanner(s),
    createOnigString: (s: string) => new OnigString(s),
  }),
  loadGrammar: async (scope) =>
    scope === "text.html.markdown"
      ? parseRawGrammar(markdown, "markdown.json")
      : scope === injection.scopeName
        ? parseRawGrammar(
            readFileSync(file(injection.path), "utf-8"),
            file(injection.path)
          )
        : null,
  getInjections: (scope) =>
    injection.injectTo.includes(scope) ? [injection.scopeName] : undefined,
});
const grammar = (await registry.loadGrammar("text.html.markdown"))!;

/** Each line as pieces with the innermost treefy scope over them; neighbours with one scope merged, blank pieces left out. */
function colors(text: string) {
  let state = INITIAL;
  return text.split("\n").map((line) => {
    const { tokens, ruleStack } = grammar.tokenizeLine(line, state);
    state = ruleStack;
    const pieces: [string, string][] = [];
    for (const t of tokens) {
      const piece = line.slice(t.startIndex, t.endIndex);
      const scope = t.scopes.findLast((s) => s.endsWith(".treefy")) ?? "";
      if (pieces.at(-1)?.[1] === scope) {
        pieces.at(-1)![0] += piece;
      } else {
        pieces.push([piece, scope]);
      }
    }
    return pieces.filter(([piece]) => piece.trim());
  });
}

const fence = (...lines: string[]) =>
  colors(["```text", ...lines, "```"].join("\n")).slice(1, -1);

test("rails and branches have their own scope; steps, arrows and outcomes get theirs", () => {
  expect(fence("├── 1. success → mark files copied → next")[0]).toEqual([
    ["├──", "punctuation.definition.tree.treefy"],
    ["1.", "constant.numeric.step.treefy"],
    [" success ", ""],
    ["→", "keyword.control.arrow.treefy"],
    ["mark files copied", "entity.name.type.outcome.treefy"],
    ["→", "keyword.control.arrow.treefy"],
    ["next", "entity.name.type.outcome.treefy"],
  ]);
});

test("a leader label, its dots and the description", () => {
  expect(fence("│   ├── real copy ...... VERIFIED")[0]).toEqual([
    ["│   ├──", "punctuation.definition.tree.treefy"],
    ["real copy", "variable.other.label.treefy"],
    [" ...... ", "punctuation.separator.leader.treefy"],
    ["VERIFIED", ""],
  ]);
});

test("cross-links, markers, quotes, code, asides, code references and numbers", () => {
  expect(
    fence('    └── ② sent "x" → `run()` (once) ← see #42 or src/job.ts:120')[0]
  ).toEqual([
    ["    └──", "punctuation.definition.tree.treefy"],
    ["②", "entity.name.tag.marker.treefy"],
    [" sent ", ""],
    ['"x"', "string.quoted.double.treefy"],
    ["→", "keyword.control.arrow.treefy"],
    ["`run()`", "markup.inline.raw.treefy"],
    ["(once)", "comment.block.aside.treefy"],
    ["←", "keyword.control.arrow.treefy"],
    [" see ", "markup.italic.xref.treefy"],
    ["#42", "constant.numeric.ref.treefy"],
    [" or ", "markup.italic.xref.treefy"],
    ["src/job.ts:120", "markup.underline.link.treefy"],
  ]);
});

test("notes under a rail: arrows inside an aside stay in it; alternatives split by a bar", () => {
  const [aside, alt] = fence(
    "│         (spare → placeholder; 90210)",
    "│     → landed: read it │ not landed: send it"
  );
  expect(aside).toEqual([
    ["│         ", "punctuation.definition.tree.treefy"],
    ["(spare ", "comment.block.aside.treefy"],
    ["→", "keyword.control.arrow.treefy"],
    [" placeholder; ", "comment.block.aside.treefy"],
    ["90210", "constant.numeric.ref.treefy"],
    [")", "comment.block.aside.treefy"],
  ]);
  expect(alt).toContainEqual(["│", "keyword.control.alternative.treefy"]);
});

test("the legend names its markers", () => {
  expect(fence("Legend: ① first · ② second")[0]!.slice(0, 2)).toEqual([
    ["Legend:", "keyword.other.legend.treefy"],
    ["①", "entity.name.tag.marker.treefy"],
  ]);
});

test("only tree lines in fences are colored: not prose, not other code", () => {
  expect(
    colors('├── a → b\n```js\nconst f = (a) => "x" // 1234\n```')
      .flat()
      .filter(([, scope]) => scope)
  ).toEqual([]);
});

test("code references: a long run of ~ colors fast, and a link never starts inside a path", () => {
  const started = performance.now();
  fence(`└── a ${"~".repeat(50_000)} b`);
  expect(performance.now() - started).toBeLessThan(1000);
  const [line] = fence(
    "└── app/[slug]/page.tsx:12 and pkg@2/x.ts:1 and a+b/c.ts:2"
  );
  expect(
    line!.filter(([, scope]) => scope === "markup.underline.link.treefy")
  ).toEqual([]);
});

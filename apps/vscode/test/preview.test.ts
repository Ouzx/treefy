import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { expect, test } from "vitest";

GlobalRegistrator.register();
const { mount } = await import("../src/preview");

const sample = (name: string) =>
  readFileSync(
    new URL(`../../../packages/core/test/samples/${name}`, import.meta.url),
    "utf-8"
  );
const t = (...lines: string[]) => lines.join("\n");

/** A tree block as the markdown-it plugin writes it, drawn by the preview script. */
function draw(src: string, info = "text") {
  const block = document.createElement("div");
  block.dataset.treefy = `\`\`\`${info}\n${src}`;
  block.innerHTML = "<pre><code>the code block</code></pre>";
  document.body.replaceChildren(block);
  mount(block);
  return block;
}

/** The text of each line on screen, top to bottom. */
const rows = (el: Element) =>
  [...el.querySelectorAll(".tf-row .tf-txt")].map((x) => x.textContent!.trim());

test("draws a tree block from its source, in place of the code block", () => {
  const block = draw(sample("format.txt"));
  expect(block.hasAttribute("data-treefy")).toBe(false);
  expect(block.querySelector(":scope > pre")).toBeNull();
  expect(rows(block)).toEqual([
    "Upload job outcome",
    "success → mark files copied",
    "real copy ...... VERIFIED",
    "spare / empty ...... log line only",
    "failed → alert",
    "2 nothing sent → slots handed back ← see the nightly retry",
  ]);
  expect(
    [...block.querySelectorAll(".tf-row")].map((r) =>
      r.getAttribute("aria-level")
    )
  ).toEqual(["1", "2", "3", "3", "2", "3"]);
  expect(
    [...block.querySelectorAll(".tf-note")].map((x) => x.textContent)
  ).toEqual(["(spare → placeholder; real → requeued)"]);
});

test("marks get their own look: steps, outcomes, cross-links, leaders, markers named by the legend", () => {
  const [, success, real, spare, , sent] = draw(
    sample("format.txt")
  ).querySelectorAll(".tf-row");
  expect(success!.querySelector(".tf-step")!.textContent).toBe("1");
  expect(success!.querySelector(".tf-arrow + .tf-outcome")!.textContent).toBe(
    "mark files copied"
  );
  expect(sent!.querySelector(".tf-xref")!.textContent).toBe(
    " ← see the nightly retry"
  );
  expect(
    [real, spare].map(
      (r) => r!.querySelector<HTMLElement>(".tf-label")!.style.minWidth
    )
  ).toEqual(["13ch", "13ch"]);
  const badge = sent!.querySelector<HTMLElement>(".tf-marker")!;
  expect([badge.textContent, badge.title]).toEqual(["2", "second fix"]);
});

test("a gap spaces a line from the one above; branches with no root line hang from the top", () => {
  const block = draw(t("├── a", "│", "└── b"));
  expect(rows(block)).toEqual(["a", "b"]);
  expect(
    [...block.querySelectorAll(".tf-node")].map((n) => n.className)
  ).toEqual(["tf-node tf-d0 tf-bare", "tf-node tf-d1", "tf-node tf-d1 tf-gap"]);
});

test("code is a chip, and a code reference a link that opens the file at its line", () => {
  const block = draw(
    t(
      "Root",
      "├── calls `run(x)` from src/jobs/outcome.ts:42",
      "└── then `alerts.ts#notify`"
    )
  );
  expect(block.querySelector("code")!.textContent).toBe("run(x)");
  expect(
    [...block.querySelectorAll(".tf-tree a")].map((a) => [
      a.getAttribute("href"),
      a.textContent,
    ])
  ).toEqual([
    ["/src/jobs/outcome.ts#L42", "src/jobs/outcome.ts:42"],
    ["/alerts.ts", "alerts.ts#notify"],
  ]);
});

test("tree text never becomes markup", () => {
  const block = draw(
    t("Root", "└── <img src=x onerror=alert(1)> & <b>bold</b>")
  );
  expect(block.querySelector("img, b")).toBeNull();
  expect(rows(block)[1]).toBe("<img src=x onerror=alert(1)> & <b>bold</b>");
});

const deep = t(
  "Root",
  "├── a",
  "│   ├── a1",
  "│   │   └── a11",
  "│   └── a2",
  "└── b",
  "    └── b1",
  "        └── b11",
  "            └── b111"
);

/** Each line on screen, with how many lines it holds when closed. */
const shown = (el: Element) =>
  [...el.querySelectorAll(".tf-row")].map((r) => {
    const n = r.querySelector(".tf-count")?.textContent;
    return (
      r.querySelector(".tf-txt")!.textContent!.trim() + (n ? ` +${n}` : "")
    );
  });
const row = (el: Element, text: string) =>
  [...el.querySelectorAll<HTMLElement>(".tf-row")].find(
    (r) => r.querySelector(".tf-txt")!.textContent!.trim() === text
  )!;
const press = (el: Element, key: string) =>
  el
    .querySelector(".tf-tree")!
    .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
const button = (el: Element, text: string) =>
  [...el.querySelectorAll<HTMLElement>("button")].find(
    (b) => b.textContent === text
  )!;
const selected = (el: Element) =>
  el.querySelector(".tf-sel .tf-txt")?.textContent;

test("fold: opens to 2 levels; a closed line shows how many lines it holds", () => {
  expect(shown(draw(deep))).toEqual(["Root", "a", "a1 +1", "a2", "b", "b1 +2"]);
});

test("fold: click a line to close it, again to open it", () => {
  const block = draw(deep);
  row(block, "a").click();
  expect(shown(block)).toEqual(["Root", "a +3", "b", "b1 +2"]);
  row(block, "a").click();
  expect(shown(block)).toEqual(["Root", "a", "a1 +1", "a2", "b", "b1 +2"]);
  row(block, "a2").click();
  expect([selected(block), shown(block)]).toEqual([
    "a2",
    ["Root", "a", "a1 +1", "a2", "b", "b1 +2"],
  ]);
});

test('fold: "Open to 1 / 2 / 3 / All" sets every line at once', () => {
  const block = draw(deep);
  button(block, "1").click();
  expect(shown(block)).toEqual(["Root", "a +3", "b +3"]);
  button(block, "3").click();
  expect(shown(block)).toEqual([
    "Root",
    "a",
    "a1",
    "a11",
    "a2",
    "b",
    "b1",
    "b11 +1",
  ]);
  button(block, "All").click();
  expect(shown(block)).toEqual([
    "Root",
    "a",
    "a1",
    "a11",
    "a2",
    "b",
    "b1",
    "b11",
    "b111",
  ]);
  button(block, "2").click();
  expect(shown(block)).toEqual(["Root", "a", "a1 +1", "a2", "b", "b1 +2"]);
});

test("fold: → opens the selected line or steps into it, ← closes it or steps out", () => {
  const block = draw(deep);
  row(block, "a").click();
  expect([selected(block), shown(block)]).toEqual([
    "a",
    ["Root", "a +3", "b", "b1 +2"],
  ]);
  press(block, "ArrowRight");
  expect(shown(block)).toEqual(["Root", "a", "a1 +1", "a2", "b", "b1 +2"]);
  press(block, "ArrowRight");
  expect(selected(block)).toBe("a1");
  press(block, "ArrowRight");
  expect(shown(block)).toEqual(["Root", "a", "a1", "a11", "a2", "b", "b1 +2"]);
  press(block, "ArrowLeft");
  expect(shown(block)).toEqual(["Root", "a", "a1 +1", "a2", "b", "b1 +2"]);
  press(block, "ArrowLeft");
  expect(selected(block)).toBe("a");
});

test("move: ↑ ↓ Home End select the lines on screen", () => {
  const block = draw(deep);
  press(block, "ArrowDown");
  expect(selected(block)).toBe("Root");
  for (const _ of [1, 2, 3]) {
    press(block, "ArrowDown");
  }
  expect(selected(block)).toBe("a2");
  press(block, "End");
  expect(selected(block)).toBe("b1");
  press(block, "ArrowDown");
  expect(selected(block)).toBe("b1");
  press(block, "ArrowUp");
  expect(selected(block)).toBe("b");
  press(block, "Home");
  expect(selected(block)).toBe("Root");
});

const path = (el: Element) =>
  [...el.querySelectorAll(".tf-path button")].map((b) => b.textContent);

test("path: the path from the root to the selected line sits above the tree; click a part to jump there", () => {
  const block = draw(deep);
  expect(path(block)).toEqual([]);
  row(block, "a1").click();
  row(block, "a11").click();
  expect(path(block)).toEqual(["Root", "a", "a1", "a11"]);
  expect(block.querySelector(".tf-path")!.nextElementSibling).toBe(
    block.querySelector(".tf-tree")
  );
  [...block.querySelectorAll<HTMLElement>(".tf-path button")][1]!.click();
  expect([selected(block), path(block)]).toEqual(["a", ["Root", "a"]]);
});

const search = (el: Element, query: string) => {
  const box = el.querySelector("input")!;
  box.value = query;
  box.dispatchEvent(new Event("input", { bubbles: true }));
};
const type = (el: Element, key: string) =>
  el
    .querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
const faded = (el: Element) =>
  [...el.querySelectorAll(".tf-row.tf-dim .tf-txt")].map((x) =>
    x.textContent!.trim()
  );
const marked = (el: Element) =>
  [...el.querySelectorAll("mark")].map((m) => m.textContent);

test("search: highlights matches in any case, opens their parents and fades the rest", () => {
  const block = draw(deep);
  search(block, "B11");
  expect(shown(block)).toEqual([
    "Root",
    "a",
    "a1 +1",
    "a2",
    "b",
    "b1",
    "b11",
    "b111",
  ]);
  expect(faded(block)).toEqual(["a", "a1", "a2"]);
  expect(marked(block)).toEqual(["b11", "b11"]);
  row(block, "b1").click();
  expect(shown(block)).toEqual(["Root", "a", "a1 +1", "a2", "b", "b1 +2"]);
});

test("search: reads notes, and code without its backticks", () => {
  const block = draw(sample("format.txt"));
  search(block, "placeholder;");
  expect(marked(block)).toEqual(["placeholder;"]);
  expect(faded(block)).toEqual([
    "success → mark files copied",
    "real copy ...... VERIFIED",
    "spare / empty ...... log line only",
  ]);
  const code = draw(t("Root", "├── calls `run(x)` here", "└── other"));
  search(code, "RUN(X) here");
  expect(faded(code)).toEqual(["other"]);
  search(code, "RUN(X)");
  expect(marked(code)).toEqual(["run(x)"]);
});

test("search: Enter jumps to the next match, Esc clears it and keeps the place", () => {
  const block = draw(deep);
  search(block, "b11");
  type(block, "Enter");
  expect(selected(block)).toBe("b11");
  type(block, "Enter");
  expect(selected(block)).toBe("b111");
  type(block, "Enter");
  expect(selected(block)).toBe("b11");
  type(block, "Escape");
  expect([
    block.querySelector("input")!.value,
    faded(block),
    marked(block),
  ]).toEqual(["", [], []]);
  expect(shown(block)).toEqual([
    "Root",
    "a",
    "a1 +1",
    "a2",
    "b",
    "b1",
    "b11",
    "b111",
  ]);
  expect(selected(block)).toBe("b11");
});

test("search: / from the tree goes to the search box", () => {
  const block = draw(deep);
  press(block, "/");
  expect(document.activeElement).toBe(block.querySelector("input"));
});

const flagged = t(
  "Legend: ① first · ② second",
  "Root",
  "├── a ①",
  "│   └── a1",
  "└── b",
  "    ├── b1 ②",
  "    └── b2 ① ②"
);
const chips = (el: Element) =>
  [...el.querySelectorAll(".tf-chip")].map((c) => [
    c.querySelector(".tf-marker")!.textContent,
    c.querySelector(".tf-name")!.textContent,
    c.querySelector(".tf-n")!.textContent,
    c.getAttribute("aria-pressed"),
  ]);
const chip = (el: Element, n: number) =>
  el.querySelectorAll<HTMLElement>(".tf-chip")[n - 1]!;

test("marker filter: a legend chip per marker, with its name and how many lines carry it", () => {
  expect(chips(draw(flagged))).toEqual([
    ["1", "first", "2", "false"],
    ["2", "second", "2", "false"],
  ]);
  expect(draw(deep).querySelector(".tf-chip")).toBeNull();
});

test("marker filter: a chip keeps only the lines with its marker; with a search, both must hold", () => {
  const block = draw(flagged);
  chip(block, 2).click();
  expect([faded(block), chips(block)[1]![3]]).toEqual([["a 1", "a1"], "true"]);
  chip(block, 1).click();
  expect(faded(block)).toEqual(["a1"]);
  search(block, "b2");
  expect(faded(block)).toEqual(["a 1", "a1", "b1 2"]);
  type(block, "Escape");
  expect([faded(block), chips(block).map((c) => c[3])]).toEqual([
    [],
    ["false", "false"],
  ]);
});

test("text view: the source in monospace with the same colors, and no folding", () => {
  const block = draw(sample("format.txt"));
  button(block, "Text").click();
  const text = block.querySelector("pre.tf-text")!;
  expect([
    block.querySelector(".tf")!.classList.contains("tf-raw"),
    button(block, "Text").getAttribute("aria-pressed"),
  ]).toEqual([true, "true"]);
  expect(text.textContent).toBe(sample("format.txt"));
  expect(
    [...text.querySelectorAll(".tf-rails")]
      .map((r) => r.textContent)
      .slice(2, 5)
  ).toEqual(["├── ", "│   ├── ", "│   └── "]);
  expect(
    [
      ".tf-step",
      ".tf-outcome",
      ".tf-xref",
      ".tf-label",
      ".tf-leader",
      ".tf-marker",
    ].map((s) => text.querySelector(s)!.textContent)
  ).toEqual([
    "1.",
    "mark files copied",
    " ← see the nightly retry",
    "real copy",
    " ...... ",
    "①",
  ]);
  expect(text.querySelector(".tf-fold, .tf-count, :scope > code")).toBeNull();
  button(block, "Text").click();
  expect(block.querySelector(".tf")!.classList.contains("tf-raw")).toBe(false);
});

test("copy: the block source as plain text", async () => {
  const copied: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (s: string) => void copied.push(s) },
  });
  const block = draw(
    sample("flow.diff.md").replaceAll(/^```diff\n|```\n$/g, ""),
    "diff"
  );
  button(block, "Copy").click();
  await sleep(0);
  expect(copied).toEqual([
    sample("flow.diff.md").replaceAll(/^```diff\n|```\n$/g, ""),
  ]);
  expect(block.querySelector(".tf-copy")!.textContent).toBe("Copied");
});

const diffed = sample("flow.diff.md").replaceAll(/^```diff\n|```\n$/g, "");
const changes = (el: Element, sel: string) =>
  [...el.querySelectorAll(sel)].map((x) =>
    (x.querySelector(".tf-txt") ?? x).textContent!.trim()
  );

test("changes: in a diff tree, added lines are marked green, removed lines red and struck through", () => {
  const block = draw(diffed, "diff");
  button(block, "All").click();
  expect(changes(block, ".tf-row.tf-add")).toEqual([
    "catch-up timer ... per region at catchUpHours (default 4 hours)",
    "2 died mid-send → look in the upload log for our upload",
    "any other error → held back; 2 saved as a drop right away",
    "spare / empty ... log line only",
    "2 nothing reached storage → every slot handed back",
  ]);
  expect(changes(block, ".tf-row.tf-del")).toEqual([
    "catch-up ........ per region at catchUpHours (default 4 hours)",
    "legacy bucket → use it until moved",
    "spare / empty ... no action",
  ]);
  expect([
    block.querySelectorAll(".tf-note.tf-add").length,
    changes(block, ".tf-note.tf-del"),
  ]).toEqual([
    6,
    [
      "(read-only after the move)",
      "so a parked placeholder beats the row before it",
    ],
  ]);
});

test("changes: a closed line is marked when something inside it changed", () => {
  expect(changes(draw(diffed, "diff"), ".tf-row:has(.tf-changed)")).toEqual([
    "a retry of the same job starts from its saved progress",
    "reading the result, per rejected file",
    "success → per file",
    "failed → alert ← alerts.ts#notify",
  ]);
});

test("changes: the text view keeps each diff mark and its color", () => {
  const text = draw(diffed, "diff").querySelector(".tf-text")!;
  expect([
    text.querySelectorAll(".tf-add").length,
    text.querySelectorAll(".tf-del").length,
  ]).toEqual([13, 6]);
  expect(text.querySelector(".tf-del")!.textContent).toBe(
    "-Legend: ① round 1 (fixes #12, #13)"
  );
});

test("draws the blocks the preview adds: at load and on each content update", () => {
  document.body.innerHTML =
    '<div data-treefy="```text\nRoot\n└── a"><pre></pre></div>';
  window.dispatchEvent(new Event("load"));
  expect(rows(document.body)).toEqual(["Root", "a"]);
  document.body.innerHTML =
    '<div data-treefy="```text\nRoot\n└── b"><pre></pre></div>';
  window.dispatchEvent(new CustomEvent("vscode.markdown.updateContent"));
  expect(rows(document.body)).toEqual(["Root", "b"]);
});

test("an edit elsewhere in the document leaves each tree as it was; an edit to the tree draws it afresh", () => {
  const page = (tree: string) =>
    `<p>intro</p><div data-treefy="\`\`\`text\n${tree}"><pre><code>${tree}</code></pre></div>`;
  const update = (html: string) => {
    document.body.innerHTML = html;
    window.dispatchEvent(new CustomEvent("vscode.markdown.updateContent"));
  };
  update(page(deep));
  row(document.body, "a").click();
  search(document.body, "b");
  update(page(deep).replace("intro", "intro, edited"));
  expect([
    shown(document.body),
    document.querySelector("input")!.value,
  ]).toEqual([["Root", "a +3", "b", "b1", "b11", "b111"], "b"]);
  update(page(deep.replace("b111", "b112")));
  expect([
    shown(document.body),
    document.querySelector("input")!.value,
  ]).toEqual([["Root", "a", "a1 +1", "a2", "b", "b1 +2"], ""]);
});

test("search: a highlight stays on its match after a letter whose lower case is longer (İ)", () => {
  const block = draw(t("Root", "└── İstanbul ofisi"));
  search(block, "ofis");
  expect(marked(block)).toEqual(["ofis"]);
  search(block, "İst");
  expect(marked(block)).toEqual(["İst"]);
});

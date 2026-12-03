import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

const css = readFileSync(join(import.meta.dirname, "styles.css"), "utf-8");
/** The declarations of a selector's first rule at the sheet's top level. */
const rule = (selector: string) =>
  new RegExp(`^${selector.replaceAll(".", "\\.")} \\{([^}]*)\\}`, "m").exec(
    css
  )?.[1];

test("a list of code cards, and a card's body, size their column to the pane, never to their widest line", () => {
  // A card clips its lines (overflow: clip), which leaves its minimum width its content's: an auto or 1fr column would grow to a
  // long line once it is drawn, as cards are while they near the view, and keep that width when the pane shrinks back
  for (const s of [".chglist", ".cbody"]) {
    expect(rule(s), s).toContain("grid-template-columns: minmax(0, 1fr);");
  }
});

test("a menu is never wider than the screen less a gutter each side, so a phone never scrolls it off", () => {
  expect(rule(".menu")).toContain("max-width: min(380px, calc(100vw - 32px));");
  expect(rule(".menu")).toContain("min-width: min(260px, calc(100vw - 32px));");
});

test("toasts are quiet: bottom left, small, on the app's glass, and they take no clicks", () => {
  const box = rule(".toasts")!;
  expect(box).toContain("left: max(16px, env(safe-area-inset-left, 0px));");
  expect(box).not.toContain("translate");
  expect(box).toContain("pointer-events: none;");
  const t = rule(".toast")!;
  expect(t).toContain("background: var(--glass);");
  expect(t).toContain("font-size: var(--text-sm);");
  expect(t).not.toContain("background: var(--fg)");
});

test("a reviewed change's code reads as clearly as any other: only its header turns green", () => {
  expect(css).not.toMatch(/\.chg\.done \.lines \{[^}]*opacity/);
  expect(css).not.toMatch(/\.chg\.done \.fp \{/);
});

test("a change's check at the right takes the header's right end, as the left one takes its left", () => {
  expect(rule(".chz.end")).toContain("margin: -8px -12px -8px 0;");
});

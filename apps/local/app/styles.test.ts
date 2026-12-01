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

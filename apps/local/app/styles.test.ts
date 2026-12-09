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

test("your agent's marks, the edge down its lines and its popover wear its own color, never a call's diff color, and nothing else wears it (ADR-079)", () => {
  const tokens = readFileSync(
    join(import.meta.dirname, "../../../packages/look/tokens.css"),
    "utf-8"
  );
  // Set for light, the system's dark and the dark picked, each a hex no other token has
  const hexes = [...tokens.matchAll(/--agent: (#[0-9a-f]{6});/g)].map(
    (m) => m[1]!
  );
  expect(hexes).toHaveLength(3);
  for (const h of new Set(hexes)) {
    expect(tokens.split(h).length - 1, h).toBe(
      hexes.filter((x) => x === h).length
    );
    expect(css, h).not.toContain(h);
  }
  // The mark's square, spark and edge are the agent's; its glyph keeps what the call says
  expect(rule(".call")).toContain("var(--agent)");
  expect(rule(".call.ok")).toContain("color: var(--green);");
  expect(rule(".call.ok")).not.toContain("background");
  // The popover is a plain surface, never tinted by the line it opens over or by the call
  expect(rule(".cpop")).toContain("background: var(--surface);");
  expect(css).not.toMatch(/\.cpop\.(x|ok|q|dq)\b/);
  // The lines it speaks of: its edge, lit without a hover; no amber stripe of a doubt's own
  expect(css).toMatch(
    /\.cl\.agt > \.ln:nth-child\(1 of \.ln\)[^{]*\{[^}]*var\(--agent/
  );
  expect(css).not.toMatch(/\.cl\.dbt\b/);
  // Only the agent's own things use it
  for (const [, sel] of css.matchAll(/^([^\n{}]+)\{[^}]*var\(--agent/gm)) {
    expect(sel, sel).toMatch(/call|cpop|agt|lcall/);
  }
});

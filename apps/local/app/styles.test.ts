import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

// The whole sheet: styles.css with each of its parts in place of its @import
const css = readFileSync(
  join(import.meta.dirname, "styles.css"),
  "utf-8"
).replaceAll(/^@import "(\.\/.+)";$/gm, (_, f: string) =>
  readFileSync(join(import.meta.dirname, f), "utf-8")
);
/** The declarations of a selector's first rule at the sheet's top level. */
const rule = (selector: string) =>
  new RegExp(`^${selector.replaceAll(".", "\\.")} \\{([^}]*)\\}`, "m").exec(
    css
  )?.[1];

test("a list of code cards, and a card's body, size their column to the pane, never to their widest line", () => {
  // A card clips its lines (overflow: clip), which leaves its minimum width its content's: an auto or 1fr column would grow to a
  // long line once it is drawn, as cards are while they near the view, and keep that width when the pane shrinks back
  expect(rule(".cbody")).toContain("grid-template-columns: minmax(0, 1fr);");
  // The list's cards are blocks, which its lines never widen; in a grid, a line drawn in one had all 1,500 measured again
  expect(rule(".chglist")).not.toContain("display:");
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

test("a change's check takes the header's right end, to its edge", () => {
  expect(rule(".chz")).toContain("margin: -8px -12px -8px 0;");
});

test("your agent's marks, the edge down its lines and its popover wear its own color, a call's mark its call's shade, and nothing else wears it (ADR-079)", () => {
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
  // The mark is the agent's by its shape, the dashed square with the spark, the spark always its color: ✓ and a doubt wholly in it,
  // ? in amber and ✗ in red, so a call reads by its color too, and never as your round check, never green (round 10, ADR-079)
  expect(rule(".call")).toContain("--call: var(--agent);");
  expect(rule(".call")).toContain("color: var(--call);");
  expect(rule(".call::after")).toContain("background: var(--agent);");
  expect(rule(".call.q")).toMatch(/--call: var\(--amber\)/);
  expect(rule(".call.x")).toMatch(/--call: var\(--red\)/);
  for (const [, sel, body] of css.matchAll(
    /^([^\n{}]*\.call\b[^\n{}]*)\{([^}]*)\}/gm
  )) {
    expect(body, sel).not.toMatch(/var\(--green/);
    if (/\.call(\.ok|\.dq)?\s*$|::after/.test(sel!.trim())) {
      expect(body, sel).not.toMatch(/var\(--(amber|red)/);
    }
  }
  // The lines a call covers, lit whole while their numbers or its mark are hovered, in its color
  expect(css).toMatch(/\.agtlit\b[^{]*\{[^}]*var\(--agent/);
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
    expect(sel, sel).toMatch(/call|cpop|agt|lcall|minimap|mm/);
  }
});

test("your agent's marks by call read in both themes: each glyph 3:1 or more against its mark's ground, ✗'s cut out of its fill too", () => {
  const tokens = readFileSync(
    join(import.meta.dirname, "../../../packages/look/tokens.css"),
    "utf-8"
  );
  const hex = (h: string) =>
    [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const lum = (c: number[]) => {
    const [r, g, b] = c.map((v) => {
      const x = v / 255;
      return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: number[], b: number[]) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x! + 0.05) / (y! + 0.05);
  };
  const mix = (a: number[], b: number[], p: number) =>
    a.map((v, i) => v * p + b[i]! * (1 - p));
  // Light, then the dark the system picks (each block's first --surface and colors)
  const blocks = tokens.split(/@media \(prefers-color-scheme: dark\)/);
  for (const block of blocks.slice(0, 2)) {
    const tok = (n: string) =>
      hex(new RegExp(`--${n}: (#[0-9a-f]{6});`).exec(block)![1]!);
    const surface = tok("surface");
    for (const call of ["agent", "amber", "red"]) {
      const c = tok(call);
      // The mark's ground: 12% of its color over the surface
      expect(ratio(c, mix(c, surface, 0.12)), call).toBeGreaterThanOrEqual(3);
    }
    // ✗: the glyph in the surface's color on the red fill
    expect(ratio(surface, tok("red"))).toBeGreaterThanOrEqual(3);
  }
});

test("code among words that came or went has their color, not its own grey", () => {
  expect(css).toMatch(
    /:is\(\.says, \.onetitle\) :is\(ins, del\) code,\n[^{]*\{\n {2}background: none;/
  );
});

test("the top bar is as wide as the window, so Overview's scrollbar moves nothing in it, and makes no other", () => {
  expect(rule(".topbar")).toContain("width: calc(100 * var(--vw));");
  expect(rule(".shell")).toContain("overflow: clip;");
});

test("no rule goes from an element to any after it (~ *): each card a scroll brings would have the page styled again", () => {
  const plain = css.replaceAll(/\/\*[\s\S]*?\*\//g, "");
  expect(plain.match(/^.*~ \*.*$/gm)).toBeNull();
});

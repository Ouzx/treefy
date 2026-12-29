import { OPTION_HUES, parse, STEP_HUES } from "@treefy/core";
import type { VNode } from "preact";
import { expect, test } from "vitest";

import { nudge, stopsOf, walk } from "./Modal";
import { pressKey } from "./Tip";

// The store, which a PR named in a tree is read from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { Spans, Words } = await import("./bits");
const prs = await import("./prs");
const store = await import("../store");

/** The spans a line draws as, first one first. */
const drawn = (line: string) =>
  (
    Spans({
      spans: parse(`Root\n└── ${line}`).roots[0]!.children[0]!.spans,
    }) as VNode<{
      children: VNode<Record<string, unknown>>[];
    }>
  ).props.children;

test("an option's letter and a step's number each draw as their own span, in their hue, the plugin's", () => {
  expect(drawn("B. Back off → slower")[0]!.props).toMatchObject({
    class: "s-option",
    style: { "--o": OPTION_HUES[1] },
    children: "B.",
  });
  const [step, words] = drawn("2. send it");
  expect(step!.props).toMatchObject({
    class: "s-step",
    style: { "--o": STEP_HUES[1] },
    children: "2.",
  });
  expect(words!.props.style).toEqual({ "--o": undefined });
});

test("a PR a tree names draws the mark of how its merging stands, where it's one of the PRs read, in a chip that opens its card; else its sign", () => {
  const p = {
    id: "pr:7",
    number: 7,
    head: "wt/send",
    base: "main",
    state: "open",
    merge: "ready",
  };
  store.name.value = "ws";
  prs.graph.value = {
    at: "ws",
    g: { base: "main", prs: [p], source: "github" },
  } as unknown as typeof prs.graph.value;
  const chip = (line: string) => {
    const v = drawn(line).find((x) => "c" in x.props)!;
    return (v.type as unknown as (p: object) => VNode<Record<string, unknown>>)(
      v.props
    ).props;
  };
  const one = chip("it waits for pr#7@wt/send");
  expect(one["data-git"]).toBe("pr#7@wt/send");
  expect(one.class).toContain("s-own");
  const [mark] = one.children as [VNode<{ prs: unknown[] }>];
  expect(mark.props.prs).toEqual([p]);
  expect(chip("it waits for pr#8").class).not.toContain("s-own");
  prs.graph.value = undefined;
  store.name.value = "";
});

test("pressKey presses the first control shown whose tip names the action, never a disabled or hidden one, and says whether it did", () => {
  const pressed: string[] = [];
  const el = (id: string, keys: string, more: object = {}) => ({
    dataset: { keys },
    disabled: false,
    getClientRects: () => [{}],
    click: () => pressed.push(id),
    ...more,
  });
  const root = {
    querySelectorAll: () => [
      el("hidden", "merge", { getClientRects: () => [] }),
      el("off", "merge", { disabled: true }),
      el("other", "cleanup"),
      el("merge", "note,merge"),
      el("second", "merge"),
    ],
  } as unknown as ParentNode;
  expect(pressKey("merge", root)).toBe(true);
  expect(pressed).toEqual(["merge"]);
  expect(pressKey("restack", root)).toBe(false);
  expect(pressKey("merge", null)).toBe(false);
});

/** A control as the moving keys see it: its tag and type, whether it shows and is enabled, the parts it's in, whether it's the option picked. */
const control = (
  id: string,
  o: {
    tag?: string;
    type?: string;
    off?: boolean;
    hidden?: boolean;
    in?: string[];
    pressed?: boolean;
  } = {}
) =>
  ({
    id,
    tagName: o.tag ?? "BUTTON",
    type: o.type ?? "button",
    isContentEditable: false,
    disabled: !!o.off,
    getClientRects: () => (o.hidden ? [] : [{}]),
    closest: (sel: string) =>
      sel.split(", ").find((s) => o.in?.includes(s)) ?? null,
    getAttribute: (name: string) =>
      name === "aria-pressed" && o.in?.includes(".seg")
        ? String(!!o.pressed)
        : null,
  }) as unknown as HTMLElement;

test("W and S in a dialog stop at each control shown, a row of options once, at the one picked; never its header, its tabs or a text field", () => {
  const all = [
    control("esc", { in: [".mh"] }),
    control("tab", { in: [".dtabs"] }),
    control("light", { in: [".seg"] }),
    control("dark", { in: [".seg"], pressed: true }),
    control("wrap"),
    control("size", { tag: "INPUT", type: "range" }),
    control("tick", { tag: "INPUT", type: "checkbox" }),
    control("name", { tag: "INPUT", type: "text" }),
    control("gone", { hidden: true }),
    control("busy", { off: true }),
    control("reset"),
  ];
  const root = { querySelectorAll: () => all } as unknown as ParentNode;
  expect(stopsOf(root).map((x) => (x as unknown as { id: string }).id)).toEqual(
    ["dark", "wrap", "size", "tick", "reset"]
  );
});

test("W and S walk the stops from the one focused, a row of options by any of its options, never past an end", () => {
  const focused: string[] = [];
  const seg = { contains: (x: unknown) => x === "light" || x === "dark" };
  const stop = (id: string, row?: typeof seg) =>
    ({
      focus: () => focused.push(id),
      scrollIntoView: () => {},
      closest: () => row ?? null,
      contains: (x: unknown) => x === id,
    }) as unknown as HTMLElement;
  const stops = [stop("dark", seg), stop("wrap"), stop("reset")];
  const at = (x: string) => x as unknown as Element;
  expect(walk(stops, true, at("light"))).toBe(true);
  expect(walk(stops, false, at("reset"))).toBe(true);
  expect(walk(stops, true, at("reset"))).toBe(false);
  expect(walk(stops, true, null)).toBe(true);
  expect(walk(stops, false, null)).toBe(true);
  expect(focused).toEqual(["wrap", "wrap", "dark", "reset"]);
});

test("A and D along the row picked: its options one along, a switch off or on, a slider a step; anything else isn't moved", () => {
  const clicked: string[] = [];
  const option = (id: string, pressed = false) => ({
    id,
    getAttribute: () => String(pressed),
    click: () => clicked.push(id),
    focus: () => {},
  });
  const options = [option("light"), option("dark", true), option("system")];
  const row = { querySelectorAll: () => options };
  const inRow = {
    ...options[1],
    closest: (s: string) => (s === ".seg" ? row : null),
  } as unknown as HTMLElement;
  expect(nudge(inRow, true)).toBe(true);
  expect(nudge(inRow, false)).toBe(true);
  expect(clicked).toEqual(["system", "light"]);

  const flip = (on: boolean) =>
    ({
      closest: () => null,
      getAttribute: (n: string) =>
        n === "role" ? "switch" : n === "aria-checked" ? String(on) : null,
      click: () => clicked.push(`switch ${on}`),
    }) as unknown as HTMLElement;
  clicked.length = 0;
  expect(nudge(flip(false), true)).toBe(true);
  expect(nudge(flip(true), true)).toBe(true);
  expect(nudge(flip(true), false)).toBe(true);
  expect(clicked).toEqual(["switch false", "switch true"]);

  const steps: string[] = [];
  const slider = {
    tagName: "INPUT",
    type: "range",
    closest: () => null,
    getAttribute: () => null,
    stepUp: () => steps.push("up"),
    stepDown: () => steps.push("down"),
    dispatchEvent: (e: Event) => steps.push(e.type),
  } as unknown as HTMLElement;
  expect(nudge(slider, true)).toBe(true);
  expect(nudge(slider, false)).toBe(true);
  expect(steps).toEqual(["up", "input", "down", "input"]);

  const button = {
    tagName: "BUTTON",
    closest: () => null,
    getAttribute: () => null,
  } as unknown as HTMLElement;
  expect(nudge(button, true)).toBe(false);
  expect(nudge(null, true)).toBe(false);
});

test("a name's code is drawn as code, without the backticks it's written in", () => {
  const drawn = (text: string) =>
    [Words({ text }).props.children].flat(3).map((x) => {
      const v = x as VNode<{ class?: string; children: string }> | string;
      return typeof v === "string" ? v : [v.props.class, v.props.children];
    });
  expect(drawn("`count` runs")).toEqual(["", ["s-code", "count"], " runs"]);
  expect(drawn("a ` alone")).toEqual(["a ` alone"]);
});

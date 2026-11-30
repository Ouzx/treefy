import { describe, expect, test } from "vitest";

import { caps, HELP, hit, isMac, keyed, KEYS, matches } from "./keys";
import type { Action } from "./keys";

/** A key press as a browser reports it. */
const press = (key: string, code: string, mods: Partial<KeyboardEvent> = {}) =>
  ({
    key,
    code,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...mods,
  }) as KeyboardEvent;

describe("the keys, as a game lays them out", () => {
  test("the number row picks the views, in the order the app shows them", () => {
    const views: Action[] = [
      "overview",
      "review",
      "wizard",
      "prs",
      "files",
      "docs",
    ];
    views.forEach((v, i) =>
      expect(hit(press(String(i + 1), `Digit${i + 1}`), v)).toBe(true)
    );
  });

  test("a letter matches where it sits, so W A S D stay together on any layout", () => {
    // AZERTY's Z sits where QWERTY's W does
    expect(hit(press("z", "KeyW"), "up")).toBe(true);
    expect(hit(press("w", "KeyZ"), "up")).toBe(false);
    expect(hit(press("ArrowUp", "ArrowUp"), "up")).toBe(true);
  });

  test("Shift is a key of its own: R approves, Shift and R requests changes", () => {
    expect(hit(press("r", "KeyR"), "approve")).toBe(true);
    expect(hit(press("R", "KeyR", { shiftKey: true }), "approve")).toBe(false);
    expect(hit(press("R", "KeyR", { shiftKey: true }), "changes")).toBe(true);
  });

  test("Mod is Ctrl or ⌘; a letter with Ctrl is never the bare letter's", () => {
    expect(hit(press("k", "KeyK", { ctrlKey: true }), "box")).toBe(true);
    expect(hit(press("k", "KeyK", { metaKey: true }), "box")).toBe(true);
    expect(hit(press("/", "Slash"), "box")).toBe(true);
    expect(hit(press("s", "KeyS", { ctrlKey: true }), "down")).toBe(false);
    expect(hit(press("ArrowLeft", "ArrowLeft", { altKey: true }), "out")).toBe(
      false
    );
    expect(hit(press("ArrowLeft", "ArrowLeft", { altKey: true }), "back")).toBe(
      true
    );
  });

  test("a mark typed with Shift matches by what it types; Space by its name", () => {
    expect(hit(press("?", "Slash", { shiftKey: true }), "help")).toBe(true);
    expect(hit(press(" ", "Space"), "act")).toBe(true);
    expect(matches(press("F12", "F12", { shiftKey: true }), "F12")).toBe(false);
    expect(matches(press("F12", "F12", { shiftKey: true }), "Shift+F12")).toBe(
      true
    );
  });

  test("each place's keys never share a key between two actions, the ones that work anywhere included", () => {
    const anywhere = HELP[0]![1].flatMap(([, a]) => a);
    for (const [place, rows] of HELP.slice(1)) {
      const owner = new Map<string, Action>();
      for (const a of new Set([...anywhere, ...rows.flatMap(([, x]) => x)])) {
        for (const c of KEYS[a]) {
          expect(owner.get(c) ?? a, `${place}: ${c}`).toBe(a);
          owner.set(c, a);
        }
      }
    }
  });

  test("Z and X fold Review's side panels; Shift and Z the tree beside the code, and the keys' dialog says so", () => {
    expect(KEYS.treePanel).toEqual(["Shift+Z"]);
    expect(hit(press("Z", "KeyZ", { shiftKey: true }), "treePanel")).toBe(true);
    expect(hit(press("z", "KeyZ"), "treePanel")).toBe(false);
    const review = HELP.find(([place]) => place === "Review")![1];
    expect(review.some(([, a]) => a.includes("treePanel"))).toBe(true);
  });

  test("N goes to the next thing to read first, in Review", () => {
    expect(hit(press("n", "KeyN"), "readFirst")).toBe(true);
    const review = HELP.find(([place]) => place === "Review")![1];
    expect(review.some(([, a]) => a.includes("readFirst"))).toBe(true);
  });

  test("C in the change picker opens or folds its recent commits, and the keys' dialog says so", () => {
    const picker = HELP.find(([place]) => place === "The change picker")![1];
    expect(picker).toEqual([
      ["The recent commits, folded or open", ["commits"]],
    ]);
    expect(KEYS.commits).toEqual(["C"]);
  });

  test("every action is in the keys' dialog", () => {
    const shown = new Set(
      HELP.flatMap(([, rows]) => rows.flatMap(([, a]) => a))
    );
    expect(Object.keys(KEYS).filter((a) => !shown.has(a as Action))).toEqual(
      []
    );
  });

  test("keys are drawn as the OS labels them: ⌘ ⌥ ⇧ on a Mac, Ctrl Alt Shift elsewhere", () => {
    expect(caps("Mod+Shift+F", true)).toEqual(["⌘", "⇧", "F"]);
    expect(caps("Mod+Shift+F", false)).toEqual(["Ctrl", "Shift", "F"]);
    expect(caps("Alt+ArrowLeft", true)).toEqual(["⌥", "←"]);
    expect(caps("Alt+ArrowLeft", false)).toEqual(["Alt", "←"]);
    expect(caps("Escape", false)).toEqual(["Esc"]);
    expect(isMac("MacIntel")).toBe(true);
    expect(isMac("macOS")).toBe(true);
    expect(isMac("Linux x86_64")).toBe(false);
    expect(isMac("Win32")).toBe(false);
  });

  test("keyed: a [[word]] that names no action stays as written, as a PR title or an agent's reply in a toast may hold one", () => {
    expect(keyed("[[constructor]]")).toEqual(["[[constructor]]"]);
    expect(keyed("handle [[wip]] marker, [[box]]")).toEqual([
      "handle ",
      "[[wip]]",
      " marker, ",
      { key: "box" },
    ]);
  });

  test("a sentence's keys come apart from its words, to draw as caps", () => {
    expect(keyed("Press [[review]] to review, [[box]].")).toEqual([
      "Press ",
      { key: "review" },
      " to review, ",
      { key: "box" },
      ".",
    ]);
  });
});

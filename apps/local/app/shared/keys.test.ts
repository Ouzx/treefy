import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import {
  cap,
  caps,
  enterOpens,
  controlOf,
  findKeys,
  HELP,
  hit,
  isMac,
  keyed,
  KEYS,
  matches,
  spaceDoes,
  stepFrom,
  stepTo,
  takesText,
  ticks,
  twice,
  which,
} from "./keys";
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
      "diff",
      "prs",
      "files",
      "docs",
    ];
    views.forEach((v, i) =>
      expect(hit(press(String(i + 1), `Digit${i + 1}`), v)).toBe(true)
    );
  });

  test("Diff, beside the Wizard: its cards take the keys Review's changes side does, and the keys' dialog says so", () => {
    const anywhere = HELP[0]![1].find(([, a]) => a.includes("overview"))!;
    expect(anywhere[1].indexOf("diff")).toBe(3);
    expect(anywhere[0]).toBe(
      "Overview, Review, Wizard, Diff, PRs, Files, Docs"
    );
    const diff = HELP.find(([place]) => place === "Diff")![1].flatMap(
      ([, a]) => a
    );
    expect(diff).toEqual(
      expect.arrayContaining([
        "up",
        "down",
        "act",
        "uncheck",
        "fold",
        "markNode",
        "unmarkNode",
        "moreUp",
        "moreDown",
        "split",
        "space",
        "sinceWhole",
        "filter",
        "rightPanel",
        "approve",
        "changes",
      ])
    );
  });

  test("a letter matches where it sits, so W A S D stay together on any layout", () => {
    // AZERTY's Z sits where QWERTY's W does
    expect(hit(press("z", "KeyW"), "up")).toBe(true);
    expect(hit(press("w", "KeyZ"), "up")).toBe(false);
  });

  test("W A S D move what's picked; the arrows scroll where it is, a few lines or, with Shift, a page", () => {
    expect(hit(press("ArrowUp", "ArrowUp"), "up")).toBe(false);
    expect(hit(press("ArrowLeft", "ArrowLeft"), "out")).toBe(false);
    expect(hit(press("ArrowUp", "ArrowUp"), "scrollUp")).toBe(true);
    expect(hit(press("ArrowDown", "ArrowDown"), "scrollDown")).toBe(true);
    expect(
      hit(press("ArrowDown", "ArrowDown", { shiftKey: true }), "pageDown")
    ).toBe(true);
    expect(
      hit(press("ArrowDown", "ArrowDown", { shiftKey: true }), "scrollDown")
    ).toBe(false);
    expect(hit(press("ArrowRight", "ArrowRight"), "scrollRight")).toBe(true);
  });

  test("Shift is a key of its own: R approves, Shift and R requests changes", () => {
    expect(hit(press("r", "KeyR"), "approve")).toBe(true);
    expect(hit(press("R", "KeyR", { shiftKey: true }), "approve")).toBe(false);
    expect(hit(press("R", "KeyR", { shiftKey: true }), "changes")).toBe(true);
  });

  test("a verdict takes a press of its own, never its key held down; W held down walks on", () => {
    const of = ["up", "approve", "changes"] as const;
    expect(which(press("r", "KeyR"), of)).toBe("approve");
    expect(which(press("r", "KeyR", { repeat: true }), of)).toBeUndefined();
    expect(
      which(press("R", "KeyR", { shiftKey: true, repeat: true }), of)
    ).toBeUndefined();
    expect(which(press("w", "KeyW", { repeat: true }), of)).toBe("up");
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

  test("the buttons ADR-046 left without a key have one, each in its place", () => {
    const at = (place: string) =>
      HELP.find(([p]) => p === place)![1].flatMap(([, a]) => a);
    // Anywhere: every node in full, the review session's new session and copy, which work in its field too, and the legend, which
    // every page has (ADR-079)
    expect(KEYS.details).toEqual(["Shift+E"]);
    expect(KEYS.newSession).toEqual(["Alt+T", "Alt+N"]);
    expect(KEYS.copyNotes).toEqual(["Mod+Enter"]);
    expect(KEYS.legend).toEqual(["H"]);
    expect(at("Anywhere")).toEqual(
      expect.arrayContaining(["details", "newSession", "copyNotes", "legend"])
    );
    expect(at("Review")).not.toContain("legend");
    // Review: the noise filter as Files' filter, the rounds by the commits, a flag's place; mark all is its button alone, as Shift
    // and Space folds
    expect(KEYS.filter).toEqual(["Shift+F"]);
    expect(KEYS.rounds).toEqual(["Shift+C"]);
    expect(KEYS.showFlag).toEqual(["Shift+Enter"]);
    expect(at("Review")).toEqual(
      expect.arrayContaining(["filter", "fold", "uncheck", "rounds"])
    );
    // A flag's place is the Flags tab's own, where Shift and Enter isn't the next node's
    expect(at("Review's Flags")).toEqual(
      expect.arrayContaining(["up", "down", "showFlag"])
    );
    // A PR's actions, the same keys on the PR side and on Overview's rows
    expect(KEYS.merge).toEqual(["Shift+M"]);
    expect(KEYS.cleanup).toEqual(["Shift+X"]);
    expect(KEYS.checkout).toEqual(["Shift+D"]);
    expect(KEYS.restack).toEqual(["Shift+B"]);
    expect(KEYS.github).toEqual(["Shift+G"]);
    expect(KEYS.link).toEqual(["Shift+A"]);
    expect(KEYS.reread).toEqual(["R"]);
    expect(at("PRs and Docs")).toEqual(
      expect.arrayContaining([
        "open",
        "merge",
        "cleanup",
        "checkout",
        "restack",
        "github",
        "link",
        "reread",
      ])
    );
    expect(at("Overview")).toEqual(
      expect.arrayContaining(["merge", "cleanup", "checkout"])
    );
    expect(hit(press(" ", "Space", { shiftKey: true }), "fold")).toBe(true);
    expect(hit(press(" ", "Space", { shiftKey: true }), "act")).toBe(false);
    expect(hit(press("Enter", "Enter", { ctrlKey: true }), "copyNotes")).toBe(
      true
    );
    expect(hit(press("Enter", "Enter", { shiftKey: true }), "showFlag")).toBe(
      true
    );
    expect(hit(press("Enter", "Enter", { shiftKey: true }), "open")).toBe(
      false
    );
    expect(hit(press("†", "KeyT", { altKey: true }), "newSession")).toBe(true);
    expect(hit(press("t", "KeyT", { altKey: true }), "session")).toBe(false);
  });

  test("Enter twice marks the whole node or step, Backspace twice unmarks it; with Shift once, the next or the one before (ADR-081)", () => {
    expect(KEYS.markNode).toEqual(["Enter"]);
    expect(KEYS.unmarkNode).toEqual(["Backspace"]);
    expect(KEYS.nextNode).toEqual(["Shift+Enter"]);
    expect(KEYS.prevNode).toEqual(["Shift+Backspace"]);
    const back = press("Backspace", "Backspace");
    expect(hit(back, "unmarkNode")).toBe(true);
    expect(hit(back, "prevNode")).toBe(false);
    expect(
      hit(press("Backspace", "Backspace", { shiftKey: true }), "prevNode")
    ).toBe(true);
    expect(hit(press("Enter", "Enter"), "markNode")).toBe(true);
    expect(hit(press("Enter", "Enter", { shiftKey: true }), "markNode")).toBe(
      false
    );
    expect(caps("Shift+Backspace", true)).toEqual(["⇧", "⌫"]);
    expect(caps("Shift+Backspace", false)).toEqual(["Shift", "Backspace"]);
    for (const place of ["Review", "Wizard"]) {
      expect(HELP.find(([p]) => p === place)![1].flatMap(([, a]) => a)).toEqual(
        expect.arrayContaining([
          "markNode",
          "unmarkNode",
          "nextNode",
          "prevNode",
          "fold",
        ])
      );
    }
  });

  test("Enter opens a row only while the keys focused it, and is then the row's alone; after a click it is the page's", () => {
    const ring = new Set<string>();
    let opened = 0;
    let stopped = 0;
    const e = {
      key: "Enter",
      currentTarget: {
        ownerDocument: {
          documentElement: {
            classList: { contains: (c: string) => ring.has(c) },
          },
        },
      },
      stopPropagation: () => stopped++,
    } as unknown as KeyboardEvent;
    enterOpens(e, () => opened++);
    expect([opened, stopped]).toEqual([0, 0]);
    ring.add("kb");
    enterOpens(e, () => opened++);
    expect([opened, stopped]).toEqual([1, 1]);
  });

  test("each of those buttons draws its key: the app's source names the action in a tip", () => {
    const ui = ["../modules", "."]
      .flatMap((d) =>
        readdirSync(join(import.meta.dirname, d), {
          recursive: true,
          encoding: "utf-8",
        })
          .filter((f) => f.endsWith(".tsx"))
          .map((f) => readFileSync(join(import.meta.dirname, d, f), "utf-8"))
      )
      .join("\n");
    for (const a of [
      "filter",
      "details",
      "legend",
      "showFlag",
      "merge",
      "cleanup",
      "checkout",
      "restack",
      "github",
      "link",
      "reread",
      "newSession",
      "copyNotes",
      "note",
      "open",
    ]) {
      expect(ui, a).toMatch(
        new RegExp(`tip\\((?:(?!tip\\(|\\)\\})[\\s\\S]){0,240}?"${a}"\\s*\\)`)
      );
    }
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
    // As it fits on a button: its signs, close; a key pressed twice says so
    expect(
      (["github", "newSession", "box", "nextNode", "markNode"] as const).map(
        (a) => [cap(a, false), cap(a, true)]
      )
    ).toEqual([
      ["⇧G", "⇧G"],
      ["Alt T", "⌥T"],
      ["Ctrl K", "⌘K"],
      ["⇧↵", "⇧↵"],
      ["↵×2", "↵×2"],
    ]);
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

describe("Space checks, and only checks", () => {
  test("Space marks; Shift and Space folds without marking; Ctrl and Space alone unmarks, ⌘ and Space being the Mac's search", () => {
    expect(hit(press(" ", "Space"), "act")).toBe(true);
    expect(hit(press(" ", "Space", { shiftKey: true }), "fold")).toBe(true);
    expect(hit(press(" ", "Space", { ctrlKey: true }), "uncheck")).toBe(true);
    expect(hit(press(" ", "Space", { metaKey: true }), "uncheck")).toBe(false);
    expect(hit(press(" ", "Space", { ctrlKey: true }), "act")).toBe(false);
    expect(caps("Ctrl+Space", true)).toEqual(["⌃", "Space"]);
    expect(caps("Ctrl+Space", false)).toEqual(["Ctrl", "Space"]);
  });

  test("undo and redo, as editors have them: Ctrl or ⌘ and Shift and Z, or Ctrl or ⌘ and Y", () => {
    expect(hit(press("z", "KeyZ", { ctrlKey: true }), "undo")).toBe(true);
    expect(
      hit(press("Z", "KeyZ", { ctrlKey: true, shiftKey: true }), "undo")
    ).toBe(false);
    expect(
      hit(press("Z", "KeyZ", { ctrlKey: true, shiftKey: true }), "redo")
    ).toBe(true);
    expect(
      hit(press("Z", "KeyZ", { metaKey: true, shiftKey: true }), "redo")
    ).toBe(true);
    expect(hit(press("y", "KeyY", { ctrlKey: true }), "redo")).toBe(true);
  });

  test("the function keys: F1 these keys, F2 settings, F3 the box; Ctrl or ⌘ and F searches the code", () => {
    expect(hit(press("F1", "F1"), "help")).toBe(true);
    expect(hit(press("?", "Slash", { shiftKey: true }), "help")).toBe(true);
    expect(hit(press("F2", "F2"), "settings")).toBe(true);
    expect(hit(press("F3", "F3"), "box")).toBe(true);
    expect(hit(press("f", "KeyF", { ctrlKey: true }), "searchCode")).toBe(true);
    expect(
      hit(press("F", "KeyF", { ctrlKey: true, shiftKey: true }), "searchCode")
    ).toBe(false);
  });
});

describe("Space twice: with the setting on, a second Space soon after unmarks what the first found reviewed", () => {
  const first = { what: "src/a.ts#0", at: 1000 };

  test("the same card or node within 400 ms is a second press", () => {
    expect(twice(first, "src/a.ts#0", 1250)).toBe(true);
    expect(twice(first, "src/a.ts#0", 1400)).toBe(true);
  });

  test("later, on another, or with no first press, it is a press of its own", () => {
    expect(twice(first, "src/a.ts#0", 1401)).toBe(false);
    expect(twice(first, "src/b.ts#0", 1100)).toBe(false);
    expect(twice(undefined, "src/a.ts#0", 1100)).toBe(false);
  });

  test("the keys' dialog and the keys' tour say so", () => {
    expect(
      HELP.find(([p]) => p === "Review")![1].some(
        ([label, a]) => /twice/i.test(label) && a.includes("act")
      )
    ).toBe(true);
  });
});

describe("What a Space does: with Double Space on, marking takes two as unmarking does", () => {
  test("without the setting, one Space marks and never unmarks", () => {
    expect(spaceDoes(false, false)).toBe("mark");
    expect(spaceDoes(false, true)).toBe("mark");
  });

  test("with it, the first only waits for a second, which turns the mark either way", () => {
    expect(spaceDoes(true, false)).toBe("wait");
    expect(spaceDoes(true, true)).toBe("turn");
  });

  test("the keys' dialog says both ways take two", () => {
    expect(
      HELP.find(([p]) => p === "Review")![1].some(
        ([label, a]) =>
          /twice/i.test(label) &&
          /marks/i.test(label) &&
          /unmarks/i.test(label) &&
          a.includes("act")
      )
    ).toBe(true);
  });
});

describe("from a node the walk leaves out, as one pressed with nothing to review, the walk goes on from where it sits in the tree", () => {
  const order = ["0", "0.0", "0.1", "0.2", "0.3"];
  const walk = ["0", "0.2", "0.3"];

  test("down to the walk's next after it, up to the one before it; in the walk, a step as before", () => {
    expect(stepFrom(walk, order, "0.1", true)).toBe(1);
    expect(stepFrom(walk, order, "0.1", false)).toBe(0);
    expect(stepFrom(walk, order, "0.2", true)).toBe(2);
    expect(stepFrom(walk, order, "0", false)).toBeUndefined();
  });

  test("past the walk's last, nowhere; nothing picked, its first or last", () => {
    expect(stepFrom(["0", "0.1"], order, "0.3", true)).toBeUndefined();
    expect(stepFrom(walk, order, "", true)).toBe(0);
    expect(stepFrom(walk, order, "", false)).toBe(2);
  });
});

describe("W and S in a list that stops at its ends: the changes you're in never lead out of them", () => {
  test("a step down or up from where you are", () => {
    expect(stepTo(4, 1, true)).toBe(2);
    expect(stepTo(4, 2, false)).toBe(1);
  });

  test("past either end, nowhere: the list doesn't wrap", () => {
    expect(stepTo(4, 3, true)).toBeUndefined();
    expect(stepTo(4, 0, false)).toBeUndefined();
  });

  test("from nowhere picked, the first going down and the last going up; an empty list has none", () => {
    expect(stepTo(4, -1, true)).toBe(0);
    expect(stepTo(4, -1, false)).toBe(3);
    expect(stepTo(0, -1, true)).toBeUndefined();
  });
});

describe("Space and Enter on a focused control", () => {
  /** A control, and the page's root with or without the ring the keys show. */
  const button = {
    closest: (s: string) => (s.includes("button") ? button : null),
  };
  const root = (kb: boolean) =>
    ({
      classList: { contains: (c: string) => kb && c === "kb" },
    }) as unknown as Element;

  test("a control the keys focused keeps them, to press it", () => {
    expect(controlOf(button as unknown as Element, root(true))).toBe(button);
  });

  test("a control a click focused leaves them to what's picked, so Space marks the node or change the keys walked to", () => {
    expect(controlOf(button as unknown as Element, root(false))).toBeNull();
  });
});

test("Shift and G open the PR on GitHub from its review too, and the keys' dialog says so", () => {
  const review = HELP.find(([place]) => place === "Review")![1];
  expect(review.some(([, a]) => a.includes("github"))).toBe(true);
});

describe("the keys' dialog, searched", () => {
  test("finds a key by the words of what it does", () => {
    expect(
      findKeys("whitespace", false).map(([place, rows]) => [
        place,
        rows.map(([label]) => label),
      ])
    ).toEqual([
      ["Review", ["Hide or show whitespace-only changes"]],
      ["Diff", ["Hide or show whitespace-only changes"]],
    ]);
  });

  test("finds a key by its caps, as the keyboard labels them", () => {
    const rows = findKeys("shift v", false).flatMap(([, r]) => r);
    expect(rows.map(([label]) => label)).toContain(
      "Hide or show whitespace-only changes"
    );
    expect(findKeys("⇧V", true).flatMap(([, r]) => r).length).toBeGreaterThan(
      0
    );
  });

  test("a word matches the start of a word or a key, so a letter is that key", () => {
    const labels = findKeys("shift v", false)
      .flatMap(([, r]) => r)
      .map(([label]) => label);
    expect(labels).toContain("Hide or show whitespace-only changes");
    expect(labels).not.toContain("Mark every change listed reviewed");
  });

  test("every word must match, in any order; nothing typed is every key", () => {
    expect(findKeys("changes whitespace hide review", false)).toHaveLength(1);
    expect(findKeys("whitespace zebra", false)).toEqual([]);
    expect(findKeys("  ", false)).toEqual(HELP);
  });
});

describe("a field that takes text keeps the letters; one that takes none leaves the moving keys to the dialog it's in", () => {
  const el = (tagName: string, type = "", editable = false) =>
    ({ tagName, type, isContentEditable: editable }) as unknown as Element;

  test("text, a list box and editable text take what's typed", () => {
    for (const t of ["text", "search"]) {
      expect(takesText(el("INPUT", t))).toBe(true);
    }
    expect(takesText(el("TEXTAREA", "textarea"))).toBe(true);
    expect(takesText(el("SELECT", "select-one"))).toBe(true);
    expect(takesText(el("DIV", "", true))).toBe(true);
  });

  test("a slider, a check or a radio takes only its own keys, the arrows and Space; a button and nothing take none", () => {
    for (const t of ["range", "checkbox", "radio"]) {
      expect(takesText(el("INPUT", t))).toBe(false);
    }
    expect(takesText(el("BUTTON", "button"))).toBe(false);
    expect(takesText(null)).toBe(false);
  });
});

describe("the keys move the same way on every page, in every dialog and menu, and the keys' dialog says how", () => {
  const at = (place: string) =>
    HELP.find(([p]) => p === place)?.[1].flatMap(([, a]) => a) ?? [];

  test("a dialog or a menu: Q and E its tabs, W and S its rows, A and D along the row picked, Space and Enter press it, the box key its search", () => {
    expect(at("Dialogs and menus")).toEqual(
      expect.arrayContaining([
        "prevTab",
        "nextTab",
        "up",
        "down",
        "out",
        "in",
        "act",
        "open",
        "box",
      ])
    );
  });

  test("the atlases: W and S walk the side's list, A and D out and in, Enter opens; the arrows move the map", () => {
    expect(at("PRs and Docs")).toEqual(
      expect.arrayContaining([
        "up",
        "down",
        "out",
        "in",
        "open",
        "scrollUp",
        "scrollDown",
        "scrollLeft",
        "scrollRight",
      ])
    );
  });

  test("Shift and the side arrows move the main line of every page that has one, as they move Review's tree's (rounds 11 and 19)", () => {
    for (const place of [
      "Review",
      "Wizard",
      "Files",
      "Overview",
      "PRs and Docs",
      "Diff",
    ]) {
      expect(at(place), place).toEqual(
        expect.arrayContaining(["narrower", "wider"])
      );
    }
  });

  test("Overview: D goes into the row picked, as Enter does", () => {
    const rows = HELP.find(([p]) => p === "Overview")![1];
    expect(rows.some(([, a]) => a.includes("in") && a.includes("open"))).toBe(
      true
    );
  });
});

describe("the backtick pressed in a row: twice the box at prs:, a third time at projects:", () => {
  test("each within 400 ms of the one before counts on; a pause starts again at one", () => {
    let t = ticks(undefined, 1000);
    expect(t.n).toBe(1);
    t = ticks(t, 1300);
    expect(t.n).toBe(2);
    t = ticks(t, 1650);
    expect(t.n).toBe(3);
    expect(ticks(t, 2100).n).toBe(1);
  });

  test("three typed within 400 ms each, the third before the box's field has its caret: the third is the key's, never the field's text", () => {
    // The third lands where the box isn't drawn yet, or in its field at the caret's start: counted on the key, not read from the text
    const at = [0, 90, 180].reduce<ReturnType<typeof ticks> | undefined>(
      (t, ms) => ticks(t, ms),
      undefined
    );
    expect(at?.n).toBe(3);
  });
});

describe("keys for one hand: the left hand on W A S D, the right on the arrows (ADR-111)", () => {
  const at = (place: string) =>
    HELP.find(([p]) => p === place)![1].flatMap(([, a]) => a);

  test("Alt and W or S go to the change before or after, as Alt and the wheel do, and with Shift open the lines above or below; Shift and W or S are the arrows ↑ and ↓ (round 19)", () => {
    expect(KEYS.jumpUp).toEqual(["Alt+W"]);
    expect(KEYS.jumpDown).toEqual(["Alt+S"]);
    expect(KEYS.scrollUp).toEqual(["ArrowUp", "Shift+W"]);
    expect(KEYS.scrollDown).toEqual(["ArrowDown", "Shift+S"]);
    expect(hit(press("∑", "KeyW", { altKey: true }), "jumpUp")).toBe(true);
    expect(hit(press("∑", "KeyW", { altKey: true }), "moreUp")).toBe(false);
    const both = { altKey: true, shiftKey: true };
    expect(hit(press("„", "KeyW", both), "moreUp")).toBe(true);
    expect(hit(press("Í", "KeyS", both), "moreDown")).toBe(true);
    expect(hit(press("Í", "KeyS", both), "jumpDown")).toBe(false);
    expect(hit(press("W", "KeyW", { shiftKey: true }), "scrollUp")).toBe(true);
    expect(hit(press("S", "KeyS", { shiftKey: true }), "scrollDown")).toBe(
      true
    );
    expect(hit(press("W", "KeyW", { shiftKey: true }), "moreUp")).toBe(false);
    expect(hit(press("S", "KeyS", { shiftKey: true }), "down")).toBe(false);
    for (const place of ["Review", "Wizard", "Diff"]) {
      expect(at(place)).toEqual(
        expect.arrayContaining(["moreUp", "moreDown", "jumpUp", "jumpDown"])
      );
    }
  });

  test("the arrows scroll the right side, whatever side the keys are on; the keys' dialog says which", () => {
    const row = HELP[0]![1].find(([, a]) => a.includes("scrollUp"))!;
    expect(row[0]).toMatch(/right side/);
  });

  test("Alt and Q or E the flow before or after, as Q and E switch the tabs", () => {
    expect(KEYS.prevFlow).toEqual(["Alt+Q"]);
    expect(KEYS.nextFlow).toEqual(["Alt+E"]);
    expect(hit(press("œ", "KeyQ", { altKey: true }), "prevFlow")).toBe(true);
    expect(hit(press("q", "KeyQ"), "prevFlow")).toBe(false);
    expect(hit(press("e", "KeyE", { altKey: true }), "nextTab")).toBe(false);
  });

  test("Alt and N a new review session, beside Alt and T; F4 shows or hides it as T does", () => {
    expect(hit(press("n", "KeyN", { altKey: true }), "newSession")).toBe(true);
    expect(hit(press("n", "KeyN", { altKey: true }), "readFirst")).toBe(false);
    expect(KEYS.session).toEqual(["T", "F4"]);
    expect(hit(press("F4", "F4"), "session")).toBe(true);
  });

  test("none of the app's keys is one Chrome keeps for itself, which no page sees (ADR-045)", () => {
    const chrome = [
      "Mod+N",
      "Mod+Shift+N",
      "Mod+T",
      "Mod+Shift+T",
      "Mod+W",
      "Mod+Shift+W",
      "Ctrl+Tab",
      "Ctrl+Shift+Tab",
      "Ctrl+PageUp",
      "Ctrl+PageDown",
      "F11",
      "Alt+F4",
    ];
    const all = Object.values(KEYS).flat() as string[];
    expect(all.filter((c) => chrome.includes(c))).toEqual([]);
  });
});

import { describe, expect, test } from "vitest";

import type { Note } from "../../types";
import { onGitHub, viewedTurns, wordsOf } from "./github";

describe("your verdict on GitHub, for a PR's change (ADR-113)", () => {
  test("asked each time by default; always sends, unless Request changes has no words to send; never sends nothing; taking back sends nothing", () => {
    expect(onGitHub("ask", "approved", "")).toBe("ask");
    expect(onGitHub("ask", "changes", "Retry.")).toBe("ask");
    expect(onGitHub("always", "approved", "")).toBe("send");
    expect(onGitHub("always", "changes", "Retry.")).toBe("send");
    expect(onGitHub("always", "changes", " ")).toBe("ask");
    expect(onGitHub("never", "approved", "")).toBe("none");
    expect(onGitHub("ask", undefined, "")).toBe("none");
  });

  test("Request changes' words: the session's open notes on the change, must-fixes first, each a line of its own", () => {
    const n = (id: string, text: string, more: Partial<Note> = {}): Note => ({
      id,
      session: "s1",
      entry: "pr:7",
      at: {},
      text,
      created: `2026-12-14T10:0${id}:00Z`,
      ...more,
    });
    expect(
      wordsOf(
        [
          n("1", "Log the retry."),
          n("2", "Retry three times,\nnot twice.", { kind: "must-fix" }),
          n("3", "Done already.", { resolved: "2026-12-14T11:00:00Z" }),
          n("4", "Another change's.", { entry: "pr:8" }),
        ],
        "pr:7"
      )
    ).toBe("- Retry three times,\n  not twice.\n- Log the retry.");
    expect(wordsOf([], "pr:7")).toBe("");
  });

  test("a file whose every change is checked turns Viewed; one unchecked turns back; nothing else is told", () => {
    expect(
      viewedTurns(new Set(["a.ts", "b.ts"]), new Set(["b.ts", "c.ts"]))
    ).toEqual([
      { path: "c.ts", viewed: true },
      { path: "a.ts", viewed: false },
    ]);
    expect(viewedTurns(new Set(["a.ts"]), new Set(["a.ts"]))).toEqual([]);
  });
});

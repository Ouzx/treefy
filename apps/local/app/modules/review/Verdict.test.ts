import { readFileSync } from "node:fs";
import { join } from "node:path";

import { revOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import type { VNode } from "preact";
import { beforeEach, describe, expect, test } from "vitest";

import { MAYBE } from "../../types";
import type { Note, Pr, PrGraph, Project, Source } from "../../types";

// The store, which keeps your review, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const {
  askingVerdict,
  judgeKey,
  sendVerdict,
  tellViewed,
  VerdictBar,
  verdicts,
} = await import("./Verdict");
const { nextYours } = await import("../overview/turns");
const {
  loadNotes,
  marksFrom,
  name,
  notes,
  notesFrom,
  notesWhy,
  noting,
  project,
  reviewed,
  reviews,
  route,
  settings,
  src,
  stale,
  toasts,
} = await import("../../store");
const { units } = await import("../../shared/marks");
const { docView } = await import("../../shared/derive");
const { graph, inside } = await import("../../shared/prs");

// The sample the app's tour runs on, its branch read at two revisions
const sample = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../sample.json"), "utf-8")
) as { projects: Record<string, { reviews: Record<string, Review> }> };
const ENTRY = "branch:wt/steep-alarm";
/** The graph of a repo inside, with one PR. */
const within = (p: Pr): PrGraph => ({
  repo: p.repo,
  base: "main",
  source: "github",
  prs: [p],
});
const r = sample.projects["tea-timer"]!.reviews[ENTRY]!;
const later = {
  ...r,
  repos: r.repos.map((x) => ({ ...x, head: "f00d" })),
} as Review;

/** All of it read, and all of it but one file: what R asks about is the last test's. */
const u = units(
  r,
  r.docs.map((d) => docView(r, d))
);
const [, last] = [...u.files.values()];
const READ = { [ENTRY]: { marks: u.all, marked: {}, answers: {} } };
beforeEach(() => {
  route.value = { view: "review", entry: ENTRY };
  reviewed.value = READ;
});

test("a change that couldn't be read again takes no verdict, but one given may be taken back", () => {
  judgeKey("approve", ENTRY, r);
  const old = { ask: 1, said: false, since: Date.now(), why: "git" };
  stale.value = new Map([[ENTRY, old]]);
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]?.kind).toBe("approved");
  expect(toasts.value.at(-1)!.text).toMatch(
    /^It couldn't be read again, and may have changed since \d\d:\d\d/
  );
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  stale.value = new Map();
});

test("with files not read, R says how many and waits for a second press; a slip of the first is none", async () => {
  const nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  reviewed.value = {
    [ENTRY]: {
      ...READ[ENTRY]!,
      marks: u.all.filter((k) => !last!.includes(k)),
    },
  };
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  expect(toasts.value.at(-1)!.text).toBe(
    `1 of ${u.files.size} files not read: [[approve]] again approves it all the same`
  );
  type Btn = VNode<Record<string, unknown>>;
  const says = () =>
    [
      (
        VerdictBar({ entry: ENTRY, r, words: true }) as VNode<{
          children: Btn[];
        }>
      ).props.children[0]!.props.children,
    ].flat(3);
  expect(says()).toContain(
    ` 1 of ${u.files.size} files not read: approve anyway?`
  );
  // The same press, twice in a slip of the hand
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  await nap(300);
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]?.kind).toBe("approved");
  // Taking it back, and asking for changes, wait for nothing
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]?.kind).toBe("changes");
  judgeKey("changes", ENTRY, r);
});

test("while only some commits are on the page, the button names the branch it approves", () => {
  type Btn = VNode<Record<string, unknown>>;
  const [ok] = (
    VerdictBar({
      entry: ENTRY,
      r,
      words: true,
      of: "wt/steep-alarm",
    }) as VNode<{
      children: Btn[];
    }>
  ).props.children;
  expect(ok!.props["aria-label"]).toBe("Approve wt/steep-alarm");
  expect([ok!.props.children].flat()).toContain(" Approve wt/steep-alarm");
});

test("R approves the change at its revision, and pressed again takes it back; approved before, a new revision approves again", () => {
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toMatchObject({
    kind: "approved",
    rev: revOf(r),
  });
  judgeKey("approve", ENTRY, later);
  expect(verdicts.value[ENTRY]).toMatchObject({
    kind: "approved",
    rev: revOf(later),
  });
  judgeKey("approve", ENTRY, later);
  expect(verdicts.value[ENTRY]).toBeUndefined();
});

test("Shift and R asks for changes, and pressed again takes it back; asked after an approval, it replaces it", () => {
  judgeKey("approve", ENTRY, r);
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]).toMatchObject({ kind: "changes" });
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
});

test("Approve and Request changes are icons alone, each named for what it does, pressed or not", () => {
  type Btn = VNode<Record<string, unknown> & { children: unknown }>;
  const buttons = () =>
    (VerdictBar({ entry: ENTRY, r }) as VNode<{ children: Btn[] }>).props
      .children;
  const words = (b: Btn) =>
    [b.props.children].flat().filter((c) => typeof c === "string" && c.trim());
  for (const kind of [undefined, "approve", "changes"] as const) {
    if (kind) {
      judgeKey(kind, ENTRY, r);
    }
    expect(verdicts.value[ENTRY]?.kind).toBe(
      kind && { approve: "approved", changes: "changes" }[kind]
    );
    expect(buttons().map((b) => b.props["aria-label"])).toEqual([
      "Approve",
      "Request changes",
    ]);
    expect(buttons().flatMap(words)).toEqual([]);
    if (kind) {
      judgeKey(kind, ENTRY, r);
    }
  }
});

test("a key held on Approve is one press: the bar takes none of its repeats", () => {
  const bar = VerdictBar({ entry: ENTRY, r }) as VNode<{
    onKeyDown: (e: { repeat: boolean; preventDefault: () => void }) => void;
  }>;
  const taken = [false, true].map((repeat) => {
    let gone = false;
    bar.props.onKeyDown({ repeat, preventDefault: () => (gone = true) });
    return gone;
  });
  expect(taken).toEqual([false, true]);
});

test("the verdict is the change's, kept by its entry: given in Diff, it is Review's, and taken back in Review, Diff's", () => {
  // Diff and Review both press through judgeKey on the change's entry, and both bars read verdicts by it
  judgeKey("approve", ENTRY, r);
  const inReview = verdicts.value[ENTRY];
  expect(inReview?.kind).toBe("approved");
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  expect(verdicts.value["branch:wt/other"]).toBeUndefined();
});

test("the next change whose turn is yours, by the copies kept, else by a new read: one its agent moved since you approved it is yours again", async () => {
  const branch = (name: string) => ({
    id: `branch:${name}`,
    label: name,
    target: { kind: "branch", name },
  });
  const at = "2026-12-22T10:00:00Z";
  const approved = (x: Review) => ({
    marks: [],
    marked: {},
    answers: {},
    verdict: { kind: "approved" as const, rev: revOf(x), at },
    seen: { rev: revOf(x), at },
  });
  const mine = { "branch:a": approved(r), "branch:b": approved(r) };
  let now = r;
  src.value = {
    sessions: async () => ({ active: null, sessions: [], asked: [] }),
    // The copy kept, as the server gives it; asked again, a new read
    review: async (_: string, id: string, _fresh: unknown, again?: boolean) =>
      again && id === "branch:b" ? now : r,
    reviewed: async () => mine,
  } as unknown as Source;
  name.value = "tea-timer";
  project.value = {
    entries: [branch("a"), branch("b")],
  } as unknown as Project;
  graph.value = { at: "tea-timer", g: { prs: [] } as unknown as PrGraph };
  reviews.value = new Map();
  reviewed.value = mine;
  route.value = { view: "review", entry: "branch:a" };
  toasts.value = [];
  await nextYours();
  expect(toasts.value.at(-1)!.text).toBe("No other change waits on you");
  now = later;
  await nextYours();
  expect(route.value).toMatchObject({ view: "review", entry: "branch:b" });
  // What opens is what was found, not the copy it was approved at
  expect(revOf(reviews.value.get("branch:b")!)).toBe(revOf(later));
  expect(toasts.value.at(-1)!.text).toMatch(/^Your turn: b, /);
});

describe("a PR's verdict and Viewed on GitHub go by the head reviewed here, to the project they were given in (ADR-113)", () => {
  const { head: HEAD, base: BASE } = r.repos[0]!;
  const G = {
    prs: [
      {
        id: "pr:7",
        number: 7,
        title: "Steep alarm",
        state: "open",
        entry: ENTRY,
        sha: HEAD,
        tip: HEAD,
      },
    ],
  } as unknown as PrGraph;
  /** What the page asked the server to do on GitHub: the project, the action and its input; `answer` says how each goes. */
  let posted: unknown[][] = [];
  let answer: () => Promise<object> = async () => ({});
  let reads = 0;
  const settle = () => new Promise((ok) => setTimeout(ok, 0));
  beforeEach(() => {
    posted = [];
    answer = async () => ({});
    reads = 0;
    src.value = {
      act: (at: string, action: string, input: unknown) => (
        posted.push([at, action, input]),
        answer()
      ),
      prs: async () => (reads++, G),
      reviewed: async () => READ,
      saveReview: async () => ({}),
    } as unknown as Source;
    // Another project first, so where the files stood starts anew
    name.value = "before";
    tellViewed(undefined, []);
    name.value = "tea-timer";
    marksFrom.value = "tea-timer";
    notesFrom.value = "tea-timer";
    notes.value = [];
    graph.value = { at: "tea-timer", g: G };
    reviews.value = new Map([[ENTRY, r]]);
    settings.value = { ...settings.value, ghVerdict: "always", ghViewed: true };
    toasts.value = [];
    askingVerdict.value = undefined;
    reviewed.value = READ;
    inside.value = undefined;
  });
  const said = () => toasts.value.map((t) => t.text);

  test("changes asked for: a note's box opens as a must-fix, and GitHub is asked about once it's gone, unless the verdict was taken back", async () => {
    settings.value = { ...settings.value, ghVerdict: "ask" };
    judgeKey("changes", ENTRY, r);
    await settle();
    expect(noting.value?.must).toBe(true);
    expect(askingVerdict.value).toBeUndefined();
    noting.value = undefined;
    await settle();
    expect(askingVerdict.value).toMatchObject({
      entry: ENTRY,
      kind: "changes",
    });
    // Asked for again, and taken back with the box still open
    askingVerdict.value = undefined;
    reviewed.value = {};
    judgeKey("changes", ENTRY, r);
    judgeKey("changes", ENTRY, r);
    noting.value = undefined;
    await settle();
    expect(askingVerdict.value).toBeUndefined();
  });

  test("approved with a must-fix open, GitHub hears nothing, asked or always, and it says so; resolved, the next approval goes", async () => {
    const note = {
      id: "n1",
      session: "s1",
      created: "2026-12-22T10:00:00Z",
      entry: ENTRY,
      at: {},
      kind: "must-fix" as const,
      text: "Test the short steep",
    };
    for (const ghVerdict of ["ask", "always"] as const) {
      settings.value = { ...settings.value, ghVerdict };
      notes.value = [note];
      judgeKey("approve", ENTRY, r);
      await settle();
      expect(verdicts.value[ENTRY]?.kind).toBe("approved");
      expect(askingVerdict.value).toBeUndefined();
      expect(posted).toEqual([]);
      expect(said().at(-1)).toBe(
        "Approved here, but 1 must-fix is still open: nothing sent to GitHub"
      );
      judgeKey("approve", ENTRY, r);
    }
    notes.value = [{ ...note, resolved: "2026-12-22T11:00:00Z" }];
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toHaveLength(1);
    notes.value = [];
  });

  test("a must-fix in another session holds an approval as one in this does, and it says where", async () => {
    src.value = {
      ...src.value,
      sessions: async () => ({
        active: "s2",
        sessions: [],
        asked: [{ session: "s1", entry: ENTRY, kind: "must-fix" }],
      }),
      notes: async () => [],
    } as unknown as Source;
    await loadNotes(true);
    judgeKey("approve", ENTRY, r);
    await settle();
    expect([posted, askingVerdict.value]).toEqual([[], undefined]);
    expect(said().at(-1)).toBe(
      "Approved here, but 1 must-fix is still open in another session: nothing sent to GitHub"
    );
  });

  test("a verdict waits for your notes: given once they're read, one press however many while it waits, held by what's among them; not read, it says so, and the next press asks again", async () => {
    let read: (ok: boolean) => void = () => {};
    const must = { id: "n1", session: "s1", entry: ENTRY, kind: "must-fix" };
    src.value = {
      ...src.value,
      sessions: () =>
        new Promise((ok, no) => {
          read = (well) =>
            well
              ? ok({ active: "s1", sessions: [], asked: [] })
              : no(new Error("the store is locked"));
        }),
      notes: async () => [{ ...must, at: {}, created: "", text: "Test it" }],
    } as unknown as Source;
    notesFrom.value = undefined;
    judgeKey("approve", ENTRY, r);
    judgeKey("approve", ENTRY, r);
    read(false);
    await settle();
    expect(verdicts.value[ENTRY]).toBeUndefined();
    expect(said()).toEqual([
      "Your notes couldn't be read: no verdict till they are. [[approve]] tries again",
    ]);
    expect(notesWhy.value).toBe("the store is locked");
    judgeKey("approve", ENTRY, r);
    read(true);
    await settle();
    expect(verdicts.value[ENTRY]?.kind).toBe("approved");
    expect(posted).toEqual([]);
    expect(said().at(-1)).toBe(
      "Approved here, but 1 must-fix is still open: nothing sent to GitHub"
    );
  });

  test("a second press approves unread files only in the project the first was in, and no file unread since", async () => {
    const all = [...u.files.values()];
    const but = (...left: (readonly string[])[]) => ({
      [ENTRY]: {
        ...READ[ENTRY]!,
        marks: u.all.filter((k) => !left.some((x) => x.includes(k))),
      },
    });
    const nap = () => new Promise((ok) => setTimeout(ok, 300));
    reviewed.value = but(all[0]!);
    judgeKey("approve", ENTRY, r);
    await nap();
    // A clone of the same repo, at the same commit
    name.value = "teapot";
    notesFrom.value = "teapot";
    reviewed.value = but(all[0]!);
    judgeKey("approve", ENTRY, r);
    expect(verdicts.value[ENTRY]).toBeUndefined();
    await nap();
    reviewed.value = but(all[1]!);
    judgeKey("approve", ENTRY, r);
    expect(verdicts.value[ENTRY]).toBeUndefined();
    await nap();
    judgeKey("approve", ENTRY, r);
    expect(verdicts.value[ENTRY]?.kind).toBe("approved");
  });

  test("changes asked for in several repos: each PR gets the notes of its own repo and those of none, and one with none isn't sent", async () => {
    src.value = {
      ...src.value,
      act: async (...all: unknown[]) => posted.push(all),
    } as unknown as Source;
    const pr = { ...G.prs[0]!, title: "In web", sha: "beef", tip: "beef" };
    inside.value = {
      at: "tea-timer",
      graphs: [within({ ...pr, repo: "web", number: 3 })],
    };
    const several = {
      ...r,
      repos: [...r.repos, { path: "web", base: "b", head: "beef" }],
    };
    const note = (file: string | undefined, text: string) =>
      ({
        id: text,
        session: "s1",
        created: "",
        entry: ENTRY,
        at: file ? { file, lines: [4, 4] } : {},
        text,
      }) as Note;
    const ask = async (...list: Note[]) => {
      posted = [];
      notes.value = list;
      reviewed.value = READ;
      judgeKey("changes", ENTRY, several);
      noting.value = undefined;
      await settle();
      return posted.map((p) => [p[3], (p[2] as { body: string }).body]);
    };
    expect(
      await ask(
        note("src/brew.ts", "One."),
        note("web/a.ts", "Two."),
        note(undefined, "Both.")
      )
    ).toEqual([
      ["", "- `src/brew.ts:4`: One.\n- Both."],
      ["web", "- `a.ts:4`: Two.\n- Both."],
    ]);
    expect(await ask(note("web/a.ts", "Two."))).toEqual([
      ["web", "- `a.ts:4`: Two."],
    ]);
    expect(said().at(-1)).toBe(
      "Sent to GitHub as your review: web #3 changes requested; not tea-timer #7, as no note is on it"
    );
  });

  test("changes asked for, their box gone because another project opened: nothing is asked for that one", async () => {
    settings.value = { ...settings.value, ghVerdict: "ask" };
    judgeKey("changes", ENTRY, r);
    // The other project has a branch of the same name, with a PR of its own
    name.value = "teapot";
    graph.value = { at: "teapot", g: G };
    inside.value = { at: "teapot", graphs: [] };
    noting.value = undefined;
    await settle();
    expect(askingVerdict.value).toBeUndefined();
  });

  test("a verdict sent carries the head you reviewed, for the server to check against GitHub's; a head that moved there is said, nothing posted", async () => {
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toEqual([
      [
        "tea-timer",
        "review",
        { number: 7, verdict: "approve", sha: HEAD, base: BASE },
      ],
    ]);
    answer = () =>
      Promise.reject(
        new Error(
          "#7 on GitHub isn't at the head you reviewed: ccccccc there, d516cd0 here. Fetch or push it, and review that first"
        )
      );
    // Taken back, then given again: GitHub's head moved meanwhile
    judgeKey("approve", ENTRY, r);
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(said().at(-1)).toBe(
      "Not sent to GitHub: #7 on GitHub isn't at the head you reviewed: ccccccc there, d516cd0 here. Fetch or push it, and review that first. Your verdict is kept here"
    );
  });

  test("given, taken back and given again while it's on its way, GitHub gets it once; taken back for good, it says what stays there", async () => {
    let arrive = () => {};
    answer = () => new Promise((ok) => (arrive = () => ok({})));
    for (let i = 0; i < 3; i++) {
      judgeKey("approve", ENTRY, r);
    }
    await settle();
    expect(posted).toHaveLength(1);
    judgeKey("approve", ENTRY, r);
    arrive();
    await settle();
    expect(posted).toHaveLength(1);
    expect(said().at(-1)).toBe(
      "Sent to GitHub as your review: #7 approved; taken back here since: dismiss it there"
    );
    // Arrived, the next is another
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toHaveLength(2);
    arrive();
  });

  test("taken back before the PRs were read, nothing goes to GitHub; given again meanwhile, it goes once", async () => {
    graph.value = undefined;
    judgeKey("approve", ENTRY, r);
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toEqual([]);
    graph.value = undefined;
    judgeKey("approve", ENTRY, r);
    judgeKey("approve", ENTRY, r);
    await new Promise((ok) => setTimeout(ok, 5));
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toHaveLength(1);
  });

  test("one gh never answered isn't said unsent, as GitHub may have it", async () => {
    const why = `gh pr review didn't answer in 120 s: ${MAYBE}, so look at #7 on GitHub before you ask again`;
    answer = () => Promise.reject(new Error(why));
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(said().at(-1)).toBe(
      `Perhaps sent to GitHub: ${why}. Your verdict is kept here`
    );
  });

  test("an ask left open as another project opens posts to the project it was asked in", async () => {
    settings.value = { ...settings.value, ghVerdict: "ask" };
    judgeKey("approve", ENTRY, r);
    await settle();
    const a = askingVerdict.value!;
    expect(a).toMatchObject({
      at: "tea-timer",
      prs: [{ repo: "", number: 7, sha: HEAD, base: BASE }],
    });
    name.value = "other";
    await sendVerdict(a);
    expect(posted).toEqual([
      [
        "tea-timer",
        "review",
        { number: 7, verdict: "approve", sha: HEAD, base: BASE },
      ],
    ]);
  });

  test("a change with PRs in several repos: its verdict goes to each one still open, at the head reviewed in that repo", async () => {
    src.value = {
      ...src.value,
      act: async (...all: unknown[]) => posted.push(all),
    } as unknown as Source;
    const pr = { ...G.prs[0]!, title: "In web", sha: "f00d", tip: "f00d" };
    inside.value = {
      at: "tea-timer",
      graphs: [
        within({ ...pr, repo: "parts/web", number: 3 }),
        within({ ...pr, repo: "lib", number: 4, state: "merged" }),
        within({ ...pr, repo: "elsewhere", number: 5 }),
      ],
    };
    const several = {
      ...r,
      repos: [
        ...r.repos,
        { path: "parts/web", base: "b", head: "beef" },
        { path: "lib", base: "b", head: "f00d" },
      ],
    };
    judgeKey("approve", ENTRY, several);
    await settle();
    expect(posted.map((p) => p.slice(2))).toEqual([
      [{ number: 7, verdict: "approve", sha: HEAD, base: BASE }, ""],
      [{ number: 3, verdict: "approve", sha: "beef", base: "b" }, "parts/web"],
    ]);
    expect(said()).toContain(
      "Sent to GitHub as your review: tea-timer #7, web #3 approved"
    );
  });

  test("a workspace's PRs not all read yet: they're read before the verdict goes, to the one in each repo", async () => {
    const act = async (...all: unknown[]) => posted.push(all);
    const web = { ...G.prs[0]!, repo: "web", number: 3, title: "In web" };
    src.value = {
      ...src.value,
      act,
      prsInside: async () => [within(web)],
    } as unknown as Source;
    judgeKey("approve", ENTRY, {
      ...r,
      repos: [...r.repos, { path: "web", base: "b", head: "beef" }],
    });
    await settle();
    expect(posted.map((p) => (p[2] as { number: number }).number)).toEqual([
      7, 3,
    ]);
  });

  /** The files told, a list for each ask, with whether as Viewed. */
  const asks = () =>
    posted.map((p) => {
      const { paths, viewed } = p[2] as { paths: string[]; viewed: boolean };
      return [viewed, ...paths];
    });

  test("Viewed: told with the head reviewed, all that's checked at once in one ask; a failure said once, and the rest not sent", async () => {
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["src/brew.ts", "src/log.ts"]);
    await settle();
    expect(posted).toEqual([
      [
        "tea-timer",
        "viewed",
        {
          number: 7,
          sha: HEAD,
          base: BASE,
          paths: ["src/brew.ts", "src/log.ts"],
          viewed: true,
        },
      ],
    ]);
    // gh refuses: said once, and what else changed in that turn not sent
    posted = [];
    answer = () => Promise.reject(new Error("gh: not logged in"));
    tellViewed(ENTRY, ["src/brew.ts", "src/notify.ts"]);
    await settle();
    expect(asks()).toEqual([[true, "src/notify.ts"]]);
    tellViewed(ENTRY, []);
    await settle();
    expect([posted.length, said()]).toEqual([
      2,
      ["Not marked Viewed on GitHub: gh: not logged in"],
    ]);
    answer = async () => ({});
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    answer = () => Promise.reject(new Error("gh: offline"));
    tellViewed(ENTRY, []);
    await settle();
    expect(said().at(-1)).toBe("Not marked Viewed on GitHub: gh: offline");
  });

  test("Viewed: what's checked while no PR is known is told with the first check once there is one", async () => {
    const had = graph.value!;
    inside.value = { at: "tea-timer", graphs: [] };
    graph.value = { ...had, g: { ...had.g, prs: [] } };
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["a.ts"]);
    await settle();
    expect(posted).toEqual([]);
    graph.value = had;
    tellViewed(ENTRY, ["a.ts", "b.ts"]);
    await settle();
    expect(asks()).toEqual([[true, "a.ts", "b.ts"]]);
  });

  test("a branch with no PR in the list here has GitHub asked again before its verdict; where it can't be, that's said", async () => {
    const had = graph.value!;
    inside.value = { at: "tea-timer", graphs: [] };
    const none = { ...had, g: { ...had.g, prs: [] } };
    const asked: unknown[] = [];
    let now = had.g;
    src.value = {
      ...src.value,
      prs: async (_: string, again: boolean) => (asked.push(again), now),
    } as unknown as Source;
    graph.value = none;
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(asked).toEqual([true]);
    expect(posted.map((p) => p[1])).toEqual(["review"]);
    // Back, and GitHub away now
    judgeKey("approve", ENTRY, r);
    await settle();
    posted = [];
    now = { ...had.g, prs: [], source: "local" };
    graph.value = none;
    project.value = {
      ...project.value!,
      github: "https://github.com/o/tea-timer",
    };
    judgeKey("approve", ENTRY, r);
    await settle();
    expect(posted).toEqual([]);
    expect(said().at(-1)).toMatch(/^Kept here, and not sent to GitHub: /);
  });

  test("Viewed: a failure keeps what it held, and what was checked while it waited, for the next check", async () => {
    let fail = () => {};
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["z.ts"]);
    await settle();
    posted = [];
    answer = () =>
      new Promise((_, no) => (fail = () => no(new Error("gh: offline"))));
    tellViewed(ENTRY, ["z.ts", "a.ts"]);
    await settle();
    tellViewed(ENTRY, ["z.ts", "a.ts", "b.ts"]);
    fail();
    await settle();
    fail();
    await settle();
    answer = async () => ({});
    tellViewed(ENTRY, ["z.ts", "a.ts", "b.ts", "c.ts"]);
    await settle();
    expect(asks()).toEqual([
      [true, "a.ts"],
      [true, "a.ts", "b.ts"],
      [true, "a.ts", "b.ts", "c.ts"],
    ]);
    expect(said()).toEqual(["Not marked Viewed on GitHub: gh: offline"]);
  });

  test("Viewed: checks made while one is on its way go as they stand once it's there, one taken back meanwhile not at all", async () => {
    const open: (() => void)[] = [];
    answer = () => new Promise((ok) => open.push(() => ok({})));
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["a.ts"]);
    await settle();
    tellViewed(ENTRY, ["a.ts", "b.ts"]);
    tellViewed(ENTRY, ["a.ts"]);
    tellViewed(ENTRY, ["a.ts", "c.ts"]);
    tellViewed(ENTRY, ["a.ts", "c.ts", "d.ts"]);
    open.shift()!();
    await settle();
    expect(asks()).toEqual([
      [true, "a.ts"],
      [true, "c.ts", "d.ts"],
    ]);
    open.shift()!();
    await settle();
    expect(posted).toHaveLength(2);
    // More than one ask takes: fifty, and the rest
    const many = Array.from({ length: 60 }, (_, i) => `m${i}.ts`);
    tellViewed(ENTRY, ["a.ts", "c.ts", "d.ts", ...many]);
    await settle();
    open.shift()!();
    await settle();
    expect(asks().map((x) => x.length - 1)).toEqual([1, 2, 50, 10]);
    open.shift()!();
    await settle();
  });

  test("Viewed: what you checked before the page opened isn't told again as your marks come in late", async () => {
    marksFrom.value = undefined;
    tellViewed(ENTRY, []);
    marksFrom.value = "tea-timer";
    tellViewed(ENTRY, ["src/brew.ts", "src/log.ts"]);
    await settle();
    expect(posted).toEqual([]);
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    expect(asks()).toEqual([[false, "src/log.ts"]]);
  });

  test("Viewed: in a workspace, each file goes to the PR of the repo it's in, by its path there and at the head reviewed there", async () => {
    src.value = {
      ...src.value,
      act: async (...all: unknown[]) => posted.push(all),
    } as unknown as Source;
    const web = { ...G.prs[0]!, repo: "web", number: 3 };
    inside.value = { at: "tea-timer", graphs: [within(web)] };
    reviews.value = new Map([
      [
        ENTRY,
        {
          ...r,
          repos: [
            ...r.repos,
            { path: "web", base: "b", head: "beef" },
            { path: "lib", base: "b", head: "f00d" },
          ],
        },
      ],
    ]);
    tellViewed(ENTRY, []);
    // lib has no PR of it: nothing to mark there
    tellViewed(ENTRY, ["lib/a.ts", "src/brew.ts", "web/src/brew.ts"]);
    await settle();
    expect(posted.map((p) => p.slice(2))).toEqual([
      [
        {
          number: 7,
          sha: HEAD,
          base: BASE,
          paths: ["src/brew.ts"],
          viewed: true,
        },
        undefined,
      ],
      [
        {
          number: 3,
          sha: "beef",
          base: "b",
          paths: ["src/brew.ts"],
          viewed: true,
        },
        "web",
      ],
    ]);
  });

  test("Viewed: the PRs read first when nothing read them yet, as Diff or the Wizard opened straight does", async () => {
    graph.value = undefined;
    tellViewed(ENTRY, []);
    tellViewed(ENTRY, ["src/timer.ts"]);
    await settle();
    expect([reads, posted.length]).toEqual([1, 1]);
  });

  test("Viewed: where the files stood is kept by the change, not the view, so an undo in another view unmarks them; a project opened again starts anew", async () => {
    // Review told src/brew.ts; then it closed, an undo took the check back elsewhere, and Diff opens on the change
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    posted = [];
    tellViewed(ENTRY, []);
    await settle();
    expect(posted).toEqual([
      [
        "tea-timer",
        "viewed",
        {
          number: 7,
          sha: HEAD,
          base: BASE,
          paths: ["src/brew.ts"],
          viewed: false,
        },
      ],
    ]);
    // Another project, then this one again: its marks read anew, so nothing is told until they change from there
    tellViewed(ENTRY, ["src/brew.ts"]);
    await settle();
    posted = [];
    name.value = "other";
    tellViewed(ENTRY, []);
    name.value = "tea-timer";
    await settle();
    marksFrom.value = "tea-timer";
    tellViewed(ENTRY, []);
    await settle();
    expect(posted).toEqual([]);
  });
});

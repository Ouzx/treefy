import { doubtsIn, revOf } from "@treefy/core";
import type { Catalog, Doubt, Doubted, Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";

import { Badge, Empty, EntryIcon, Loading, Ring } from "../../shared/bits";
import { docView, flagAfter, repoShown, stats } from "../../shared/derive";
import { bulk, checkedAll } from "../../shared/first";
import { Alert, CheckAll, Columns } from "../../shared/icons";
import { caps, hit, KEYS, inField, which } from "../../shared/keys";
import { filesDone, units } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered, walk } from "../../shared/Modal";
import { outline } from "../../shared/outline";
import type { OutlineRow } from "../../shared/outline";
import { PrRefs } from "../../shared/PrMark";
import { entryIn, prsHere } from "../../shared/prs";
import { flash, holdView } from "../../shared/scroll";
import { chime } from "../../shared/sound";
import { pressKey, tip } from "../../shared/Tip";
import { plural } from "../../shared/util";
import {
  answers,
  doubts,
  errors,
  fill,
  loadPrereview,
  loadReview,
  mark,
  marked,
  marks,
  patch,
  project,
  reviews,
  revNow,
  route,
  settings,
  step,
  toast,
} from "../../store";
import type { Mode } from "../../store";
import type { Entry } from "../../types";
import { PrStack } from "../prs/PrStack";
import { firstEntry } from "../shell/Shell";
import { Commits, pickerOpen } from "./Commits";
import { FlagsView } from "./FlagsView";
import { MapView } from "./MapView";
import { Panels } from "./Panels";
import { PrView } from "./PrView";
import { ReadFirst } from "./ReadFirst";
import { Rounds } from "./Rounds";
import { judgeKey, useLooked, useViewed } from "./Verdict";
import { ZenHead } from "./ZenHead";

const doubtsSeen = new WeakMap<Review, [readonly Doubt[], Doubted[]]>();
/** The doubts a review holds, each on the hunk that adds its lines; found again once the project's doubts are read again. */
export function doubtsOf(r: Review): Doubted[] {
  const all = doubts.value;
  const hit = doubtsSeen.get(r);
  if (hit?.[0] === all) {
    return hit[1];
  }
  const out = doubtsIn(r.files, [...all]);
  doubtsSeen.set(r, [all, out]);
  return out;
}

/** A node's name short enough for a chip or a title: a root's sentence is cut at its colon, anything else at 60 characters. */
export function short(name: string) {
  if (name.length <= 60) {
    return name;
  }
  const i = name.indexOf(": ");
  return i > 0 && i <= 60
    ? name.slice(0, i)
    : `${name.slice(0, 57).trimEnd()}…`;
}

/** The place the code no node explains is listed, as if it were a doc. */
export const LOOSE = "∅";

export function ReviewView() {
  const p = project.value!;
  const r = route.value;
  const id = r.entry ?? firstEntry(p.entries)?.id;
  useEffect(() => {
    if (!r.entry && id) {
      fill({ entry: id });
    }
  }, [r.entry, id]);
  // The commits of a branch picked (R2): their own review, the branch's beside it for its verdict
  const view = r.commits ? `commit:${r.commits}` : id;
  useEffect(() => {
    if (id) {
      loadReview(id).catch(() => {});
    }
    if (view && view !== id) {
      loadReview(view).catch(() => {});
    }
  }, [id, view]);
  if (!id) {
    return (
      <Empty icon={<Columns />} title="Nothing to review">
        This repo has no branch, worktree or commit to review yet.
      </Empty>
    );
  }
  const review = reviews.value.get(view!);
  const err = errors.value.get(view!);
  if (!review && err) {
    return (
      <Empty icon={<Alert />} title="This change can't be read">
        {err}
      </Empty>
    );
  }
  if (!review) {
    return <Loading text="Reading the change…" />;
  }
  return (
    <Workspace
      key={view}
      review={review}
      full={reviews.value.get(id)}
      entry={entryIn(p, id)}
    />
  );
}

/** Shift and Q on a card: what moved since your review, or the whole, as its toggle flips; a card with nothing new says so. */
export function flipSince(card: Element | null | undefined) {
  if (!card) {
    return toast("Pick a change first: D goes into them");
  }
  const b = card.querySelector<HTMLElement>(
    '.sincetoggle button:not([aria-pressed="true"])'
  );
  if (b) {
    b.click();
  } else {
    toast("Nothing in this file changed since your review: it reads whole");
  }
}

/**
 * Alt with W or S: more of the file around what you read, in the card picked: the gap nearest above the pane's reading line, a
 * third down it, opens toward it, or the nearest below; else the card's first or last. Pressed again, the same gap opens on. The
 * view stays where it was (shared/scroll.ts#holdView).
 */
export function openMore(
  card: Element | null | undefined,
  pane: Element | null | undefined,
  up: boolean
) {
  if (!(card && pane)) {
    return toast("Pick a change first: D goes into them");
  }
  const r = pane.getBoundingClientRect();
  const line = r.top + r.height / 3;
  const bs = [
    ...card.querySelectorAll<HTMLElement>(
      up ? ".cmore.up, .cmore.both" : ".cmore.down, .cmore.both"
    ),
  ];
  const at = (b: Element) => b.getBoundingClientRect().top;
  const b = up
    ? (bs.findLast((x) => at(x) <= line) ?? bs[0])
    : (bs.find((x) => at(x) >= line) ?? bs.at(-1));
  if (!b) {
    return toast(
      `No more of this file to show ${up ? "above" : "below"} its changes here`
    );
  }
  // The view stays where it was: lines opened below open under it, and what was in view stays in view as lines open above
  holdView(pane, b, up);
  b.click();
}

/** What draws a change, by its key: a key's NUL (shared/derive.ts#hk) is no selector's, so it's matched as data. */
export const hunkIn = (root: ParentNode | null | undefined, key: string) =>
  [...(root?.querySelectorAll<HTMLElement>("[data-hunk]") ?? [])].find(
    (e) => e.dataset.hunk === key
  );

/** The review's tabs, in the order Q and E go through them: the PR's view after Flags (ADR-118). */
const MODES: Mode[] = ["split", "map", "flags", "pr"];

export const what = (r: Review) =>
  r.target.kind === "branch"
    ? `the branch ${r.target.name}`
    : r.target.kind === "worktree"
      ? `the uncommitted changes in ${r.target.path}`
      : `the commit ${r.target.rev}`;

/** Every tree doc as the root tree attaches them, then the ones only the review has (a doc the change deletes). */
export function docRows(cat: Catalog, r: Review): OutlineRow[] {
  const rows = outline(cat);
  const have = new Set(rows.map((x) => x.path));
  for (const d of r.docs) {
    if (!have.has(d.path)) {
      rows.push({
        path: d.path,
        title: d.title,
        rails: "",
        depth: 0,
        loose: false,
      });
    }
  }
  return rows;
}

/** Each doc's marks with those of the docs it attaches under it, so a tree is reviewed when everything below it is. */
export function subtree(rows: OutlineRow[], u: Units) {
  const out = new Map<string, string[]>();
  rows.forEach((row, i) => {
    const keys = new Set(u.doc.get(row.path) ?? []);
    for (let j = i + 1; j < rows.length && rows[j]!.depth > row.depth; j++) {
      for (const k of u.doc.get(rows[j]!.path) ?? []) {
        keys.add(k);
      }
    }
    out.set(row.path, [...keys]);
  });
  return out;
}

/**
 * Marks these reviewed or not, a step ⌘Z takes back; a check rings, a tree's (a node, a flow) unlike code's, and brighter when it
 * finishes a flow or the whole change; an uncheck rings only where the settings say so. Marking many leaves the must-read changes to their own check (shared/first.ts#bulk).
 */
export function check(
  asked: readonly string[],
  on: boolean,
  u: Units,
  titles: ReadonlyMap<string, string>,
  kind: "tree" | "code",
  /** A card's own check: every change on it is in view, so must-read ones are marked too. */
  own = false,
  /** What else the press changed, taken back and made again in the same step: the Wizard's steps with nothing to mark. */
  also?: (on: boolean) => void
) {
  const before = marks.value;
  const was = marked.value;
  const { keys, held } = own
    ? { keys: [...asked], held: 0 }
    : bulk(asked, on, u.must, before);
  const files = [...u.files.values()].filter((ks) =>
    ks.some((k) => keys.includes(k))
  ).length;
  const by =
    kind === "tree"
      ? "node"
      : keys.length === 1
        ? "change"
        : files === 1
          ? "file"
          : "all";
  mark(keys, on, (k) => u.lines.get(k), undefined, by);
  const after = marks.value;
  const fresh = keys.filter((k) => before.has(k) !== on);
  const all =
    on &&
    u.all.length > 0 &&
    u.all.every((k) => after.has(k)) &&
    !u.all.every((k) => before.has(k));
  const flow = on
    ? [...u.doc].find(
        ([, ks]) =>
          ks.length &&
          ks.some((k) => keys.includes(k)) &&
          ks.every((k) => after.has(k)) &&
          !ks.every((k) => before.has(k))
      )
    : undefined;
  also?.(true);
  // Undone, each mark is as it was: what was marked before stays so, remembering what it did
  const back = () => (
    also?.(false),
    mark(
      keys.filter((k) => before.has(k)),
      true,
      (k) => u.lines.get(k),
      was,
      by
    ),
    mark(
      keys.filter((k) => !before.has(k)),
      false,
      undefined,
      undefined,
      by
    )
  );
  const said = all
    ? "Everything in this change is reviewed"
    : flow
      ? `Flow reviewed: ${titles.get(flow[0]) ?? flow[0]}`
      : fresh.length || !held
        ? `${on ? "Marked" : "Unmarked"} ${plural(fresh.length, kind === "code" ? "change" : "mark")} reviewed`
        : "Nothing marked";
  const text = held ? `${said} · ${held} must-read to check one by one` : said;
  if (fresh.length || also) {
    step(
      text,
      back,
      () => (also?.(true), mark(keys, on, (k) => u.lines.get(k), undefined, by))
    );
  }
  // Steps are quiet; one that left must-read changes open says so
  if (held) {
    toast(text);
  }
  const s = settings.value;
  if (on && s.sound && keys.length) {
    chime(all ? "all" : flow ? "flow" : kind, s.volume);
  } else if (!on && s.sound && s.unsound && fresh.length) {
    // The whole change unchecked at once, or a check or a few
    const every = u.all.length > 1 && u.all.every((k) => before.has(k));
    chime(
      every && !u.all.some((k) => after.has(k)) ? "undoAll" : "undo",
      s.volume
    );
  }
}

/**
 * A list's Check all: what's `shown` marked, the must-read left for their own check; or, once `all` of it is marked, what the filter
 * hides too, all of it unmarked, to start again. With only what the filter hides left, it says so.
 */
export function checkAll(
  all: readonly string[],
  shown: readonly string[],
  u: Units,
  titles: ReadonlyMap<string, string>
) {
  const off = checkedAll(all, u.must, marks.value);
  // The must-read ones left are for their own checks, wherever they are
  const left = all.filter((k) => !marks.value.has(k) && !u.must.has(k));
  const seen = new Set(shown);
  if (left.length && !left.some((k) => seen.has(k))) {
    toast(`${plural(left.length, "change")} left, hidden by the filter`);
  } else {
    check(off ? all : shown, !off, u, titles, "code");
  }
}

/** Check all, or Uncheck all once everything is, in Review, Diff and the Wizard alike: its checks struck through as it turns. */
export const AllButton = ({
  done,
  what,
  held = 0,
  keyed,
  onClick,
}: {
  done: boolean;
  /** Must-read changes not marked yet: Check all leaves them, and says how many. */
  held?: number;
  /** What it checks, in words: "every change listed". */
  what: string;
  /** Enter twice checks the same, and Backspace twice unchecks it: its tooltip says so. */
  keyed?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    class={`btn small ghost square ckall ${done ? "done" : ""}`}
    aria-label={done ? "Uncheck all" : "Check all"}
    {...tip(
      done
        ? `Uncheck all: mark ${what} not reviewed, to start again${held ? `. ${plural(held, "must-read change")} left, each for its own check` : ""}`
        : `Check all: mark ${what} reviewed; a must-read one is left for its own check`,
      ...(keyed ? [done ? ("unmarkNode" as const) : ("markNode" as const)] : [])
    )}
    onClick={onClick}
  >
    <CheckAll size={15} />
  </button>
);

/** A key that would leave a mark as it is says so: Space alone never unmarks, and Ctrl and Space never marks. */
export const said = (on: boolean) =>
  toast(
    on
      ? `Already reviewed: ${caps(KEYS.uncheck[0]).join(" ")} marks it not reviewed`
      : "Not reviewed yet: nothing to unmark"
  );

/** Each doc's title, from the catalog and the review. */
export const titlesOf = (cat: Catalog, r: Review) =>
  new Map([
    ...cat.flows.map((f) => [f.path, f.title] as const),
    ...r.docs.map((d) => [d.path, d.title] as const),
    [LOOSE, "Code no node explains"],
  ]);

/**
 * W and S down the map's rows, each at its number under the one focused, else its first, A and D along a row; down the PR view's
 * files, D opening one in Diff. Enter and Space press what's focused, as anywhere.
 */
function walkRows(k: "up" | "down" | "out" | "in") {
  const at = document.activeElement as HTMLElement;
  const buttons = (r: Element) => [
    ...r.querySelectorAll<HTMLElement>("button"),
  ];
  const row = at.closest(".mtable2 tbody tr");
  if (row && (k === "out" || k === "in")) {
    walk(buttons(row), k === "in");
  } else if (k === "in") {
    at.closest<HTMLElement>(".prb-files button")?.click();
  } else if (k !== "out") {
    const col = at.closest("td")?.cellIndex;
    walk(
      [
        ...document.querySelectorAll(".mtable2 tbody tr, .prb-files li"),
      ].flatMap((r) => {
        const all = buttons(r);
        return (
          // From the row the keys are in, a node's name in it too
          (r.contains(at) ? at : undefined) ??
          all.find((b) => b.closest("td")?.cellIndex === col) ??
          all[0] ??
          []
        );
      }),
      k === "down"
    );
  }
}

function Workspace({
  review,
  full,
  entry,
}: {
  review: Review;
  full?: Review;
  entry?: Entry;
}) {
  const r = route.value;
  const views = useMemo(
    () => review.docs.map((d) => docView(review, d)),
    [review]
  );
  const u = useMemo(() => units(review, views), [review, views]);
  // Its PR, when its branch has one: the title and number first, the branch after
  const pr = entry && prsHere().get(entry.id)?.[0];
  const mode: Mode = r.mode ?? "split";
  // The view the PR view was opened from, which its close button goes back to (round 17)
  const before = useRef<Mode>("split");
  if (mode !== "pr") {
    before.current = mode;
  }
  const st = useMemo(() => stats(review), [review]);
  const titles = useMemo(
    () => titlesOf(project.value!.catalog, review),
    [project.value, review]
  );
  // Files, as the header counts them (a tree doc whose changes no code backs among them): each one once every change in it is marked
  const done = filesDone(u.files, marks.value);
  const repo = repoShown(review);
  const id = r.entry ?? entry?.id ?? "";
  // The verdict, the turn and when you looked are the branch's, whatever commits of it are picked
  const whole = r.commits ? full : review;
  useLooked(id, whole);
  // A PR's files checked whole here marked Viewed on GitHub: the branch's whole files, so none while commits of it are picked
  useViewed(r.commits ? undefined : id, u.files);
  useEffect(() => void loadPrereview(id), [id]);
  // Marks made now remember this revision: the branch's, whatever commits of it are picked
  useEffect(
    () => void (revNow.value = revOf(whole ?? review)),
    [whole, review]
  );
  // Q and E switch the tabs; in Flags, W and S go to the flag before, or the next with no answer; in the map and the PR view they walk
  // the rows (walkRows); R approves, Shift and R asks for
  // changes, each pressed again taking it back, the verdict's bar Diff's; Shift and G opens its PR on GitHub; Shift and P its view, or
  // back to the view before
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // Nothing open over the page, but C closing the commits picker it opened
      if (
        inField(e) ||
        (covered() && !(pickerOpen.value && hit(e, "commits")))
      ) {
        return;
      }
      const k = which(e, [
        "prevTab",
        "nextTab",
        "commits",
        "approve",
        "changes",
        "github",
        "description",
        ...(mode === "flags"
          ? (["up", "down", "showFlag"] as const)
          : mode === "split"
            ? []
            : (["up", "down", "out", "in"] as const)),
      ]);
      if (!k) {
        return;
      }
      e.preventDefault();
      if (k === "github") {
        openPr(pr?.url);
      } else if (k === "description") {
        // The PR view, or back to the view it was opened from, as its close button; by the route's mode now, as Q and E go
        patch({ mode: route.value.mode === "pr" ? before.current : "pr" });
      } else if (k === "prevTab" || k === "nextTab") {
        // The mode as the route has it now: a press before this view drew the last one goes on from it
        const i = MODES.indexOf(route.value.mode ?? "split");
        patch({
          mode: MODES[
            (i + (k === "nextTab" ? 1 : MODES.length - 1)) % MODES.length
          ],
        });
      } else if (mode === "flags" && (k === "up" || k === "down")) {
        nextFlag(review, k === "up");
      } else if (k === "up" || k === "down" || k === "out" || k === "in") {
        walkRows(k);
      } else if (k === "showFlag") {
        // The flag at hand: the one W or S went to last, else the first
        pressKey(
          k,
          (lastFlag &&
            document.querySelector(`[data-flag="${CSS.escape(lastFlag)}"]`)) ||
            document.querySelector(".flags")
        );
      } else if (k === "commits") {
        if (entry?.target.kind === "branch") {
          pickerOpen.value = !pickerOpen.value;
        }
      } else if (whole) {
        judgeKey(k, id, whole);
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  return (
    <div class="review">
      <ZenHead
        review={review}
        entry={entry}
        where={mode === "split" ? titles.get(r.doc ?? "") : undefined}
        done={done}
        total={u.files.size}
      >
        <PrStack entry={entry?.id} />
        <div class="rhead">
          <div class="rtitle">
            <ChangeTitle review={review} entry={entry}>
              {entry?.target.kind === "branch" && <Commits entry={id} />}
            </ChangeTitle>
            <div class="l2">
              {repo && (
                <span>
                  <span class="sha">{repo.base.slice(0, 7)}</span> →{" "}
                  <span class="sha">
                    {repo.head ? repo.head.slice(0, 7) : "working tree"}
                  </span>
                </span>
              )}
              <span>{plural(st.flows, "flow")} changed</span>
              <span>{plural(u.files.size, "file")}</span>
              <span>
                <span class="plus">+{st.added}</span>{" "}
                <span class="minus">−{st.removed}</span>
              </span>
              {entry?.subject && <span class="faint">{entry.subject}</span>}
            </div>
            <Rounds review={review} />
          </div>
          <div class="tools">
            <span
              class="progress"
              {...tip(
                "Files reviewed: a file counts once every change in it is marked, a tree doc's changes no code backs included"
              )}
            >
              <Ring done={done} total={u.files.size} />
              <span class="num">
                {done}/{u.files.size} files reviewed
              </span>
            </span>
          </div>
          <ReadFirst review={review} u={u} id={id} />
        </div>
      </ZenHead>
      {mode === "map" ? (
        <MapView review={review} views={views} u={u} />
      ) : mode === "flags" ? (
        <FlagsView review={review} views={views} />
      ) : mode === "pr" ? (
        <PrView
          review={review}
          views={views}
          entry={entry}
          onClose={() => patch({ mode: before.current })}
        />
      ) : (
        <Panels review={review} views={views} u={u} />
      )}
    </div>
  );
}

/** Opens a change's PR on GitHub, as Shift and G and the box do in Review; a change with none says so. */
export const openPr = (url: string | undefined) =>
  url
    ? void open(url, "_blank", "noopener")
    : toast("This change has no PR on GitHub");

/** A change's title, Review's and Diff's: its PR's number and title, its branch after; else the change; uncommitted changes say so. */
export function ChangeTitle({
  review,
  entry,
  children,
}: {
  review: Review;
  entry?: Entry;
  children?: ComponentChildren;
}) {
  const prs = entry && prsHere().get(entry.id);
  return (
    <div class="l1">
      {prs ? (
        <>
          <span class="rpr">
            <span class="faint">
              <PrRefs prs={prs} size={16} />
            </span>{" "}
            {prs[0]!.title}
          </span>
          <span class="mono faint rbranch">{entry?.label}</span>
        </>
      ) : (
        <>
          <EntryIcon entry={entry} size={16} />
          <span class="mono">{entry?.label ?? what(review)}</span>
        </>
      )}
      {review.target.kind === "worktree" && (
        <Badge tone="amber">uncommitted</Badge>
      )}
      {children}
    </div>
  );
}

let lastFlag = "";
/**
 * The next flag with no answer after one, the one gone to last unless named: shown in Flags, its answer box focused, with a glow;
 * else a word that none is left.
 */
export function nextFlag(r: Review, back = false, from = lastFlag) {
  // Back: the flag before, answered or not, to read or change its answer
  const f = flagAfter(
    r.flags,
    from,
    (x) => back || !answers.value[x.text]?.trim(),
    back
  );
  if (!f) {
    return toast(back ? "No flags" : "Every flag is answered");
  }
  lastFlag = f.text;
  patch({ mode: "flags" });
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>(
      `[data-flag="${CSS.escape(f.text)}"]`
    );
    if (!el) {
      return;
    }
    el.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    flash(el);
    el.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, 60);
}

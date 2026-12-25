import { doubtsIn, revOf } from "@treefy/core";
import type { Catalog, Doubt, Doubted, FileChange, Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Empty, EntryIcon, Loading, Ring } from "../../shared/bits";
import { docView } from "../../shared/derive";
import { bulk, checkedAll } from "../../shared/first";
import { Alert, CheckAll, ChevronRight, Columns } from "../../shared/icons";
import { caps, hit, inField, KEYS, which } from "../../shared/keys";
import { filesDone } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { tally } from "../../shared/noise";
import { hides, NoiseMenu, useGenerated } from "../../shared/NoiseMenu";
import { outline } from "../../shared/outline";
import type { OutlineRow } from "../../shared/outline";
import { PrRefs } from "../../shared/PrMark";
import { entryIn, prsHere } from "../../shared/prs";
import { holdView } from "../../shared/scroll";
import { chime } from "../../shared/sound";
import { tip } from "../../shared/Tip";
import { store as kept, plural } from "../../shared/util";
import {
  doubts,
  errors,
  fill,
  loadPrereview,
  loadReview,
  mark,
  marked,
  marks,
  project,
  reviews,
  revNow,
  route,
  settings,
  step,
  toast,
} from "../../store";
import type { Entry } from "../../types";
import { PrStack } from "../prs/PrStack";
import { firstEntry } from "../shell/Shell";
import { changesFor } from "./cards";
import { Commits, pickerOpen } from "./Commits";
import { tooNew, useUnits } from "./news";
import { LOOSE } from "./one";
import { Panes, wide } from "./Panes";
import { Message, useMessage } from "./PrText";
import { Rounds } from "./Rounds";
import {
  judgeKey,
  useLooked,
  useViewed,
  VerdictBar,
  verdicts,
} from "./Verdict";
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

/** The card heading a pane, by its top: the one the keys start from when none is picked. */
export const cardInView = (pane: Element | null | undefined) => {
  const top = pane?.getBoundingClientRect().top ?? 0;
  return [
    ...(pane?.querySelectorAll<HTMLElement>(".chg[data-hunk]") ?? []),
  ].find((c) => c.getBoundingClientRect().bottom > top + 1);
};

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
        depth: 0,
        loose: false,
      });
    }
  }
  return rows;
}

/**
 * Marks these reviewed or not, a step ⌘Z takes back; a check rings, a tree's (a node, a flow) unlike code's, and brighter when it
 * finishes a flow or the whole change; an uncheck is quiet. Marking many leaves the must-read changes to their own check (shared/first.ts#bulk).
 * None is marked where one came as the press did (news.ts#tooNew): then it gives false, so what called it stays there.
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
  if (on && tooNew(asked)) {
    return false;
  }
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
        ? `Marked ${kind === "code" ? plural(fresh.length, "change") : "a node"} ${on ? "" : "not "}reviewed`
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
  }
  return true;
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

/** Once all of a change is reviewed, what's left is the verdict: its keys, as its buttons are small in the header. */
export const allRead = () =>
  toast(
    "All of it is reviewed: [[approve]] approves it, [[changes]] asks for changes",
    "edge"
  );

/** Each doc's title, from the catalog and the review. */
export const titlesOf = (cat: Catalog, r: Review) =>
  new Map([
    ...cat.flows.map((f) => [f.path, f.title] as const),
    ...r.docs.map((d) => [d.path, d.title] as const),
    [LOOSE, "Everything else"],
  ]);

/** What the header's message is: its agent's for this review, else its PRs', each repo's; none where it has neither. */
const MESSAGE = "treefy:message";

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
  const m = marks.value;
  const views = useMemo(
    () => review.docs.map((d) => docView(review, d)),
    [review]
  );
  const u = useUnits(review, views);
  const prs = (entry && prsHere().get(entry.id)) ?? [];
  // Files, as the header counts them (a tree doc whose changes no code backs among them): each one once every change in it is marked
  const done = filesDone(u.files, m);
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
  // The PR's message, in the header: as you left it; at first shut, but where no flow explains the change, as it says all there is
  const message = useMessage(id, prs);
  const [told, setTold] = useState(() =>
    kept.get<boolean | null>(MESSAGE, null)
  );
  const open = message.length > 0 && (told ?? !review.links.length);
  const tell = (on: boolean) => {
    kept.set(MESSAGE, on);
    setTold(on);
  };
  // Opened while the header is a line, it takes the focus, which lays the header whole over what you read (modules/shell/zen.ts)
  const reach = () =>
    requestAnimationFrame(() => {
      if (document.documentElement.dataset.zen === "slim") {
        document.querySelector<HTMLElement>(".rmsg")?.focus();
      }
    });
  // Asked for by the box or a note's place in it (shared/from.ts#placeRoute): opened each time, so the route forgets it at once
  useEffect(() => {
    if (r.mode === "pr") {
      setTold(true);
      fill({ mode: undefined });
      reach();
    }
  }, [r.mode]);
  // The filter, over all of the change
  const gen = useGenerated(review);
  const all = useMemo(
    () => changesFor("all", review, undefined, undefined, undefined),
    [review]
  );
  const noise = all.map(
    (x) =>
      [x.f, m.has(u.change.get(x.key) ?? ""), x.i] as [
        FileChange,
        boolean,
        number,
      ]
  );
  // R approves, Shift and R asks for changes, each pressed again taking it back; Shift and G opens its PR on GitHub, Shift and P the
  // PR's message, C the commits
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
        "commits",
        "approve",
        "changes",
        "github",
        "description",
      ]);
      if (!k) {
        return;
      }
      e.preventDefault();
      if (k === "github") {
        openPr(prs[0]?.url);
      } else if (k === "description") {
        if (message.length) {
          tell(!open);
          reach();
        } else {
          toast("This change has no PR message");
        }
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
  const total = u.files.size;
  const over = total > 0 && done === total;
  const [pr] = prs;
  // A commit by itself goes by what it says
  const lone = entry?.target.kind === "commit";
  return (
    <div class="review">
      <ZenHead review={review} entry={entry} done={done} total={total}>
        <div class="rhead">
          <div class="rtitle">
            <h1>
              {pr ? (
                <>
                  <span class="faint">
                    <PrRefs prs={prs} size={16} />
                  </span>{" "}
                  {pr.title}
                </>
              ) : (
                <>
                  <EntryIcon entry={entry} size={16} />{" "}
                  {(lone && entry.subject) || (entry?.label ?? what(review))}
                </>
              )}
            </h1>
            <div class="rfacts">
              {pr ? (
                <span class="mono">
                  {pr.head} → {pr.base}
                </span>
              ) : (
                <span>
                  {entry?.target.kind === "worktree"
                    ? "Uncommitted changes"
                    : lone
                      ? entry.label
                      : entry?.subject}
                </span>
              )}
              {entry?.target.kind === "branch" && <Commits entry={id} />}
              {message.length > 0 && (
                <button
                  type="button"
                  class="btn small ghost rtell"
                  aria-expanded={open}
                  {...tip(
                    open ? "Fold the message" : "Read what the PR says",
                    "description"
                  )}
                  onClick={() => tell(!open)}
                >
                  <ChevronRight size={13} /> Message
                </button>
              )}
            </div>
          </div>
          <div class="tools">
            <NoiseMenu
              counts={tally(noise, gen)}
              off={
                noise.filter(([f, done, i]) => hides(f, done, gen, i)).length
              }
              what="changes"
            >
              <div class="mg">Show</div>
              {[
                { on: false, words: "The picked node's changes" },
                { on: true, words: "Every change, file by file" },
              ].map(({ on, words }) => (
                <button
                  type="button"
                  key={words}
                  role="menuitemradio"
                  aria-checked={wide.value === on}
                  class={`mi nrow ${wide.value === on ? "on" : ""}`}
                  onClick={() => (wide.value = on)}
                >
                  <span class="nck dot" />
                  <span>{words}</span>
                </button>
              ))}
            </NoiseMenu>
            <span
              class="progress"
              {...tip("Files reviewed: a file counts once all of it is")}
            >
              <Ring done={done} total={total} />
              <span class="num">
                {done}/{total}
              </span>
            </span>
            {/* What was said of it, and with nothing in it to check, what to say; all read, that comes where the reading ends (Panes) */}
            {whole && !over && (!total || verdicts.value[id]) && (
              <VerdictBar entry={id} r={whole} />
            )}
          </div>
          <PrStack entry={entry?.id} />
          {open && <Message parts={message} entry={id} />}
          <Rounds review={review} />
        </div>
      </ZenHead>
      <Panes
        review={review}
        views={views}
        u={u}
        gen={gen}
        end={
          whole &&
          over && (
            <>
              <span class="faint">
                {r.commits
                  ? "These commits are reviewed"
                  : "All of it is reviewed"}
              </span>
              <VerdictBar entry={id} r={whole} words />
            </>
          )
        }
      />
    </div>
  );
}

/** Opens a change's PR on GitHub, as Shift and G and the box do in Review; a change with none says so. */
export const openPr = (url: string | undefined) =>
  url
    ? void open(url, "_blank", "noopener")
    : toast("This change has no PR on GitHub");

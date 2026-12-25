import { doubtsIn, heldAt, revOf } from "@treefy/core";
import type { Catalog, Doubt, Doubted, FileChange, Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Empty, Loading } from "../../shared/bits";
import { docView } from "../../shared/derive";
import { bulk, checkedAll } from "../../shared/first";
import { Alert, Columns } from "../../shared/icons";
import { caps, hit, inField, KEYS, which } from "../../shared/keys";
import { filesDone } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { tally } from "../../shared/noise";
import { hides, NoiseMenu, useGenerated } from "../../shared/NoiseMenu";
import { outline } from "../../shared/outline";
import type { OutlineRow } from "../../shared/outline";
import { entryIn, prsHere } from "../../shared/prs";
import { holdView } from "../../shared/scroll";
import { chime } from "../../shared/sound";
import { plural } from "../../shared/util";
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
import { firstEntry } from "../shell/Shell";
import { changesFor } from "./cards";
import { Commits, pickerOpen } from "./Commits";
import { FileCount, Head } from "./Head";
import { tooNew, useUnits } from "./news";
import { LOOSE } from "./one";
import { Panes } from "./Panes";
import { Message, useMessage } from "./PrText";
import { Rounds } from "./Rounds";
import { afresh, remember, useSince } from "./since";
import {
  judgeKey,
  useLooked,
  useViewed,
  VerdictBar,
  verdicts,
} from "./Verdict";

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
  const told = remember(u, new Set([...before, ...keys]));
  mark(keys, on, told, undefined, by);
  const after = marks.value;
  // Of what the change holds: a mark of what it held before is taken off without a word
  const live = new Set(u.all);
  const fresh = keys.filter((k) => before.has(k) !== on && live.has(k));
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
      told,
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
    step(text, back, () => (also?.(true), mark(keys, on, told, undefined, by)));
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
 * Check all: what's `shown` marked, the must-read left for their own check; or, once all the page shows is, `mine`, every mark of the
 * change taken off, whatever a filter hides or another page alone shows, to start again. With only what the filter hides left, it says so.
 */
export function checkAll(
  mine: readonly string[],
  shown: readonly string[],
  u: Units,
  titles: ReadonlyMap<string, string>
) {
  const off = checkedAll(mine, u.must, marks.value);
  // The must-read ones left are for their own checks, wherever they are
  const left = mine.filter((k) => !marks.value.has(k) && !u.must.has(k));
  const seen = new Set(shown);
  if (left.length && !left.some((k) => seen.has(k))) {
    toast(`${plural(left.length, "change")} left, hidden by the filter`);
  } else if (!off) {
    check(shown, true, u, titles, "code");
  } else if (check(everyMark(u), false, u, titles, "code", false, afresh())) {
    startedOver();
  }
}
/** Every mark of a change, those of what it held before too, or a review started again would be of what moved since the last one. */
export const everyMark = (u: Units) =>
  route.value.commits ? u.all : [...new Set([...u.all, ...marks.value])];

/** Said once everything is unchecked at once, as it's much to lose by a slip. */
export const startedOver = () =>
  toast("Nothing is marked reviewed any more: [[undo]] takes that back");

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
  const { since, news } = useSince(id, u, whole);
  useLooked(id, whole);
  // A PR's files checked whole here marked Viewed on GitHub: the branch's whole files, so none while commits of it are picked
  useViewed(r.commits ? undefined : id, u.files);
  useEffect(() => void loadPrereview(id), [id]);
  // Marks made now remember this revision: the branch's, whatever commits of it are picked
  useEffect(
    () => void (revNow.value = revOf(whole ?? review)),
    [whole, review]
  );
  // The PR's message, in the page's corner: shut till you ask for it, by its handle, its key, the box or a note's place in it
  // (shared/from.ts#placeRoute), whose ask the route forgets at once, so each opens it again
  const message = useMessage(id, prs);
  const [told, tell] = useState(false);
  const open = told && message.length > 0;
  useEffect(() => {
    if (r.mode === "pr") {
      tell(true);
      fill({ mode: undefined });
    }
  }, [r.mode]);
  // The filter, over all of the change
  const gen = useGenerated(review);
  const all = useMemo(
    () =>
      changesFor("all", review).filter(
        (x) => !news?.old.has(u.change.get(x.key) ?? "")
      ),
    [review, news, u]
  );
  const noise = all.map(
    (x) =>
      [x.f, m.has(u.change.get(x.key) ?? ""), x.i] as [
        FileChange,
        boolean,
        number,
      ]
  );
  const titles = useMemo(
    () => titlesOf(project.value!.catalog, review),
    [project.value, review]
  );
  /** Every mark but those of the changes the filter hides. */
  const shown = () => {
    const away = new Set(
      all.flatMap((x, i) =>
        hides(...(noise[i]!.slice(0, 2) as [FileChange, boolean]), gen, x.i)
          ? (u.change.get(x.key) ?? [])
          : []
      )
    );
    return u.all.filter((k) => !away.has(k));
  };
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
  const verdict = verdicts.value[id];
  return (
    <div class="review">
      <Head
        review={review}
        entry={entry}
        count={
          <>
            {entry?.target.kind === "branch" && <Commits entry={id} />}
            {whole && verdict && (
              <span class={`csaid ${verdict.kind}`}>
                {verdict.kind === "changes"
                  ? "Changes asked for"
                  : heldAt(verdict.rev, revOf(whole))
                    ? "Approved"
                    : "Approved before it changed"}
              </span>
            )}
            <FileCount
              files={total}
              done={done}
              mine={u.all}
              shown={shown}
              u={u}
              titles={titles}
              since={since}
            />
          </>
        }
      >
        <NoiseMenu
          counts={tally(noise, gen)}
          off={noise.filter(([f, done, i]) => hides(f, done, gen, i)).length}
          what="changes"
        />
      </Head>
      <Panes
        review={review}
        views={views}
        u={u}
        since={since}
        news={news}
        gen={gen}
        end={
          whole && (
            <>
              {(over || !total) && (
                <span class="faint">
                  {total
                    ? r.commits
                      ? "These commits are reviewed"
                      : "All of it is reviewed"
                    : "Nothing in it to check"}
                </span>
              )}
              <VerdictBar
                entry={id}
                r={whole}
                words
                of={r.commits ? entry?.label : undefined}
              />
            </>
          )
        }
      >
        <Message parts={message} entry={id} open={open} onOpen={tell} />
      </Panes>
      <Rounds review={review} />
    </div>
  );
}

/** Opens a change's PR on GitHub, as Shift and G and the box do in Review; a change with none says so. */
export const openPr = (url: string | undefined) =>
  url
    ? void open(url, "_blank", "noopener")
    : toast("This change has no PR on GitHub");

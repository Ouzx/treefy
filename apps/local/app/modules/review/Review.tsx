import {
  docDiff,
  doubtsIn,
  leads,
  nodes,
  parse,
  symbolLines,
  treeDoc,
  revOf,
} from "@treefy/core";
import type {
  Catalog,
  DocChange,
  Doubt,
  Doubted,
  FileChange,
  Flag,
  Hunk,
  Link,
  Review,
  TourStep,
} from "@treefy/core";
import { Fragment } from "preact";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { body as prBody, quiet, unanswered, WORD } from "../../../../cli/body";
import { CallPop, LineCall } from "../../shared/AgentCall";
import {
  covered,
  Badge,
  CALL_WORDS,
  CallMark,
  DOUBT,
  Empty,
  EntryIcon,
  flash,
  Keys,
  Loading,
  Ring,
  Seg,
  Spans,
  pressKey,
  keepBelow,
  resizeDrag,
  reveal,
  roomy,
  tip,
  unreveal,
  useFold,
} from "../../shared/bits";
import {
  body,
  docView,
  flagAfter,
  flagWords,
  hk,
  KINDS,
  KIND_ORDER,
  stats,
} from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { FileTree } from "../../shared/FileTree";
import {
  bulk,
  callPins,
  codeCalls,
  nodeCalls,
  pinnedRows,
  placeCalls,
  readFirst,
} from "../../shared/first";
import type { First } from "../../shared/first";
import {
  CheckButton,
  DetailsToggle,
  FlowTree,
  TreeLine,
} from "../../shared/FlowTree";
import type { Decor } from "../../shared/FlowTree";
import { paint, useTokens } from "../../shared/highlight";
import {
  CtxRows,
  dragLines,
  MoreLines,
  pickTip,
  priorOf,
  revertHunk,
  SinceLines,
  sideOf,
  sides,
  sidesOf,
  Split,
  twoSided,
  UndoHunk,
  useWidth,
  widest,
} from "../../shared/Hunk";
import type { Focus } from "../../shared/Hunk";
import {
  Alert,
  Book,
  Check,
  ChevronsRight,
  Columns,
  External,
  FileIcon,
  Flag as FlagIcon,
  Grid,
  Message,
  PanelLeft,
  PanelRight,
  PullRequest,
  PathIcon,
  X,
} from "../../shared/icons";
import {
  caps,
  controlOf,
  enterOpens,
  hit,
  inField,
  KEYS,
  keyName,
  spaceDoes,
  stepFrom,
  stepTo,
  twice,
  which,
} from "../../shared/keys";
import {
  columns,
  gapsOf,
  between,
  indentOf,
  numbered,
  opened,
  positions,
} from "../../shared/lines";
import type { Ctx, Gap } from "../../shared/lines";
import {
  count,
  filesDone,
  filesOf,
  shareOf,
  span,
  stateOf,
  units,
  where,
} from "../../shared/marks";
import type { State, Units } from "../../shared/marks";
import { render as md } from "../../shared/md";
import { respaced } from "../../shared/moves";
import { tally } from "../../shared/noise";
import type { Noise } from "../../shared/noise";
import {
  flip,
  hidden,
  hides,
  NoiseMenu,
  useGenerated,
} from "../../shared/NoiseMenu";
import { Outline, outline } from "../../shared/outline";
import type { OutlineRow } from "../../shared/outline";
import { asked, explainAsk, prAsk } from "../../shared/prs";
import { chime } from "../../shared/sound";
import {
  ancestors,
  groups,
  nodeLinks,
  places,
  rootOf,
} from "../../shared/tree";
import {
  ago,
  flowDrag,
  plural,
  runs,
  splitPath,
  store as kept,
} from "../../shared/util";
import { VList } from "../../shared/VList";
import { wordMarks } from "../../shared/words";
import {
  active,
  answers,
  askAgent,
  doubts,
  errors,
  fill,
  go,
  here,
  loadPrereview,
  loadReview,
  mark,
  marked,
  marks,
  name,
  notes,
  notesOn,
  patch,
  prereviews,
  project,
  readFile,
  revNow,
  reviews,
  route,
  sessionOpen,
  setAnswer,
  settings,
  shown,
  src,
  step,
  toast,
  writeNote,
} from "../../store";
import type { Mode } from "../../store";
import type { Entry } from "../../types";
import { resolveDoc } from "../docs/Docs";
import { findOpen } from "../find/FindBar";
import { PrStack } from "../prs/Prs";
import { linked, NotHere } from "../settings/LinkedRepos";
import { firstEntry, prsHere } from "../shell/Shell";
import { Commits, pickerOpen } from "./Commits";
import { Rounds } from "./Rounds";
import { judge, useLooked, VerdictBar, verdicts } from "./Verdict";

const gone = new WeakMap<Review, Set<string>>();
/** The nodes a review's diff trees hold only before the change, as `doc#id`. */
function removedIn(r: Review) {
  let out = gone.get(r);
  if (!out) {
    out = new Set(
      r.docs.flatMap((d) =>
        nodes(parse(d.tree)).flatMap(([id, n]) =>
          n.diff === "-" ? [`${d.path}#${id}`] : []
        )
      )
    );
    gone.set(r, out);
  }
  return out;
}

/** A node's name short enough for a chip or a title: a root's sentence is cut at its colon, anything else at 60 characters. */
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
      entry={p.entries.find((e) => e.id === id)}
    />
  );
}

/** A change picked by a press on its own card: it is in view already, so picking it moves nothing. Any key lets go of it. */
let quietPick = false;
/** Whether the last pick was a press on its card, which it lets go of: Review's and the Wizard's cards pick so. */
export const pressed = () => {
  const was = quietPick;
  quietPick = false;
  return was;
};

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
 * Shift with W or S: more of the file around what you read, in the card picked: the gap nearest above the pane's reading line, a
 * third down it, opens toward it, or the nearest below; else the card's first or last. Pressed again, the same gap opens on.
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
  const row = b.closest(".cgaps") ?? b;
  b.click();
  requestAnimationFrame(() => reveal(row, false));
}

/** What draws a change, by its key: a key's NUL (lib/derive.ts#hk) is no selector's, so it's matched as data. */
export const hunkIn = (root: ParentNode | null | undefined, key: string) =>
  [...(root?.querySelectorAll<HTMLElement>("[data-hunk]") ?? [])].find(
    (e) => e.dataset.hunk === key
  );

/** The review's tabs, in the order Q and E go through them. */
const MODES: Mode[] = ["split", "map", "flags"];
/**
 * The flow's tree's width: auto, as a review first opens, its widest row's and never past half of it and the code (styles.css,
 * .panes4); dragged, a share of the code's, kept.
 */
type FlowWidth = number | "auto";

export const what = (r: Review) =>
  r.target.kind === "branch"
    ? `the branch ${r.target.name}`
    : r.target.kind === "worktree"
      ? `the uncommitted changes in ${r.target.path}`
      : `the commit ${r.target.rev}`;

/** Whether a key press belongs to a field, not to the page's shortcuts. */
export const typing = inField;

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
 * finishes a flow or the whole change. Marking many leaves the must-read changes to their own check (lib/first.ts#bulk).
 */
export function check(
  asked: readonly string[],
  on: boolean,
  u: Units,
  titles: ReadonlyMap<string, string>,
  kind: "tree" | "code",
  /** A card's own check: every change on it is in view, so must-read ones are marked too. */
  own = false
) {
  const before = marks.value;
  const was = marked.value;
  const { keys, held } = own
    ? { keys: [...asked], held: 0 }
    : bulk(asked, on, u.must, before);
  mark(keys, on, (k) => u.lines.get(k));
  const after = marks.value;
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
  // Undone, each mark is as it was: what was marked before stays so, remembering what it did
  const back = () => (
    mark(
      keys.filter((k) => before.has(k)),
      true,
      (k) => u.lines.get(k),
      was
    ),
    mark(
      keys.filter((k) => !before.has(k)),
      false
    )
  );
  const said = all
    ? "Everything in this change is reviewed"
    : flow
      ? `Flow reviewed: ${titles.get(flow[0]) ?? flow[0]}`
      : keys.length || !held
        ? `${on ? "Marked" : "Unmarked"} ${plural(keys.length, kind === "code" ? "change" : "mark")} reviewed`
        : "Nothing marked";
  const text = held ? `${said} · ${held} must-read to check one by one` : said;
  step(text, back, () => mark(keys, on, (k) => u.lines.get(k)));
  // Steps are quiet; one that left must-read changes open says so
  if (held) {
    toast(text);
  }
  const s = settings.value;
  if (on && s.sound && keys.length) {
    chime(all ? "all" : flow ? "flow" : kind, s.volume);
  }
}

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
  const pr = entry && prsHere().get(entry.id);
  const mode: Mode = r.mode ?? "split";
  const st = useMemo(() => stats(review), [review]);
  // Files, as the header counts them (a tree doc whose changes no code backs among them): each one once every change in it is marked
  const done = filesDone(u.files, marks.value);
  const repo = review.repos[0];
  const id = r.entry ?? entry?.id ?? "";
  // The verdict, the turn and when you looked are the branch's, whatever commits of it are picked
  const whole = r.commits ? full : review;
  useLooked(id, whole);
  useEffect(() => void loadPrereview(id), [id]);
  // Marks made now remember this revision: the branch's, whatever commits of it are picked
  useEffect(
    () => void (revNow.value = revOf(whole ?? review)),
    [whole, review]
  );
  // Q and E switch the tabs; in Flags, W and S go to the flag before, or the next with no answer; R approves, Shift and R asks for
  // changes, each pressed again taking it back; Shift and G opens its PR on GitHub
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // Nothing open over the page, but C closing the commits picker it opened
      if (
        typing(e) ||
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
        ...(mode === "flags" ? (["up", "down", "showFlag"] as const) : []),
      ]);
      if (!k) {
        return;
      }
      e.preventDefault();
      if (k === "github") {
        pressKey(k, document.querySelector(".rhead"));
      } else if (k === "prevTab" || k === "nextTab") {
        const i = MODES.indexOf(mode);
        patch({ mode: MODES[(i + (k === "nextTab" ? 1 : 2)) % 3] });
      } else if (k === "up" || k === "down") {
        nextFlag(review, k === "up");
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
        const v = verdicts.value[id];
        judge(
          id,
          whole,
          k === "approve"
            ? v?.kind === "approved" && v.rev === revOf(whole)
              ? undefined
              : "approved"
            : v?.kind === "changes"
              ? undefined
              : "changes"
        );
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  return (
    <div class="review">
      <PrStack entry={entry?.id} />
      <div class="rhead">
        <div class="rtitle">
          <div class="l1">
            {pr ? (
              <>
                <PullRequest size={16} />
                <span class="rpr">
                  <span class="faint">#{pr.number}</span> {pr.title}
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
            {entry?.target.kind === "branch" && <Commits entry={id} />}
          </div>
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
            <Rounds review={review} />
          </div>
        </div>
        <div class="tools">
          {pr?.url && (
            <a
              class="btn small ghost"
              href={pr.url}
              target="_blank"
              rel="noreferrer noopener"
              {...tip("Open its PR on GitHub", "github")}
            >
              <External size={14} /> GitHub
            </a>
          )}
          {id && whole && <VerdictBar entry={id} r={whole} />}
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
          <span {...tip("Flows, Map or Flags", "prevTab", "nextTab")}>
            <Seg<Mode>
              value={mode}
              onChange={(m) => patch({ mode: m })}
              options={[
                {
                  value: "split",
                  label: (
                    <>
                      <Columns size={14} /> Flows
                    </>
                  ),
                },
                {
                  value: "map",
                  label: (
                    <>
                      <Grid size={14} /> Map
                    </>
                  ),
                },
                {
                  value: "flags",
                  label: (
                    <>
                      <FlagIcon size={14} /> Flags{" "}
                      {review.flags.length ? (
                        <Badge tone="amber">{review.flags.length}</Badge>
                      ) : null}
                    </>
                  ),
                },
              ]}
            />
          </span>
        </div>
        <ReadFirst review={review} u={u} id={id} />
      </div>
      {mode === "map" ? (
        <MapView review={review} views={views} u={u} />
      ) : mode === "flags" ? (
        <FlagsView review={review} views={views} />
      ) : (
        <Panels review={review} views={views} u={u} />
      )}
    </div>
  );
}

const PRE_ASK =
  "Have a fresh agent, one that didn't write this change, pre-review it as the treefy skill says: it reads the change and writes `treefy prereview --write <prereview.md>`, each step's title headed ✓ (skim it), ? (look at it) or ✗ (wrong), with `at:` or `code:` naming its place and why.";
/** Asks your agent for a pre-review, as a note in the review session. */
export const askPrereview = () =>
  void askAgent(PRE_ASK).catch((e: unknown) =>
    toast(`The ask wasn't saved: ${e instanceof Error ? e.message : String(e)}`)
  );

/** Opens a change in the flows: under the first node that explains it, else with the code no node explains. */
function openChange(r: Review, file: string, hunk: number) {
  const l = r.links.find((x) => x.file === file && x.hunk === hunk);
  patch({ mode: "split", doc: l?.doc ?? LOOSE, node: l?.node, file, hunk });
  // What it went to glows a moment, once drawn
  setTimeout(() => {
    flash(hunkIn(document, hk(file, hunk)));
  }, 80);
}

/** Opens what a read-first item points at: a node, a change, or code the change left alone, in Files. */
function openFirst(x: First, r: Review, entry: string) {
  if (x.kind === "doubt") {
    return openChange(r, x.d.file, x.d.hunk);
  }
  if (x.kind === "must") {
    return openChange(r, x.file, x.hunk);
  }
  const at = x.step.at;
  if (at.doc) {
    return patch({
      mode: "split",
      doc: at.doc,
      node: at.node === undefined ? undefined : nodeId(r, at.doc, at.node),
      file: undefined,
      hunk: undefined,
    });
  }
  for (const f of r.files) {
    for (const [i, h] of f.hunks.entries()) {
      if (codeCalls({ ...EMPTY, steps: [x.step] }, f.path, [h]).length) {
        return openChange(r, f.path, i);
      }
    }
  }
  go({
    view: "files",
    file: at.file,
    line: at.lines?.[0],
    symbol: at.symbol,
    entry,
    side: "head",
  });
}
const EMPTY = { entry: "", title: "", steps: [], written: "" };
/** What a read-first item is, kept as the list changes. */
const firstKey = (x: First) =>
  x.kind === "doubt"
    ? `d:${x.d.doubt.id}`
    : x.kind === "must"
      ? x.mark
      : `${x.kind}:${x.step.title}:${JSON.stringify(x.step.at)}`;
/** A node's id in a doc of the review, by its label. */
const nodeId = (r: Review, doc: string, label: string) => {
  const d = r.docs.find((x) => x.path === doc);
  const v = d && docView(r, d);
  return v
    ? ([...v.m.names].find(([, n]) => n === label)?.[0] ?? undefined)
    : undefined;
};

/**
 * Read first: one line of what to read before the rest, in order: the pre-review's ✗ calls, its ? calls, the agent's doubts, the
 * must-read changes not yet checked; each opens what it points at, and N goes to the next. Nothing when there's nothing.
 */
function ReadFirst({
  review,
  u,
  id,
}: {
  review: Review;
  u: Units;
  id: string;
}) {
  const pre = prereviews.value.get(id);
  const list = readFirst(
    pre,
    doubtsOf(review),
    review.files,
    u.must,
    marks.value
  );
  // The one opened last, by what it is and where it was: one checked since leaves the list, and the next takes its place
  const [last, setLast] = useState({ key: "", k: -1 });
  const open = (k: number) => {
    const x = list[k];
    if (x) {
      setLast({ key: firstKey(x), k });
      openFirst(x, review, id);
    }
  };
  const at = list.findIndex((x) => firstKey(x) === last.key);
  useEffect(() => {
    here.first = list.length
      ? () =>
          open(
            at === -1
              ? Math.max(0, last.k) % list.length
              : (at + 1) % list.length
          )
      : undefined;
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || covered() || !which(e, ["readFirst"])) {
        return;
      }
      e.preventDefault();
      here.first?.();
    };
    document.addEventListener("keydown", keys);
    return () => {
      here.first = undefined;
      document.removeEventListener("keydown", keys);
    };
  });
  if (!list.length) {
    return null;
  }
  const byName = (p: string) => p.split("/").pop() ?? p;
  return (
    <div class="rfirst" role="navigation" aria-label="Read first">
      <span
        class="rfh"
        {...tip("Read these before the rest; the next one", "readFirst")}
      >
        Read first <Keys k="readFirst" />
      </span>
      <div class="rfl">
        {list.map((x, k) => {
          const f =
            x.kind === "must"
              ? review.files.find((y) => y.path === x.file)
              : undefined;
          return (
            <button
              type="button"
              key={firstKey(x)}
              class={`rfi ${k === at ? "on" : ""}`}
              onClick={() => open(k)}
              title={
                x.kind === "doubt"
                  ? `Your agent's doubt: ${x.d.doubt.why}`
                  : x.kind === "must"
                    ? "A must-read change not checked yet"
                    : `Your agent's call: ${CALL_WORDS[x.kind][0]}. ${x.step.text}`
              }
            >
              {x.kind === "doubt" ? (
                <>
                  <CallMark call={DOUBT} />
                  {byName(x.d.file)}:{x.d.lines[0]}
                  {x.d.lines[1] === x.d.lines[0] ? "" : `–${x.d.lines[1]}`}
                </>
              ) : x.kind === "must" ? (
                <>
                  <span class="rfk rfk-m">must read</span>
                  {byName(x.file)} ·{" "}
                  {f ? where(f.hunks[x.hunk], f).toLowerCase() : ""}
                </>
              ) : (
                <>
                  <CallMark call={x.kind} />
                  {short(x.step.title)}
                </>
              )}
            </button>
          );
        })}
      </div>
      {pre === null && (
        <button
          type="button"
          class="btn small ghost"
          onClick={askPrereview}
          {...tip(
            "Add a note asking your agent for a fresh agent's ✓ ? ✗ on each place"
          )}
        >
          <Message size={13} /> Ask for a pre-review
        </button>
      )}
    </div>
  );
}

/** A change as the changes panel lists it: its file, its hunk's index (-1 for a file with none) and its key. */
export interface Item {
  f: FileChange;
  i: number;
  key: string;
}
type Scope = "node" | "flow" | "file" | "all" | "loose";

/** Whether two changes next to each other in a list read on one card: a file's, unless the settings split files by their changes. */
export const oneCard = (a: Item, b: Item) =>
  !settings.value.split && a.f.path === b.f.path;

/** A list's cards in order, each with whether it's its file's first: the calls on the whole file read there. */
export const cardsOf = (items: readonly Item[]) => {
  const seen = new Set<string>();
  return runs(items, oneCard).map((its) => {
    const lead = !seen.has(its[0]!.f.path);
    seen.add(its[0]!.f.path);
    return { its, lead };
  });
};

/**
 * The changes a scope lists: a node's (the root's, its whole flow's), a flow's in its nodes' order, a file's, the loose ones, or
 * all. `own` keeps a node to its own line's, the root's too, as a step of the Wizard is.
 */
export function changesFor(
  scope: Scope,
  r: Review,
  cur: DocView | undefined,
  node: string | undefined,
  file: string | undefined,
  own = false
): Item[] {
  const byPath = new Map(r.files.map((f) => [f.path, f]));
  const every = (f: FileChange): Item[] =>
    (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).map((i) => ({
      f,
      i,
      key: hk(f.path, i),
    }));
  const fromLinks = (list: Link[]) => {
    const order = new Map(cur?.m.order.map((id, k) => [id, k]));
    const seen = new Set<string>();
    const out: Item[] = [];
    for (const l of [...list].sort(
      (a, b) => (order.get(a.node) ?? 0) - (order.get(b.node) ?? 0)
    )) {
      const key = hk(l.file, l.hunk);
      const f = byPath.get(l.file);
      if (f && !seen.has(key)) {
        (seen.add(key), out.push({ f, i: l.hunk, key }));
      }
    }
    return out;
  };
  if (scope === "node" && cur && node !== undefined) {
    return fromLinks(
      own
        ? cur.links.filter((l) => l.node === node)
        : nodeLinks(cur.links, cur.m.order, node)
    );
  }
  if (scope === "flow") {
    return cur ? fromLinks(cur.links) : [];
  }
  if (scope === "file") {
    return file && byPath.has(file) ? every(byPath.get(file)!) : [];
  }
  if (scope === "loose") {
    const linked = new Set(r.links.map((l) => hk(l.file, l.hunk)));
    return r.files.flatMap(every).filter((x) => !linked.has(x.key));
  }
  return r.files.flatMap(every);
}

/** A doc the change leaves alone, as the flow panel reads it: its tree from the catalog, its sections once its text is read. */
function useOther(
  path: string | undefined,
  views: DocView[],
  review: Review
): DocView | undefined {
  const p = project.value!;
  const flow =
    !path || path === LOOSE || views.some((v) => v.doc.path === path)
      ? undefined
      : p.catalog.flows.find((f) => f.path === path);
  const [text, setText] = useState<string | undefined>();
  useEffect(() => {
    setText(undefined);
    if (flow) {
      src.value.file(name.value, flow.path).then(setText, () => {});
    }
  }, [flow?.path]);
  return useMemo(() => {
    if (!flow) {
      return undefined;
    }
    const td = text ? treeDoc(text) : undefined;
    const d: DocChange = {
      path: flow.path,
      title: flow.title,
      status: "unchanged",
      attach: flow.attach,
      ...(td ? docDiff(td, td) : { tree: flow.tree, sections: [] }),
    };
    return docView(review, d);
  }, [flow, text, review]);
}

const toggle = (set: ReadonlySet<string>, id: string) => {
  const s = new Set(set);
  if (s.has(id)) {
    s.delete(id);
  } else {
    s.add(id);
  }
  return s;
};

/** The four panels: the root tree, the flow, the changes for what is picked in it, and the files (off until asked for). */
function Panels({
  review,
  views,
  u,
}: {
  review: Review;
  views: DocView[];
  u: Units;
}) {
  const r = route.value;
  const p = project.value!;
  const s = settings.value;
  const m = marks.value;
  const rows = useMemo(() => docRows(p.catalog, review), [p, review]);
  const sub = useMemo(() => subtree(rows, u), [rows, u]);
  const titles = useMemo(() => titlesOf(p.catalog, review), [p, review]);
  // The docs with something to review, in the root tree's order: where [ and ] and the next unreviewed thing go
  const order = useMemo(
    () => rows.map((x) => x.path).filter((x) => u.doc.get(x)?.length),
    [rows, u]
  );
  const start =
    order.find((x) => stateOf(u.doc.get(x), m) !== "done") ??
    order[0] ??
    views.find((v) => v.doc.status !== "unchanged")?.doc.path ??
    (u.loose.length ? LOOSE : (views[0]?.doc.path ?? p.catalog.root));
  const path = r.doc ?? start;
  // The flow it opens on stays put: a check that finishes it doesn't move the page to the next one
  useEffect(() => {
    if (!r.doc && start) {
      fill({ doc: start });
    }
  }, [r.doc, start]);
  const other = useOther(path, views, review);
  const cur =
    path === LOOSE
      ? undefined
      : (views.find((v) => v.doc.path === path) ?? other);

  // The root tree's panel is on at first, as an agent's change often touches several trees; the files' is off, there for the asking.
  // Each stays as you last left it, kept in this browser, every review and reload after
  const [showRoot, setShowRoot] = useState(() =>
    kept.get("treefy:root-panel", true)
  );
  const [showFiles, setShowFiles] = useState(() =>
    kept.get("treefy:files-pane", false)
  );
  useEffect(() => kept.set("treefy:root-panel", showRoot), [showRoot]);
  useEffect(() => kept.set("treefy:files-pane", showFiles), [showFiles]);
  const [wide, setWide] = useState(false);
  const [picked, setPicked] = useState<string | undefined>();
  // Going back or forward to a place without the file picked lets go of it
  useEffect(() => {
    if (picked !== undefined && r.file !== picked) {
      setPicked(undefined);
    }
  }, [r.file]);
  const [mobile, setMobile] = useState<"root" | "flow" | "changes">("flow");
  const [flowFr, setFlowFr] = useState(() =>
    kept.get<FlowWidth>("treefy:flow-w", "auto")
  );
  // The flow's tree folded to a strip, the code taking its width; kept, as the panes' widths are
  const [flowShut, setFlowShut] = useState(() =>
    kept.get("treefy:flow-shut", false)
  );
  const flipFlow = () => {
    kept.set("treefy:flow-shut", !flowShut);
    setFlowShut(!flowShut);
  };
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setClosed(new Set()), [cur?.doc.path]);
  const lastPick = useRef<"node" | "change">("node");
  // Where the keys are, on the panes too: after a key, a line along that side's top says it (the stylesheet, .keyed)
  // Among the changes, at the node card above them, the node's description: the first stop D lands on and W walks back to
  const atHead = useRef(false);
  const toSide = (v: "node" | "change") => {
    lastPick.current = v;
    atHead.current &&= v === "change";
    panes.current?.setAttribute("data-keys", v);
  };
  // The change each node was left at, by A, for D to go back to; and the card a check just marked, to keep in sight
  const left = useRef(new Map<string, string>());
  const acted = useRef<string | undefined>(undefined);
  // A press that waits for its second (Space with Double Space on, Enter, Backspace); and the word that a lone one didn't do it
  const space = useRef<{ what: string; at: number }>(undefined);
  const lone = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Shift and Enter, or Backspace, from among the changes: the next node opens at its first change left
  const into = useRef(false);
  const flowRef = useRef<HTMLElement>(null);
  const chgRef = useRef<HTMLElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  useWidth(chgRef);

  const selNode =
    r.node !== undefined && cur?.m.byId.has(r.node) ? r.node : undefined;
  const selChange =
    r.file !== undefined && r.hunk !== undefined
      ? hk(r.file, r.hunk)
      : undefined;
  const placeOf = () => `${path ?? ""}#${selNode ?? ""}`;
  // The scope follows what was picked; a change picked elsewhere (a flag, the map, a link) that the scope doesn't hold shows with its file
  const base: Scope =
    path === LOOSE
      ? "loose"
      : wide
        ? "all"
        : picked
          ? "file"
          : selNode === undefined
            ? "flow"
            : "node";
  // All of them: the must-read ones first, then by file
  const baseItems = useMemo(() => {
    const got = changesFor(base, review, cur, selNode, picked);
    const must = (x: Item) => +u.must.has(u.change.get(x.key) ?? "");
    return base === "all" ? got.sort((a, b) => must(b) - must(a)) : got;
  }, [base, review, cur, selNode, picked, u]);
  const stray =
    selChange !== undefined &&
    (base === "node" || base === "flow") &&
    !baseItems.some((x) => x.key === selChange);
  const scope: Scope = stray ? "file" : base;
  const listed = useMemo(
    () =>
      stray ? changesFor("file", review, cur, undefined, r.file) : baseItems,
    [stray, baseItems, review, cur, r.file]
  );
  // What the filter hides, apart from the change picked: n, p and the check for all walk only what's left
  const gen = useGenerated(review);
  const noisy = (it: Item) =>
    hides(it.f, m.has(u.change.get(it.key) ?? ""), gen, it.i);
  const items = listed.filter((it) => it.key === selChange || !noisy(it));
  const selItem = items.find((x) => x.key === selChange);
  // The card a change reads on: a check or a turn old beside new is the whole card's
  const cardOf = (it: Item) =>
    cardsOf(items).find((c) => c.its.includes(it))?.its ?? [it];

  const linked = useMemo(() => {
    if (!cur) {
      return new Set<string>();
    }
    if (selChange) {
      return new Set(
        cur.links
          .filter((l) => hk(l.file, l.hunk) === selChange)
          .map((l) => l.node)
      );
    }
    if (scope === "file") {
      return new Set(
        cur.links
          .filter((l) => l.file === (picked ?? r.file))
          .map((l) => l.node)
      );
    }
    return new Set<string>();
  }, [cur, selChange, scope, picked, r.file]);

  // What the keys or a link picked comes into view, under its pane's header: a node when it's out of sight, a card at the top
  useLayoutEffect(() => {
    if (selNode !== undefined) {
      reveal(
        flowRef.current?.querySelector(`[data-node="${CSS.escape(selNode)}"]`),
        false
      );
    }
  }, [selNode, path]);
  useLayoutEffect(() => {
    if (chgRef.current) {
      unreveal(chgRef.current);
      chgRef.current.scrollTop = 0;
    }
  }, [scope, selNode, path, picked]);
  useLayoutEffect(() => {
    // After a check moved on, the card it marked heads the pane at once, shut, the next one under it; one the filter took away, the
    // next itself. A card picked by a press on it stays where it is
    const card = (key?: string) =>
      key === undefined
        ? undefined
        : hunkIn(chgRef.current, key)?.closest(".chg");
    // A change picked from anywhere (N, Read first, the map, the find, a link) is what the keys are on, as one pressed among the changes
    if (selChange) {
      toSide("change");
    }
    const marked = card(acted.current);
    const quiet = pressed();
    acted.current = undefined;
    if (!quiet && selChange) {
      reveal(marked ?? card(selChange), true, !!marked);
    }
  }, [selChange]);

  useLayoutEffect(() => {
    if (into.current) {
      into.current = false;
      if (headCard()) {
        return toHead();
      }
      const next =
        items.find((x) => !marks.value.has(u.change.get(x.key) ?? "")) ??
        items[0];
      if (next) {
        pickChange(next);
      }
    }
  }, [selNode, path]);

  const openDoc = (doc: string) => {
    setPicked(undefined);
    setWide(false);
    patch({ doc, node: undefined, file: undefined, hunk: undefined });
    setMobile("flow");
  };
  const pressNode = (id: string) => {
    toSide("node");
    setClosed((c) => {
      const up = ancestors(id).filter((a) => c.has(a));
      if (!up.length) {
        return c;
      }
      const n = new Set(c);
      for (const a of up) {
        n.delete(a);
      }
      return n;
    });
    setPicked(undefined);
    setWide(false);
    patch({ doc: path, node: id, file: undefined, hunk: undefined });
    setMobile("changes");
  };
  const pickChange = (it: Item) => {
    toSide("change");
    atHead.current = false;
    patch({ file: it.f.path, hunk: it.i });
  };
  const pickFile = (file: string) => {
    toSide("change");
    atHead.current = false;
    const it = changesFor("file", review, cur, undefined, file)[0];
    setPicked(file);
    setWide(false);
    patch({ node: undefined, file: it?.f.path, hunk: it?.i });
    setMobile("changes");
  };
  // The node card heading the changes, and the keys put on it: the changes' side, no change picked, the card in view
  const headCard = () =>
    chgRef.current?.querySelector<HTMLElement>(".nodecard") ?? undefined;
  const toHead = () => {
    toSide("change");
    atHead.current = true;
    patch({ file: undefined, hunk: undefined });
    requestAnimationFrame(() => reveal(headCard(), true));
  };
  // The nodes W and S walk in a flow: the ones with something to review, else every one
  const walkOf = (v: DocView) => {
    const w = v.m.order.filter((x) => u.node.has(`${v.doc.path}#${x}`));
    return w.length ? w : v.m.order;
  };
  // The next node of this flow with something left to review, else the next flow's first, as a node checked in the tree goes on
  const advanceFrom = (id: string | undefined) => {
    if (!cur) {
      return;
    }
    const left = (doc: string, ids: string[]) =>
      ids.find(
        (x) =>
          stateOf(u.node.get(`${doc}#${x}`), marks.value) === "todo" ||
          stateOf(u.node.get(`${doc}#${x}`), marks.value) === "part"
      );
    const ids = cur.m.order;
    const at = id === undefined ? -1 : ids.indexOf(id);
    const here = left(cur.doc.path, [
      ...ids.slice(at + 1),
      ...ids.slice(0, Math.max(0, at)),
    ]);
    if (here !== undefined) {
      return pressNode(here);
    }
    const i = order.indexOf(cur.doc.path);
    for (const doc of [
      ...order.slice(i + 1),
      ...order.slice(0, Math.max(0, i)),
    ]) {
      const v = views.find((x) => x.doc.path === doc);
      const next = v && left(doc, v.m.order);
      if (v && next !== undefined) {
        setPicked(undefined);
        return patch({ doc, node: next, file: undefined, hunk: undefined });
      }
    }
  };
  // A press on a check turns it; Space only marks and Ctrl and Space only unmarks (`to`), so no key unmarks by a slip. Checked in the
  // tree it goes on to the next node; on the node card, among its changes, it stays (`stay`)
  const checkNode = (id: string, to?: boolean, stay = false) => {
    if (!cur) {
      return;
    }
    const keys =
      id === rootOf(cur.m.order)
        ? u.doc.get(cur.doc.path)
        : u.node.get(`${cur.doc.path}#${id}`);
    if (!keys?.length) {
      return;
    }
    const was = stateOf(keys, marks.value);
    const on = to ?? was !== "done";
    if (on ? was === "done" : was === "todo") {
      return said(on);
    }
    check(keys, on, u, titles, "tree");
    if (on && s.advance && !stay) {
      advanceFrom(id);
    }
  };
  const checkChange = (it: Item, to?: boolean) => {
    const card = cardOf(it);
    const keys = card.flatMap((x) => u.change.get(x.key) ?? []);
    if (!keys.length) {
      return;
    }
    const on = to ?? !keys.every((k) => marks.value.has(k));
    if (
      on
        ? keys.every((k) => marks.value.has(k))
        : !keys.some((k) => marks.value.has(k))
    ) {
      return said(on);
    }
    check(keys, on, u, titles, "code", true);
    if (!on || !s.advance) {
      return;
    }
    const i = items.indexOf(card.at(-1)!);
    const next = [...items.slice(i + 1), ...items.slice(0, i)].find(
      (x) => !card.includes(x) && !marks.value.has(u.change.get(x.key) ?? "")
    );
    if (next) {
      // The card it marked stays in sight above the next, unless the next is back up the list
      if (items.indexOf(next) > i) {
        acted.current = it.key;
      }
      pickChange(next);
    } else if (scope === "node") {
      // The node's last change: you stay in it, and go on yourself
      toast(
        `Every change of this node is reviewed: ${keyName("nextNode")} goes to the next node`,
        "edge"
      );
    }
  };
  const comment = () => {
    const h =
      selItem && selItem.i >= 0 ? selItem.f.hunks[selItem.i] : undefined;
    if (lastPick.current === "change" && selItem) {
      // A card of several changes is its file, as its own note button says
      writeNote(
        cardOf(selItem).length > 1
          ? { file: selItem.f.path }
          : { file: selItem.f.path, lines: span(h) }
      );
    } else if (cur && selNode !== undefined) {
      writeNote({
        doc: cur.doc.path,
        node: cur.m.names.get(selNode) ?? selNode,
      });
    } else {
      writeNote(cur ? { doc: cur.doc.path } : undefined);
    }
  };

  // F, anywhere, adds what was picked here to the review session; the arrows scroll the side the keys are on, the tree or the
  // changes, as the line along its top says; a tree with nothing more to show leaves them the changes'
  useEffect(() => {
    here.note = comment;
    here.pane = () =>
      roomy(lastPick.current === "node" && flowRef.current) ?? chgRef.current;
    return () => void ((here.note = undefined), (here.pane = undefined));
  });
  // The card heading the changes' pane, under its held header: the change the keys start from when none is picked
  const inView = () => {
    const box = chgRef.current;
    if (!box) {
      return;
    }
    const top = Math.max(
      box.getBoundingClientRect().top,
      ...[...box.children].flatMap((c) =>
        getComputedStyle(c).position === "sticky"
          ? [c.getBoundingClientRect().bottom]
          : []
      )
    );
    const card = [...box.querySelectorAll<HTMLElement>(".chg[data-hunk]")].find(
      (c) => c.getBoundingClientRect().bottom > top + 1
    );
    return card && items.find((x) => x.key === card.dataset.hunk);
  };
  // W and S walk the list at hand, the nodes or, once in them, the changes, a card at a time; D goes into a node's changes where you
  // left them, A back out to the node in the tree, where you were; Space marks what was picked, Ctrl and Space unmarks it, Shift and
  // Space folds it; Alt and W or S changes flows, Shift and W or S opens more of the file around what you read
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || covered()) {
        return;
      }
      // Space and Enter on a control the keys focused are the control's; after a click they're the pick's
      const control = controlOf(e.target, document.documentElement);
      const k = which(e, [
        "up",
        "down",
        "out",
        "in",
        "prevFlow",
        "nextFlow",
        "split",
        "space",
        "leftPanel",
        "rightPanel",
        "treePanel",
        "close",
        "filter",
        "uncheck",
        "fold",
        "sinceWhole",
        "moreUp",
        "moreDown",
        "narrower",
        "wider",
        ...(control ? [] : (["act"] as const)),
        // Never while a field is open beside it: the review session's, the find's
        ...(control || sessionOpen.value || findOpen.value
          ? []
          : (["markNode", "unmarkNode", "nextNode", "prevNode"] as const)),
      ]);
      if (!k) {
        return;
      }
      // What a key picks comes into view, whatever a press picked before it; a press only counts twice with no key between
      quietPick = false;
      acted.current = undefined;
      const last = space.current;
      space.current = undefined;
      clearTimeout(lone.current);
      // The noise filter: its button, pressed (the legend's key is its own, ui/Legend.tsx)
      if (k === "filter") {
        e.preventDefault();
        pressKey(k, document);
        return;
      }
      const nodes = cur ? walkOf(cur) : [];
      // The change the keys are on: the one picked; else, once you pressed or scrolled among the changes, the card heading their pane
      const head =
        atHead.current &&
        lastPick.current === "change" &&
        !selItem &&
        !!headCard();
      const item = head
        ? undefined
        : (selItem ?? (lastPick.current === "change" ? inView() : undefined));
      const inChanges = lastPick.current === "change" && item;
      const treeRow = () =>
        selNode === undefined
          ? undefined
          : flowRef.current?.querySelector(
              `[data-node="${CSS.escape(selNode)}"]`
            );
      const picked = () =>
        item && hunkIn(chgRef.current, item.key)?.closest(".chg");
      if ((k === "up" || k === "down") && head) {
        // At the node's description: S on to its first change; W can't go higher, and says where to
        const first = cardsOf(items)[0]?.its[0];
        if (k === "down" && first) {
          pickChange(first);
        } else {
          flash(headCard(), "edge");
          toast(
            `This node's description: ${keyName("out")} goes back to the tree`,
            "edge"
          );
        }
      } else if ((k === "up" || k === "down") && !inChanges) {
        // From a node the walk leaves out, on from where it sits in the tree; past an end, round to the other
        const down = k === "down";
        const next =
          nodes[
            stepFrom(nodes, cur?.m.order ?? [], selNode ?? "", down) ??
              (down ? 0 : nodes.length - 1)
          ];
        if (next !== undefined) {
          pressNode(next);
        }
      } else if (k === "up" || k === "down") {
        // A card at a time, a folded one too: its changes are one stop. The list stops at its ends and says so, so the keys never
        // take you out of the node you're in; the card heading the pane, not picked yet, is picked first
        const cards = cardsOf(items).map((c) => c.its);
        const i = cards.findIndex((c) => c.includes(item!));
        const j = selItem ? stepTo(cards.length, i, k === "down") : i;
        const next = j === undefined ? undefined : cards[j]?.[0];
        if (next) {
          pickChange(next);
        } else if (k === "up" && headCard()) {
          // Above the first change, the node's description
          toHead();
        } else {
          // At an end: the card picked blinks, and it says where to go from there
          flash(picked(), "edge");
          const whose = {
            node: "This node's",
            flow: "This flow's",
            file: "This file's",
            all: "The",
            loose: "The",
          }[scope];
          toast(
            `${whose} ${k === "down" ? "last" : "first"} change${scope === "node" ? (k === "down" ? `: ${keyName("nextNode")} goes to the next node` : `: ${keyName("out")} goes back to the tree`) : ""}`,
            "edge"
          );
        }
      } else if (k === "in") {
        // Into the node's changes where you left them, else at its description above them; with no node card, at the first not yet
        // reviewed
        const back = items.find((x) => x.key === left.current.get(placeOf()));
        const next =
          inChanges || head
            ? undefined
            : (back ??
              (headCard()
                ? undefined
                : (items.find(
                    (x) => !marks.value.has(u.change.get(x.key) ?? "")
                  ) ?? items[0])));
        if (next) {
          pickChange(next);
        } else if (!(inChanges || head) && headCard()) {
          toHead();
        }
      } else if (k === "act" || k === "uncheck") {
        // What it marks comes into view first, lit when it was out of sight. With Double Space on, one Space only waits: a second
        // soon after on the same thing marks it, or unmarks it, and alone it says so
        const what = inChanges ? item.key : `${path}#${selNode ?? ""}`;
        const does =
          k === "uncheck"
            ? "unmark"
            : spaceDoes(
                s.doubleSpace,
                !e.repeat && twice(last, what, e.timeStamp)
              );
        if (inChanges && !selItem) {
          pickChange(item);
        }
        const el = inChanges ? picked() : head ? headCard() : treeRow();
        if (reveal(el, false)) {
          flash(el);
        }
        const to =
          does === "mark" ? true : does === "unmark" ? false : undefined;
        if (does === "wait") {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                "Double Space is on: Space twice marks it reviewed, or unmarks it"
              ),
            450
          );
        } else if (inChanges) {
          checkChange(item, to);
        } else if (selNode !== undefined) {
          checkNode(selNode, to);
        }
      } else if (k === "markNode" || k === "unmarkNode") {
        // Twice, the whole node, from the tree or among its changes; with none picked, the flow, or the list at hand. Once, it says so
        const on = k === "markNode";
        const what = `${k}:${path}#${selNode ?? ""}`;
        if (e.repeat || !twice(last, what, e.timeStamp)) {
          space.current = { what, at: e.timeStamp };
          lone.current = setTimeout(
            () =>
              toast(
                `${keyName(k)} twice marks the whole node ${on ? "reviewed" : "not reviewed"}`
              ),
            450
          );
        } else {
          const whole =
            selNode ??
            (scope === "flow" && cur ? rootOf(cur.m.order) : undefined);
          if (whole === undefined) {
            // As the list's All: the must-read changes left for their own check
            const keys = items.flatMap((x) => u.change.get(x.key) ?? []);
            if (keys.length) {
              check(keys, on, u, titles, "code");
            }
          } else {
            checkNode(whole, on, true);
          }
          flash(treeRow());
        }
      } else if (k === "nextNode" || k === "prevNode") {
        // The node after or before, past the flow's ends the next flow's first or the one before's last; from among the changes, into
        // its changes. At the very end, what's picked blinks
        const down = k === "nextNode";
        const j = stepFrom(nodes, cur?.m.order ?? [], selNode ?? "", down);
        into.current = !!inChanges || head;
        if (j === undefined) {
          const list = order.length ? order : rows.map((x) => x.path);
          const doc = list[list.indexOf(path ?? "") + (down ? 1 : -1)];
          const v = views.find((x) => x.doc.path === doc);
          const ns = v ? walkOf(v) : [];
          if (v && ns.length) {
            toSide("node");
            setPicked(undefined);
            setWide(false);
            patch({
              doc: v.doc.path,
              node: down ? ns[0] : ns.at(-1),
              file: undefined,
              hunk: undefined,
            });
            toast(
              `${down ? "The next flow" : "The flow before"}: ${titles.get(v.doc.path) ?? v.doc.title}`
            );
          } else {
            into.current = false;
            flash((inChanges && picked()) || treeRow(), "edge");
            toast(
              down ? "The last node of the change" : "The change's first node",
              "edge"
            );
          }
        } else {
          pressNode(nodes[j]!);
        }
      } else if (k === "fold") {
        // The card picked folds or unfolds, its mark kept, and, folded from below its top, comes back into view as a check's does;
        // a node, its branch in the tree
        const el = inChanges ? picked() : undefined;
        if (el) {
          el.querySelector<HTMLElement>(":scope > .ch")?.click();
          requestAnimationFrame(() => reveal(el, false, true));
        } else if (selNode !== undefined && !inChanges) {
          setClosed((c) => toggle(c, selNode));
        }
      } else if (k === "sinceWhole") {
        flipSince(picked());
      } else if (k === "moreUp" || k === "moreDown") {
        openMore(picked(), chgRef.current, k === "moreUp");
      } else if (k === "narrower" || k === "wider") {
        // The line between the tree and the changes, a step at a time, as a drag moves it; folded, the tree opens again
        const wider = k === "wider";
        const a = flowRef.current?.getBoundingClientRect().width ?? 0;
        const b = chgRef.current?.getBoundingClientRect().width ?? 0;
        const to = flowDrag(a + (wider ? 48 : -48), b - (wider ? 48 : -48));
        if (flowShut) {
          if (wider) {
            flipFlow();
          }
        } else if (to.fr) {
          setFlowFr(to.fr);
          kept.set("treefy:flow-w", to.fr);
        } else {
          toast(
            wider
              ? "The tree is as wide as it goes"
              : `The tree is as narrow as it goes: ${keyName("treePanel")} folds it`,
            "edge"
          );
        }
      } else if (k === "split") {
        // As the card's button: only a card with old and new lines both turns
        const parts = selItem ? cardOf(selItem).filter((x) => x.i >= 0) : [];
        const hs = parts.map((x) => x.f.hunks[x.i]!);
        if (hs.some(twoSided)) {
          const on = !parts.some((x, j) => sideOf(x.key, hs[j]!));
          sides.value = new Map([
            ...sides.value,
            ...parts.map((x) => [x.key, on] as const),
          ]);
        }
      } else if (k === "space") {
        flip("space");
        toast(
          hidden.value.includes("space")
            ? "Whitespace-only changes hidden"
            : "Whitespace changes shown"
        );
      } else if (k === "prevFlow" || k === "nextFlow") {
        const list = order.length ? order : rows.map((x) => x.path);
        const i = list.indexOf(path ?? "");
        const next =
          list[
            i === -1
              ? 0
              : (i + (k === "nextFlow" ? 1 : list.length - 1)) % list.length
          ];
        if (next) {
          openDoc(next);
        }
      } else if (k === "leftPanel") {
        flipRoot();
      } else if (k === "rightPanel") {
        setShowFiles(!showFiles);
      } else if (k === "treePanel") {
        flipFlow();
      } else if (k === "out" && selNode !== undefined) {
        // Back to the tree, on the node you're on: the change you were at is where D goes back in; from its description, D lands there
        if (head) {
          left.current.delete(placeOf());
          toSide("node");
        } else if (inChanges && selChange) {
          left.current.set(placeOf(), selChange);
          toSide("node");
          patch({ file: undefined, hunk: undefined });
        }
        reveal(treeRow(), false);
      } else if (
        k === "close" &&
        (inChanges || head) &&
        selNode !== undefined
      ) {
        // Esc out of the changes, back to the node they're under
        toSide("node");
        patch({ file: undefined, hunk: undefined });
      } else {
        // Out of the flow's changes, or Esc at a node: back to the whole flow
        toSide("node");
        setPicked(undefined);
        setWide(false);
        patch({ node: undefined, file: undefined, hunk: undefined });
      }
      e.preventDefault();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });

  // A double click on the line puts the panes back as a review first opens them
  const reset = () => {
    kept.set("treefy:flow-w", "auto");
    kept.set("treefy:flow-shut", false);
    setFlowFr("auto");
    setFlowShut(false);
    panes.current?.style.removeProperty("--flow");
    panes.current?.classList.remove("noflow", "manual");
  };
  // A drag moves the panels' CSS width alone, so nothing renders again until it ends
  const drag = (e: PointerEvent) => {
    const el = panes.current;
    const flow = flowRef.current;
    if (!el || !flow) {
      return;
    }
    const left = flow.getBoundingClientRect().left;
    const right =
      chgRef.current?.getBoundingClientRect().right ??
      el.getBoundingClientRect().right;
    // From auto, the drag starts at the width the tree has now
    const before =
      flowFr === "auto"
        ? flow.getBoundingClientRect().width /
          Math.max(1, chgRef.current?.getBoundingClientRect().width ?? 1)
        : flowFr;
    let fr: FlowWidth = flowFr;
    // Folded or not as the drag goes: past the snap, the tree takes its strip while the button is held, and back out undoes it
    let fold = flowShut;
    let eased: ReturnType<typeof setTimeout> | undefined;
    const snap = (on: boolean) => {
      fold = on;
      // The tree eases to its strip and back; a plain move of the line doesn't
      el.classList.add("snapmove");
      clearTimeout(eased);
      eased = setTimeout(() => el.classList.remove("snapmove"), 400);
      el.classList.toggle("snapping", on);
      if (!on) {
        el.classList.remove("noflow");
      }
    };
    resizeDrag(e, {
      reset,
      move: (mv) => {
        const to = flowDrag(mv.clientX - left, right - mv.clientX);
        if (to.fold && !fold) {
          snap(true);
        } else if (to.fr) {
          if (fold) {
            snap(false);
          }
          el.classList.add("manual");
          el.style.setProperty("--flow", `${(fr = to.fr)}fr`);
        }
      },
      end: () => {
        el.classList.remove("snapping");
        kept.set("treefy:flow-shut", fold);
        setFlowShut(fold);
        if (fold) {
          // It opens again as wide as it was before the drag
          el.classList.toggle("manual", flowFr !== "auto");
          el.style.setProperty("--flow", `${before}fr`);
          el.classList.add("noflow");
        } else {
          setFlowFr(fr);
          kept.set("treefy:flow-w", fr);
        }
      },
    });
  };
  const flipRoot = () => setShowRoot(!showRoot);

  return (
    <div class="panesbox">
      <div class="mbar">
        <Seg
          value={mobile}
          onChange={setMobile}
          options={[
            { value: "root", label: "Root tree" },
            { value: "flow", label: "Flow" },
            { value: "changes", label: "Changes" },
          ]}
        />
      </div>
      <div
        ref={panes}
        class={`panes4 ${showRoot ? "" : "noroot"} ${showFiles ? "withfiles" : ""} ${flowShut ? "noflow" : ""} ${flowFr === "auto" ? "" : "manual"}`}
        style={flowFr === "auto" ? undefined : { "--flow": `${flowFr}fr` }}
        data-mobile={mobile}
        data-keys={lastPick.current}
      >
        <aside class="pane rootpane" aria-label="The root tree">
          <RootPane
            rows={rows}
            review={review}
            u={u}
            sub={sub}
            titles={titles}
            path={path}
            onOpen={openDoc}
          />
        </aside>
        <section class="pane flowpane" ref={flowRef} aria-label="The flow">
          <div class="phead">
            <button
              type="button"
              class="iconbtn ptoggle"
              onClick={flipRoot}
              aria-pressed={showRoot}
              aria-label="The root tree's panel"
              {...tip(
                showRoot
                  ? "The root tree's panel is on: hide it"
                  : "Show the root tree's panel: every flow",
                "leftPanel"
              )}
            >
              <PanelLeft />
            </button>
            <div class="pt">
              <div class="t">{titles.get(path ?? "") ?? path ?? "No flow"}</div>
              <div class="p">
                {path === LOOSE
                  ? "code changes no tree doc names"
                  : `${cur?.doc.path ?? ""}${cur?.doc.from ? ` (from ${cur.doc.from})` : ""}`}
              </div>
            </div>
            <div class="r">
              <DetailsToggle />
              {cur && (
                <DocState
                  v={cur}
                  u={u}
                  titles={titles}
                  inReview={views.includes(cur)}
                />
              )}
              {cur && (
                <button
                  type="button"
                  class="btn small ghost"
                  onClick={() => go({ view: "docs", doc: cur.doc.path })}
                  title="Read the whole doc"
                >
                  <External size={14} />
                </button>
              )}
            </div>
          </div>
          {/* Drawn only while the tree is folded, or snapping to it as its edge is dragged (the stylesheet) */}
          <button
            type="button"
            class="flowopen"
            onClick={flipFlow}
            aria-label="Show the flow's tree"
            {...tip("Show the flow's tree", "treePanel")}
          >
            <ChevronsRight size={16} />
          </button>
          {path === LOOSE ? (
            <div class="loosehelp">
              <p>
                No node in any tree doc names this code, by symbol or by path.
                Each change here wants a node that explains it, or an answer in{" "}
                <button
                  type="button"
                  class="linkish"
                  onClick={() => patch({ mode: "flags" })}
                >
                  Flags
                </button>
                .
              </p>
              {explainAsk(review) && <ExplainAsk review={review} />}
            </div>
          ) : cur ? (
            <>
              {cur.docFlags.map((f) => (
                <div class="callout" key={f.text}>
                  <span class="ic">
                    <FlagIcon size={15} />
                  </span>
                  <span>
                    <b>{KINDS[f.kind].title}.</b> {flagWords(f)}
                  </span>
                </div>
              ))}
              <FlowPane
                v={cur}
                u={u}
                sel={selNode}
                linked={linked}
                closed={closed}
                setClosed={setClosed}
                onPress={pressNode}
                onCheck={checkNode}
                onOpenDoc={openDoc}
              />
            </>
          ) : (
            <Empty icon={<Book />} title="No flow explains this change">
              The code changed, but no tree doc names it. The flags say what a
              reviewer should ask about.
            </Empty>
          )}
        </section>
        <div
          class="splitter"
          onPointerDown={drag}
          title="Drag to resize; a double click puts it back"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the panels"
        />
        <section
          class="pane chgpane"
          ref={chgRef}
          aria-label="The changes"
          // Pressed or scrolled, the changes are where you are: W and S walk them, never the nodes
          onPointerDown={() => void toSide("change")}
          onWheel={() => void (toSide("change"), (atHead.current = false))}
        >
          <ChangesPane
            review={review}
            views={views}
            cur={cur}
            u={u}
            scope={scope}
            items={items}
            noise={{
              counts: tally(
                listed.map((it) => [
                  it.f,
                  m.has(u.change.get(it.key) ?? ""),
                  it.i,
                ]),
                gen
              ),
              off: listed.length - items.length,
            }}
            node={selNode}
            file={picked ?? r.file}
            sel={selChange}
            wide={wide}
            titles={titles}
            onWide={(w) => (setWide(w), w && setPicked(undefined))}
            onBack={() => (
              setPicked(undefined),
              patch({ file: undefined, hunk: undefined })
            )}
            onPick={pickChange}
            onCheck={checkChange}
            onCheckNode={(id) => checkNode(id, undefined, true)}
            onPickNode={() => {
              toHead();
              patch({ file: undefined, hunk: undefined });
            }}
            onNode={(doc, id) =>
              doc === path
                ? pressNode(id)
                : (setPicked(undefined), patch({ doc, node: id }))
            }
            showFiles={showFiles}
            onFiles={() => setShowFiles(!showFiles)}
          />
        </section>
        {showFiles && (
          <aside class="pane filespane" aria-label="Changed files">
            <FilesPane
              review={review}
              u={u}
              gen={gen}
              current={picked ?? r.file}
              onPick={pickFile}
              onClose={() => setShowFiles(false)}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

/** A doc's own progress, with a check that marks all of it. */
function DocState({
  v,
  u,
  titles,
  inReview,
}: {
  v: DocView;
  u: Units;
  titles: ReadonlyMap<string, string>;
  inReview: boolean;
}) {
  const keys = u.doc.get(v.doc.path) ?? [];
  const st = stateOf(keys, marks.value);
  if (!inReview) {
    return <Badge>not in this change</Badge>;
  }
  return (
    <>
      <Badge
        tone={
          v.doc.status === "added"
            ? "green"
            : v.doc.status === "deleted"
              ? "red"
              : v.doc.status === "unchanged"
                ? "blue"
                : "amber"
        }
        title={
          v.doc.status === "unchanged"
            ? "Its text is the same; its nodes explain changed code"
            : undefined
        }
      >
        {v.doc.status === "unchanged" ? "explains" : v.doc.status}
      </Badge>
      {st && (
        <span class="docstate">
          <span class="num">
            {count(keys, marks.value)}/{keys.length}
          </span>
          <CheckButton
            state={st}
            share={shareOf(keys, marks.value)}
            label="this whole flow"
            onClick={() => check(keys, st !== "done", u, titles, "tree")}
          />
        </span>
      )}
    </>
  );
}

/** The root tree: every tree doc, the ones the change touches lit, each one's review state, all of it under it included. */
function RootPane({
  rows,
  review,
  u,
  sub,
  titles,
  path,
  onOpen,
}: {
  rows: OutlineRow[];
  review: Review;
  u: Units;
  sub: Map<string, string[]>;
  titles: ReadonlyMap<string, string>;
  path?: string;
  onOpen: (path: string) => void;
}) {
  const p = project.value!;
  const m = marks.value;
  const changed = useMemo(
    () =>
      new Set(
        review.docs.filter((d) => d.status !== "unchanged").map((d) => d.path)
      ),
    [review]
  );
  const explains = useMemo(
    () =>
      new Set(
        review.docs.filter((d) => d.status === "unchanged").map((d) => d.path)
      ),
    [review]
  );
  const lit = useMemo(
    () =>
      leads(
        new Map(
          p.catalog.flows.map((f) => [f.path, f.attach.map((a) => a.doc)])
        ),
        new Set([...changed, ...explains])
      ),
    [p, changed, explains]
  );
  const loose = stateOf(u.loose, m);
  return (
    <div class="rtree">
      <div class="psec">
        Root tree <span class="n">{rows.length}</span>
      </div>
      <Outline
        rows={rows}
        current={path}
        onOpen={onOpen}
        kind={(row) =>
          changed.has(row.path)
            ? "chg"
            : explains.has(row.path)
              ? "code"
              : lit.has(row.path)
                ? "lit"
                : ""
        }
        done={(row) => stateOf(sub.get(row.path) ?? [], m) === "done"}
        side={(row) => {
          const keys = sub.get(row.path) ?? [];
          const st = stateOf(keys, m);
          return (
            <>
              {keys.length > 0 && st !== "done" && (
                <span class="rn num">
                  {count(keys, m)}/{keys.length}
                </span>
              )}
              {st && (
                <CheckButton
                  size={16}
                  state={st}
                  share={shareOf(keys, m)}
                  label={`everything in ${row.title}`}
                  onClick={() => check(keys, st !== "done", u, titles, "tree")}
                />
              )}
            </>
          );
        }}
      />
      {u.loose.length > 0 && (
        <div class="ftree modern dense" style={{ marginTop: "12px" }}>
          <div
            class={`grp one press loosedoc ${path === LOOSE ? "sel" : ""} ${loose === "done" ? "done" : ""}`}
            style={{ "--d": 0 }}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(LOOSE)}
            onKeyDown={(e) => enterOpens(e, () => onOpen(LOOSE))}
          >
            <div class="gl">
              <span class="gt">Code no node explains</span>
              <span class="gside">
                {loose !== "done" && (
                  <span class="rn num">
                    {count(u.loose, m)}/{u.loose.length}
                  </span>
                )}
                {loose && (
                  <CheckButton
                    size={16}
                    state={loose}
                    share={shareOf(u.loose, m)}
                    label="the code no node explains"
                    onClick={() =>
                      check(u.loose, loose !== "done", u, titles, "code")
                    }
                  />
                )}
              </span>
            </div>
            <span class="guides">
              <span
                class={`tm ${loose === "done" ? "done" : "warn"}`}
                style={{ "--k": 0 }}
              >
                {loose === "done" && <Check size={9} />}
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** The flow: the doc's tree as blocks, each node's review state, its chips, and what opens under it. */
function FlowPane({
  v,
  u,
  sel,
  linked,
  closed,
  setClosed,
  onPress,
  onCheck,
  onOpenDoc,
}: {
  v: DocView;
  u: Units;
  sel?: string;
  linked: ReadonlySet<string>;
  closed: ReadonlySet<string>;
  setClosed: (f: (c: ReadonlySet<string>) => ReadonlySet<string>) => void;
  onPress: (id: string) => void;
  onCheck: (id: string) => void;
  onOpenDoc: (doc: string) => void;
}) {
  const p = project.value!;
  const m = marks.value;
  const open = notes.value;
  const changed = useMemo(() => new Set(v.changed), [v]);
  const codes = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const l of v.links) {
      out.set(l.node, (out.get(l.node) ?? new Set()).add(hk(l.file, l.hunk)));
    }
    return out;
  }, [v]);
  const pre = prereviews.value.get(active.value ?? "");
  const root = rootOf(v.m.order);
  const decor = (id: string): Decor => {
    const sec = v.sections.get(id);
    const keys = u.node.get(`${v.doc.path}#${id}`);
    // The root stands for its whole flow: its check is the flow's
    const mine = id === root ? u.doc.get(v.doc.path) : keys;
    return {
      // Must read: shown where it starts, and on each node under it with something to review
      must:
        v.must.has(id) &&
        (!!keys || !v.must.has(id.split(".").slice(0, -1).join("."))),
      calls: nodeCalls(pre, v.doc.path, v.m.names.get(id) ?? id),
      state: stateOf(mine, m),
      share: shareOf(mine, m),
      changed: changed.has(id),
      section: sec && { changed: !!sec.change },
      flags: v.flags.get(id)?.length,
      codes: codes.get(id)?.size,
      notes: notesOn(open, { doc: v.doc.path, node: v.m.names.get(id) ?? id })
        .length,
      hidden: closed.has(id)
        ? v.m.order.filter((x) => x.startsWith(`${id}.`)).length
        : 0,
    };
  };
  return (
    <>
      <FlowTree
        tree={v.m.tree}
        doc={v.doc.path}
        closed={closed}
        sel={sel}
        linked={linked}
        decor={decor}
        onPress={onPress}
        onFold={(id) => setClosed((c) => toggle(c, id))}
        onCheck={onCheck}
        onComment={(id) =>
          writeNote({ doc: v.doc.path, node: v.m.names.get(id) ?? id })
        }
        onRef={(pl) =>
          go({
            view: "files",
            file: pl.path,
            line: pl.line,
            symbol: pl.symbol,
            entry: route.value.entry,
            side: "head",
          })
        }
        onWiki={(l) => {
          const to = resolveDoc(p.catalog, l.doc);
          if (to) {
            onOpenDoc(to);
          } else {
            toast(`No tree doc named ${l.doc}`);
          }
        }}
      />
      {v.loose.length > 0 && (
        <div style={{ padding: "0 16px 20px" }}>
          {v.loose.map((s) => (
            <Section
              key={s.heading}
              heading={s.heading || "(under the tree)"}
              lines={s.lines}
              change={s.change}
            />
          ))}
        </div>
      )}
    </>
  );
}

/** A node's flags, each once: the notes that head its section, in the section's frame. Its agent's calls are its mark's (CallPop). */
function nodeNotes(v: DocView, id: string) {
  const flags = new Map(
    (v.flags.get(id) ?? []).map((f) => [flagWords(f, v.m.names), f] as const)
  );
  if (!flags.size) {
    return null;
  }
  return (
    <div class="nnotes">
      {[...flags].map(([words, f]) => (
        <div
          class="flagline"
          key={words}
          data-at={JSON.stringify({
            doc: v.doc.path,
            node: v.m.names.get(id) ?? id,
            quote: `${KINDS[f.kind].title}: ${words}`,
          })}
        >
          <FlagIcon size={14} />
          <span>
            <b>{KINDS[f.kind].title}:</b> {words}
          </span>
        </div>
      ))}
    </div>
  );
}

function Section({
  heading,
  lines,
  change,
  onClose,
}: {
  heading: string;
  lines: string[];
  change?: string;
  onClose?: () => void;
}) {
  // A section added whole reads better as text; a changed or removed one as its diff
  const [as, setAs] = useState<"diff" | "read">(
    change === "~" || change === "-" ? "diff" : "read"
  );
  const after = lines
    .filter((l) => l[0] !== "-")
    .map((l) => l.slice(1))
    .join("\n");
  return (
    <div class="section" onClick={(e) => e.stopPropagation()}>
      <div class="sh">
        <span>§ {heading}</span>
        {change && (
          <Badge
            tone={change === "+" ? "green" : change === "-" ? "red" : "amber"}
          >
            {change === "+" ? "added" : change === "-" ? "removed" : "changed"}
          </Badge>
        )}
        <Seg
          value={as}
          onChange={setAs}
          options={[
            { value: "read", label: "Read" },
            { value: "diff", label: "Diff" },
          ]}
        />
        {onClose && (
          <button
            type="button"
            class="iconbtn"
            style={{ width: "24px", height: "24px" }}
            onClick={onClose}
            aria-label="Close the section"
          >
            <X size={14} />
          </button>
        )}
      </div>
      <div class="sb">
        {as === "read" ? (
          <div
            class="prose"
            style={{ marginTop: 0, fontSize: "var(--text-base)" }}
            dangerouslySetInnerHTML={{ __html: md(after) }}
          />
        ) : (
          <pre class="sd">
            {lines.map((l, i) => (
              <span
                key={i}
                class={`l ${l[0] === "+" ? "add" : l[0] === "-" ? "del" : ""}`}
              >
                {l.slice(1) || " "}
              </span>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}

/** The changes for what is picked: a node's, a flow's, a file's, the loose ones, or all; each with its check. */
function ChangesPane({
  review,
  views,
  cur,
  u,
  scope,
  items,
  node,
  file,
  sel,
  wide,
  titles,
  onWide,
  onBack,
  onPick,
  onCheck,
  onCheckNode,
  onPickNode,
  onNode,
  showFiles,
  onFiles,
  noise,
}: {
  review: Review;
  views: DocView[];
  cur?: DocView;
  u: Units;
  scope: Scope;
  items: Item[];
  /** The noise in the list before the filter, by kind, and how many changes it hides. */
  noise: { counts: Record<Noise, number>; off: number };
  node?: string;
  file?: string;
  sel?: string;
  wide: boolean;
  titles: ReadonlyMap<string, string>;
  onWide: (w: boolean) => void;
  onBack: () => void;
  onPick: (it: Item) => void;
  onCheck: (it: Item) => void;
  /** A node's own check, as its tree row has it; the root's, its flow's. */
  onCheckNode: (id: string) => void;
  onPickNode: () => void;
  onNode: (doc: string, id: string) => void;
  showFiles: boolean;
  onFiles: () => void;
}) {
  const m = marks.value;
  const keys = items.flatMap((x) => u.change.get(x.key) ?? []);
  // Files, as the header counts them: the changes listed here, by file, a file done once each of them is
  const byFile = filesOf(
    items.map((x) => ({ path: x.f.path, mark: u.change.get(x.key) }))
  );
  const done = filesDone(byFile, m);
  const label =
    node === undefined ? undefined : short(cur?.m.names.get(node) ?? node);
  const root = cur && node !== undefined && node === rootOf(cur.m.order);
  // The node card always holds the node's own check, as its tree row does: the root's is its flow's
  const own =
    cur && node !== undefined
      ? root
        ? u.doc.get(cur.doc.path)
        : u.node.get(`${cur.doc.path}#${node}`)
      : undefined;
  const under =
    cur && node !== undefined && !root && !items.length
      ? new Set(
          cur.links
            .filter((l) => l.node.startsWith(`${node}.`))
            .map((l) => hk(l.file, l.hunk))
        ).size
      : 0;
  const title =
    scope === "node"
      ? label
      : scope === "flow"
        ? (cur?.doc.title ?? "This flow")
        : scope === "file"
          ? file
          : scope === "loose"
            ? "Code no node explains"
            : "All changes";
  const names = useMemo(
    () => new Map(views.map((v) => [v.doc.path, v.m.names])),
    [views]
  );
  const st = stateOf(keys, m);
  return (
    <>
      <div class="phead">
        <div class="pt">
          <div class="t" title={title}>
            {scope === "file" ? <span class="mono">{title}</span> : title}
          </div>
          <div class="p">
            {scope === "node"
              ? root
                ? "everything its flow explains, in its order"
                : "what this node explains"
              : scope === "flow"
                ? "everything this flow explains, in its order"
                : scope === "file"
                  ? "every change in this file"
                  : scope === "loose"
                    ? "changes no tree doc names"
                    : u.must.size
                      ? "every change, must-read first, then by file"
                      : "every change, by file"}
            {items.length > 0 &&
              ` · ${done}/${plural(byFile.size, "file")} reviewed`}
          </div>
        </div>
        <div class="r">
          {scope === "file" && !wide && (
            <button
              type="button"
              class="btn small ghost"
              onClick={onBack}
              {...tip("Back to what the flow picked", "close")}
            >
              Back
            </button>
          )}
          {scope !== "loose" && (
            <Seg
              value={wide ? "all" : "sel"}
              onChange={(v) => onWide(v === "all")}
              options={[
                { value: "sel", label: "Picked" },
                { value: "all", label: "All" },
              ]}
            />
          )}
          {st && st !== "done" && items.length > 1 && (
            <button
              type="button"
              class="btn small ghost"
              {...tip(
                "Mark every change listed here reviewed; a must-read one only by its own check"
              )}
              onClick={() => check(keys, true, u, titles, "code")}
            >
              <Check size={13} /> All
            </button>
          )}
          <NoiseMenu counts={noise.counts} off={noise.off} what="changes" />
          <button
            type="button"
            class="iconbtn ptoggle"
            onClick={onFiles}
            aria-pressed={showFiles}
            aria-label="The changed files' panel"
            {...tip(
              showFiles
                ? "The changed files' panel is on: hide it"
                : "Show the changed files' panel",
              "rightPanel"
            )}
          >
            <PanelRight />
          </button>
        </div>
      </div>
      {scope === "node" && cur && node !== undefined && (
        <NodeCard
          v={cur}
          id={node}
          has={items.length > 0}
          sel={sel === undefined}
          onPick={onPickNode}
          check={
            own?.length
              ? {
                  state: stateOf(own, m)!,
                  share: shareOf(own, m),
                  onCheck: () => onCheckNode(node),
                }
              : undefined
          }
        />
      )}
      {under > 0 && (
        <div class="ncunder faint">
          {own?.length
            ? "No code of its own: its check marks its own lines. "
            : "No code of its own. "}
          The nodes under it explain {plural(under, "change")}, and{" "}
          <Keys k="down" /> walks them.
        </div>
      )}
      {items.length ? (
        <div class="chglist">
          {cardsOf(items).map(({ its, lead }) => (
            <ChangeCard
              key={its[0]!.key}
              its={its}
              review={review}
              u={u}
              names={names}
              titles={titles}
              cur={cur}
              sel={its.some((x) => x.key === sel)}
              lead={lead}
              skip={
                scope === "node" && cur && node !== undefined
                  ? {
                      doc: cur.doc.path,
                      node: names.get(cur.doc.path)?.get(node) ?? node,
                    }
                  : undefined
              }
              here={
                scope === "node" && cur && node !== undefined
                  ? { doc: cur.doc.path, id: node }
                  : undefined
              }
              onPick={() => onPick(its.find((x) => x.key === sel) ?? its[0]!)}
              onCheck={() => onCheck(its[0]!)}
              onNode={onNode}
            />
          ))}
        </div>
      ) : noise.off ? (
        <Empty
          icon={<Check size={20} />}
          title={`${plural(noise.off, "change")} hidden`}
        >
          The filter hides everything listed here.{" "}
          <button
            type="button"
            class="linkish"
            onClick={() => (hidden.value = [])}
          >
            Show everything
          </button>
        </Empty>
      ) : scope === "node" ? null : (
        <Empty
          icon={<FileIcon />}
          title={
            review.files.length ? "No code changes here" : "No code changed"
          }
        >
          {scope === "flow" && cur
            ? cur.changed.length
              ? "This flow changed in its doc only. Pick a node to read its section."
              : "No node of this flow explains a change. Pick a node to see the code it names."
            : review.files.length
              ? "Nothing to list for this pick."
              : "This change only touches tree docs."}
        </Empty>
      )}
    </>
  );
}

/**
 * The node picked, as one card: where it sits, what its line and notes say, your agent's calls behind their mark and the node's own
 * check at its right (the root's its flow's), then its flags, its section, and the code it names when no change backs it; each part
 * ruled off from the next.
 */
export function NodeCard({
  v,
  id,
  has,
  bare,
  check: mine,
  sel,
  onPick,
}: {
  v: DocView;
  id: string;
  has: boolean;
  bare?: boolean;
  /** What the keys act on: no change of it is picked. */
  sel?: boolean;
  /** A press on it picks it, so Space marks the node. */
  onPick?: () => void;
  /** Its own check: its code's changes, else its own lines; the root's, its flow's. None in the Wizard, whose step has its own. */
  check?: { state: State; share: number; onCheck: () => void };
}) {
  const n = v.m.byId.get(id);
  const s = v.sections.get(id);
  const flags = v.flags.get(id) ?? [];
  const calls = nodeCalls(
    prereviews.value.get(active.value ?? ""),
    v.doc.path,
    v.m.names.get(id) ?? id
  );
  const notes = nodeNotes(v, id);
  const crumbs = ancestors(id).map((a) => v.m.names.get(a) ?? a);
  const named = useMemo(() => {
    const seen = new Map<
      string,
      { path: string; line?: number; symbol?: string }
    >();
    for (const pl of n ? places(n) : []) {
      seen.set(`${pl.path}#${pl.symbol ?? pl.line ?? ""}`, pl);
    }
    return [...seen.values()];
  }, [n]);
  if (!n) {
    return null;
  }
  const empty = !has && !named.length && !s && !flags.length && !calls.length;
  return (
    <div
      class={`nodecard ${sel ? "sel" : ""}`}
      data-at={JSON.stringify({
        doc: v.doc.path,
        node: v.m.names.get(id) ?? id,
      })}
      onClick={(e) =>
        !(e.target as Element).closest("button, a, input") &&
        getSelection()?.isCollapsed !== false &&
        onPick?.()
      }
    >
      {(!bare || mine) && (
        <div class="nch">
          {!bare && crumbs.length > 0 && (
            <div class="crumbs">{crumbs.join(" › ")} ›</div>
          )}
          <div class="ncrow">
            {!bare && (
              <div class="nt">
                {/* Its leader dots, padded in the doc to line up with its siblings', read as the tree's rows read them: a dot */}
                <Spans
                  spans={n.spans.map((x) =>
                    x.kind === "leader" ? { ...x, text: " · " } : x
                  )}
                />
              </div>
            )}
            {mine && (
              <span class="ncside">
                {calls.length > 0 && <CallPop calls={calls} />}
                <CheckButton
                  state={mine.state}
                  share={mine.share}
                  onClick={mine.onCheck}
                  label={
                    id === rootOf(v.m.order) ? "the whole flow" : "this node"
                  }
                />
              </span>
            )}
          </div>
          {!bare && n.notes.length > 0 && (
            <div class="nn">
              {n.notes.map((x, i) => (
                <div
                  key={i}
                  class={x.diff === "+" ? "add" : x.diff === "-" ? "del" : ""}
                >
                  <Spans spans={x.spans} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {notes}
      {s && (
        <Section
          key={`${v.doc.path}#${id}`}
          heading={s.heading}
          lines={s.lines}
          change={s.change}
        />
      )}
      {!has && named.length > 0 && (
        <div class="named">
          <div class="nh">
            The code it names
            {v.doc.status === "unchanged" && !v.links.length
              ? ""
              : ", unchanged here"}
          </div>
          {named.map((pl) => (
            <NamedCode
              key={`${pl.path}#${pl.symbol ?? pl.line ?? ""}`}
              place={pl}
            />
          ))}
        </div>
      )}
      {!bare && empty && (
        <div class="ncnone faint">
          This node names no code and has no section.
        </div>
      )}
    </div>
  );
}

const texts = new Map<string, Promise<string | undefined>>();
/** A file as the change leaves it, else as the working tree holds it; read once. */
function readHead(path: string) {
  const entry = route.value.entry ?? "";
  const key = `${name.value}|${entry}|${path}`;
  let t = texts.get(key);
  if (!t) {
    t = (
      entry
        ? src.value.file(name.value, path, { entry, side: "head" })
        : Promise.resolve(undefined)
    )
      .then((x) => x ?? src.value.file(name.value, path))
      .catch(() => undefined)
      // One not there is asked again, as a repo it's in gets linked
      .then((x) => (x === undefined && texts.delete(key), x));
    texts.set(key, t);
  }
  return t;
}

/** The lines a code reference names: its symbol's, a few around its line, or the file's start. */
export function NamedCode({
  place,
}: {
  place: { path: string; line?: number; symbol?: string };
}) {
  const [text, setText] = useState<string | undefined | null>(null);
  useEffect(() => {
    let live = true;
    setText(null);
    void readHead(place.path).then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [place.path, linked.value]);
  const lines = text?.split("\n") ?? [];
  const range =
    text == null
      ? undefined
      : place.symbol
        ? symbolLines(text, place.symbol)
        : place.line
          ? [
              Math.max(1, place.line - 3),
              Math.min(lines.length, place.line + 14),
            ]
          : [1, Math.min(lines.length, 24)];
  const [a, b] = (range ?? [1, 0]) as [number, number];
  const cap = Math.min(b, a + 59);
  const toks = useTokens(place.path, lines.slice(a - 1, cap).join("\n"));
  return (
    <div class="chg named-code">
      <div class="ch">
        <PathIcon path={place.path} size={14} />
        <span class="fp">
          <span class="dir">{splitPath(place.path).dir}</span>
          {splitPath(place.path).name}
        </span>
        <span class="where">
          {place.symbol
            ? `#${place.symbol}`
            : place.line
              ? `line ${place.line}`
              : ""}
        </span>
        <span class="spacer" />
        <button
          type="button"
          class="iconbtn"
          style={{ width: "24px", height: "24px" }}
          title="Open the whole file"
          onClick={() =>
            go({
              view: "files",
              file: place.path,
              line: place.line,
              symbol: place.symbol,
              entry: route.value.entry,
              side: "head",
            })
          }
        >
          <External size={13} />
        </button>
      </div>
      {text === null ? (
        <div
          class="faint"
          style={{ padding: "8px 16px", fontSize: "var(--text-md)" }}
        >
          Reading…
        </div>
      ) : text === undefined || !range ? (
        <div
          class="faint"
          style={{ padding: "8px 16px", fontSize: "var(--text-md)" }}
        >
          {text === undefined ? (
            <NotHere path={place.path} />
          ) : (
            `No ${place.symbol} in this file.`
          )}
        </div>
      ) : (
        <div class="lines">
          {lines.slice(a - 1, cap).map((l, i) => (
            <div key={i} class="cl one">
              <span class="ln">{a + i}</span>
              <span
                class="src"
                dangerouslySetInnerHTML={{
                  __html: paint(toks[i] ?? [{ text: l }]),
                }}
              />
            </div>
          ))}
          {cap < b && <div class="more">{plural(b - cap, "more line")}</div>}
        </div>
      )}
    </div>
  );
}

/** Asks your agent, in the review session, to explain the code no node explains; the same request, still open, isn't sent twice. */
function ExplainAsk({ review }: { review: Review }) {
  const ask = explainAsk(review)!;
  const entry = route.value.entry ?? "";
  const sent = asked(notes.value, entry, ask.text);
  return (
    <button
      type="button"
      class="btn small"
      {...tip(
        sent
          ? "Asked: the note is open in the review session"
          : "A must-fix note to your agent: point a node at each file, or add one; treefy notes reads it"
      )}
      onClick={() =>
        sent
          ? (sessionOpen.value = true)
          : void askAgent(ask.text, {}, ask.kind).then(
              () => toast("Asked your agent, in the review session"),
              (e: unknown) =>
                toast(
                  `The note wasn't saved: ${e instanceof Error ? e.message : String(e)}`
                )
            )
      }
    >
      {sent ? <Check size={14} /> : <Message size={14} />}{" "}
      {sent ? "Asked your agent" : "Ask your agent to explain it"}
    </button>
  );
}

/**
 * A file's changes in one card, or one change when the settings split files by their changes: its file and lines, the nodes that
 * explain them, the pre-review's calls (on lines under them), its check; folded to its header once reviewed.
 */
export function ChangeCard({
  its: group,
  review,
  u,
  names,
  titles,
  cur,
  sel,
  lead = true,
  skip,
  here,
  onPick,
  onCheck,
  onNode,
}: {
  its: Item[];
  review: Review;
  u: Units;
  names: Map<string, Map<string, string>>;
  titles: ReadonlyMap<string, string>;
  cur?: DocView;
  sel: boolean;
  /** The file's first card in its list: the calls on the whole file read on it. */
  lead?: boolean;
  /** The node shown above the card: its calls read there, not here. */
  skip?: { doc: string; node: string };
  /** The node picked beside it, by id: no link to where you already are. */
  here?: { doc: string; id: string };
  /** Picks it: the keys are on it then, in Review and in the Wizard. */
  onPick?: () => void;
  onCheck: () => void;
  onNode: (doc: string, id: string) => void;
}) {
  const its = useMemo(
    () => [...group].sort((a, b) => a.i - b.i),
    [group.map((x) => x.key).join(","), group[0]!.f]
  );
  const { f } = its[0]!;
  const parts = useMemo(
    () => its.flatMap((it) => (it.i >= 0 ? [{ it, h: f.hunks[it.i]! }] : [])),
    [its]
  );
  const hs = useMemo(() => parts.map((p) => p.h), [parts]);
  // One change: its lines, its side and its undo in the header
  const h = its.length === 1 ? hs[0] : undefined;
  const keys = its.map((x) => u.change.get(x.key) ?? "");
  const done = keys.every((k) => marks.value.has(k));
  // Read first: a must-read node explains it, the agent doubted lines of it, a pre-review called it
  const must = keys.some((k) => u.must.has(k));
  const ix = its.map((x) => x.i);
  const doubted = doubtsOf(review).filter(
    (d) => d.file === f.path && ix.includes(d.hunk)
  );
  // Each call once: the node's above on its card, the file's on its first card, one on lines under them
  const placed = placeCalls(
    codeCalls(prereviews.value.get(active.value ?? ""), f.path, hs).filter(
      (c) => !(skip && c.at.doc === skip.doc && c.at.node === skip.node)
    ),
    hs
  );
  const top = lead ? placed.top : [];
  const fold = settings.value.fold;
  const [open, setOpen] = useState(!(done && fold));
  // Reviewed, its body eases shut and opened again eases open; a long one at once: it draws only the lines in view, so it opens
  // and folds in a frame, and an ease over its whole height would only slide past them
  const big = hs.reduce((n, x) => n + x.lines.length, 0) > 300;
  const drawn = useFold(open, big ? 0 : undefined);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done && fold) {
      if (open) {
        keepBelow(card.current, big ? 0 : 350);
      }
      setOpen(false);
    }
    if (!done) {
      setOpen(true);
    }
  }, [done, fold]);
  // The nodes that explain it, once a name: a node reworded is in the diff tree twice, its old line and its new one, and the new one wins
  const removed = removedIn(review);
  const explains = useMemo(() => {
    const seen = new Map<string, Link>();
    for (const l of review.links) {
      if (l.file !== f.path || !ix.includes(l.hunk)) {
        continue;
      }
      const key = `${l.doc}#${names.get(l.doc)?.get(l.node) ?? l.node}`;
      const prev = seen.get(key);
      if (
        !prev ||
        (removed.has(`${prev.doc}#${prev.node}`) &&
          !removed.has(`${l.doc}#${l.node}`))
      ) {
        seen.set(key, l);
      }
    }
    return [...seen.values()];
  }, [review, f, ix.join(","), names]);
  const links = explains.filter(
    (l) => !(here && l.doc === here.doc && l.node === here.id)
  );
  const [add, del] = useMemo(() => {
    const all = hs.flatMap((x) => body(x.lines));
    return ["+", "-"].map((k) => all.filter((l) => l[0] === k).length);
  }, [hs]);
  const { dir, name: base } = splitPath(f.path);
  // An untracked file the review didn't read says why: over 1 MB, or past the first few hundred
  const status = f.from
    ? `renamed from ${f.from}`
    : f.unread
      ? `${f.status}, not read: ${f.unread}`
      : f.binary
        ? "binary"
        : f.status === "modified"
          ? ""
          : f.status;
  const at =
    parts.length > 1 ? { file: f.path } : { file: f.path, lines: span(h) };
  const n = notesOn(notes.value, at).length;
  // Old beside new for the whole card: any of its changes turned so, or rewritten in a wide pane
  const side = parts.some((p) => sideOf(p.it.key, p.h));
  const sides2 = parts.some((p) => twoSided(p.h));
  // Changed since you reviewed an earlier version of it: what moved since then first, the whole a press away
  const remembered = marked.value;
  const prior = useMemo(
    () => (done ? [] : hs.map((x) => priorOf(u, f.path, x.lines))),
    [done, hs, u, remembered]
  );
  // Whole at first; what moved since your review a press away (Shift and Q flips the card picked)
  const [whole, setWhole] = useState(true);
  const gaps = useGaps(f, ix);
  // The indentation every line it shows shares, its changes' and the lines opened around them, left out as the settings say
  const { dedent, tabWidth } = settings.value;
  const cut = useMemo(
    () =>
      dedent
        ? columns(
            indentOf([
              ...hs.flatMap((x) => body(x.lines).map((l) => l.slice(1))),
              ...gaps.texts,
            ]),
            tabWidth
          )
        : 0,
    [hs, gaps.texts, dedent, tabWidth]
  );
  // A call or a doubt on lines pins to them as the agent's mark in their numbers' room, which the card widens for it
  const pins = doubted.length > 0 || placed.at.some((x) => x.length > 0);
  // Each call and doubt once, its mark beside what it's about: one on lines at their numbers while they're drawn; the file's, and
  // those on lines folded away or read as what moved since your review, behind the header's mark
  const lined = (k: number) => drawn.shown && !(prior[k] && !whole);
  const headCalls = [
    ...top,
    ...placed.at.flatMap((x, k) => (lined(k) ? [] : x)),
  ];
  const headDoubts = doubted.filter(
    (d) => !lined(parts.findIndex((p) => p.it.i === d.hunk))
  );
  const agent = (headCalls.length > 0 || headDoubts.length > 0) && (
    <CallPop calls={headCalls} doubts={headDoubts} />
  );
  // Its check's zone: from the left edge to the file's icon, or at the right end past its buttons, as the settings say
  const right = settings.value.check === "right";
  const undoes =
    review.target.kind === "worktree" &&
    f.status === "modified" &&
    !f.binary &&
    !!src.value.hunk &&
    !!route.value.entry;
  const undo = (x: Hunk) =>
    undoes && <UndoHunk onUndo={() => revertHunk(route.value.entry!, f, x)} />;
  const zone = (
    <span
      class={`chz ${right ? "end" : ""}`}
      title={
        done
          ? "Your check: reviewed. Press to mark it not reviewed"
          : "Your check: mark it reviewed"
      }
      onClick={(e) => {
        e.stopPropagation();
        // A press marks it where it is, as the check does
        if (onPick && !sel) {
          quietPick = true;
        }
        onPick?.();
        onCheck();
      }}
    >
      {right && h && undo(h)}
      <CheckButton
        state={done ? "done" : "todo"}
        label={parts.length > 1 ? "this file's changes" : "this change"}
        onClick={onCheck}
      />
      {!right && h && undo(h)}
      {!right && <PathIcon path={f.path} size={14} />}
    </span>
  );
  return (
    <div
      ref={card}
      class={`chg ${done ? "done" : "todo"} ${sel ? "sel" : ""} ${open ? "open" : ""}`}
      data-hunk={its[0]!.key}
      data-at={JSON.stringify(at)}
      // A press on it, but on its header, a control, a line number or words being picked, picks it where it is: Space marks it then
      onClick={(e) => {
        const t = e.target as Element;
        if (
          onPick &&
          !sel &&
          !t.closest(".ch, button, a, input, .ln") &&
          getSelection()?.isCollapsed !== false
        ) {
          quietPick = true;
          onPick();
        }
      }}
    >
      <div
        class="ch"
        title={open ? "Fold it to this line" : "Unfold it"}
        // Two zones: its check's, at the left edge to the file's icon or at the right end, marks it; the rest folds it, as a
        // reviewed one folded shut opens to be read again, its mark kept. Its buttons keep their own press. Presses in a row pick no
        // words, as a double or triple click would
        onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
        onClick={() => {
          // A press folds it where it is: the view stays where you scrolled it
          if (onPick && !sel) {
            quietPick = true;
          }
          onPick?.();
          setOpen(!open);
        }}
      >
        {right ? (
          <PathIcon path={f.path} size={14} />
        ) : (
          <>
            {zone}
            {agent}
          </>
        )}
        <span class="fp" title={f.path}>
          <span class="dir">{dir}</span>
          {base}
        </span>
        <span class="where">
          {parts.length > 1 ? plural(parts.length, "change") : where(h, f)}
        </span>
        {status && (
          <Badge
            tone={
              f.status === "added"
                ? "green"
                : f.status === "deleted"
                  ? "red"
                  : undefined
            }
          >
            {status}
          </Badge>
        )}
        {prior.some(Boolean) && (
          <Badge
            tone="amber"
            title={`You reviewed an earlier version of it ${ago(prior.find(Boolean)!.at)}`}
          >
            changed since your review
          </Badge>
        )}
        {must && (
          <Badge
            tone="red"
            title="A must-read node explains it: read it, and check it on its own"
          >
            must read
          </Badge>
        )}
        <span class="spacer" />
        {hs.length > 0 && (
          <span class="num counts">
            <span class="plus">+{add}</span> <span class="minus">−{del}</span>
          </span>
        )}
        <button
          type="button"
          class={`cm ${n ? "has" : ""}`}
          {...tip(
            parts.length > 1
              ? "Add this file's changes to the review session"
              : "Add this change to the review session",
            "note"
          )}
          aria-label="Add it to the review session"
          onClick={(e) => (e.stopPropagation(), writeNote(at))}
        >
          <Message size={13} />
          {n ? <span>{n}</span> : null}
        </button>
        {sides2 && (
          <button
            type="button"
            class={`cm sidebtn ${side ? "on" : ""}`}
            aria-pressed={side}
            {...tip(side ? "One column" : "Old beside new", "split")}
            aria-label={
              side ? "Show it in one column" : "Show it old beside new"
            }
            onClick={(e) => {
              e.stopPropagation();
              sides.value = new Map([
                ...sides.value,
                ...parts.map((p) => [p.it.key, !side] as const),
              ]);
            }}
          >
            <Columns size={13} />
          </button>
        )}
        <button
          type="button"
          class="cm"
          title="Open the whole file in Files, at this change"
          aria-label="Open the whole file"
          onClick={(e) => (
            e.stopPropagation(),
            go({
              view: "files",
              file: f.path,
              line: hs[0]
                ? Math.max(1, f.status === "deleted" ? hs[0].old : hs[0].new)
                : undefined,
              entry: shown.value,
              side: f.status === "deleted" ? "base" : "head",
            })
          )}
        >
          <External size={13} />
        </button>
        {right && agent}
        {right && zone}
      </div>
      {drawn.shown && (
        <div class={`cbody ${big ? "big" : drawn.state}`}>
          <div
            class={`${pins ? "pins" : ""} ${cut ? "cut" : ""}`}
            style={cut ? { "--cut": String(cut) } : undefined}
          >
            {/* Since your review or the whole, floating at the card's top right under its header as you read down it */}
            {prior.some(Boolean) && (
              <div class="sincefloat">
                <span class="sincetoggle" onClick={(e) => e.stopPropagation()}>
                  <Seg
                    value={whole ? "whole" : "since"}
                    onChange={(v) => setWhole(v === "whole")}
                    options={[
                      { value: "since", label: "Since your review" },
                      { value: "whole", label: "Whole" },
                    ]}
                  />
                </span>
              </div>
            )}
            {(h?.context || links.length > 0 || !explains.length) && (
              <div class="cx">
                {h?.context && <span class="ctx mono">{h.context}</span>}
                {links.map((l) => (
                  <button
                    type="button"
                    key={`${l.doc}#${l.node}`}
                    class="chip link"
                    title={`${l.by === "symbol" ? "By symbol" : "By path"}: ${l.ref}`}
                    onClick={(e) => (
                      e.stopPropagation(),
                      onNode(l.doc, l.node)
                    )}
                  >
                    →{" "}
                    {l.doc === cur?.doc.path
                      ? ""
                      : `${short(titles.get(l.doc) ?? l.doc)} › `}
                    {short(names.get(l.doc)?.get(l.node) ?? l.node)}
                  </button>
                ))}
                {!explains.length && (
                  <span class="chip flag">
                    <Alert size={11} /> no node explains it
                  </span>
                )}
              </div>
            )}
            {parts.map(({ it, h: x }, k) => {
              const then = prior[k];
              // The lines the picked flow's node names: lit, their numbers saying which node and what it names
              const link = review.links.find(
                (l) =>
                  l.file === f.path &&
                  l.hunk === it.i &&
                  l.lines &&
                  l.doc === cur?.doc.path
              );
              const focus: Focus | undefined = link?.lines && {
                ...link.lines,
                title: `Lit: the node “${short(names.get(link.doc)?.get(link.node) ?? link.node)}” names these lines, by ${link.ref}`,
              };
              const own = doubted.filter((d) => d.hunk === it.i);
              return (
                <Fragment key={it.key}>
                  {gaps.at(
                    k,
                    side,
                    parts.length > 1 ? x.context : undefined,
                    between(ix, k).length > 0 && (
                      <LeftOut
                        f={f}
                        hs={between(ix, k).map((i) => f.hunks[i]!)}
                        side={side}
                      />
                    )
                  )}
                  {parts.length > 1 && undoes && (
                    <div class="hbar">
                      <span class="faint">{where(x, f)}</span>
                      {undo(x)}
                    </div>
                  )}
                  {/* Its lines draw only near the view: a card can hold thousands, a change list tens of thousands */}
                  <div data-hunk={it.key} class="hpart">
                    {then && !whole ? (
                      <SinceLines then={then} now={x.lines} />
                    ) : side ? (
                      <Split
                        path={f.path}
                        h={x}
                        focus={focus}
                        doubted={own}
                        calls={placed.at[k]}
                      />
                    ) : (
                      <Lines
                        path={f.path}
                        h={x}
                        focus={focus}
                        doubted={own}
                        calls={placed.at[k]}
                      />
                    )}
                  </div>
                </Fragment>
              );
            })}
            {gaps.at(parts.length, side)}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The file around a card's changes, read from its side after the change when first asked for: each gap's lines opened from its
 * edges, twenty a press, all of a short one; only for a file the change modified.
 */
function useGaps(f: FileChange, ix: readonly number[]) {
  const [asks, setAsks] = useState<Record<string, [number, number]>>({});
  // The file as read, for where the change's hunks were then: once they move (one undone here, the agent's edit), it's read again
  const now = f.hunks
    .map((h) => `${h.old},${h.oldLines},${h.new},${h.newLines}`)
    .join(" ");
  const [got, setGot] = useState<{ of: string; text: string[] | null }>();
  const text = got?.of === now ? got.text : undefined;
  const gaps = useMemo(() => gapsOf(f.hunks, ix), [f, ix.join(",")]);
  const opens =
    !f.binary &&
    (f.status === "modified" || f.status === "renamed") &&
    text !== null &&
    ix.every((i) => i >= 0);
  const read = () => {
    const entry = shown.value;
    void readFile(
      f.path,
      entry ? { entry, side: "head" } : undefined,
      true
    ).then((t) => {
      if (t === undefined) {
        toast(`${f.path} can't be read here`);
      }
      setGot({
        of: now,
        text: t === undefined ? null : t.replace(/\n$/, "").split("\n"),
      });
    });
  };
  useEffect(() => {
    if (got && got.of !== now) {
      read();
    }
  }, [now, got?.of]);
  const grow = (g: Gap, top: number, bottom: number) => {
    const k = `${g.at}:${g.from}`;
    setAsks((a) => {
      const [t, b] = a[k] ?? [0, 0];
      return { ...a, [k]: [t + top, b + bottom] };
    });
    if (!got) {
      read();
    }
  };
  const texts = useMemo(
    () =>
      opens
        ? gaps.flatMap((g) => {
            const [t, b] = asks[`${g.at}:${g.from}`] ?? [0, 0];
            const o = opened(g, text ?? undefined, t, b);
            return [...o.head, ...o.tail].map((r) => r.text);
          })
        : [],
    [opens, gaps, asks, text]
  );
  return {
    /** The text of every line opened around the card's changes. */
    texts,
    /**
     * The gaps before the card's change `k` (its count: after the last), drawn old beside new or not, the change's context named; what
     * the card leaves out between them, `skipped`, under the gap that opens down to it and over the one that opens up from it.
     */
    at: (
      k: number,
      split: boolean,
      context?: string,
      skipped?: ComponentChildren
    ) => {
      const row = (g: Gap) => (
        <GapRows
          key={`${g.at}:${g.from}`}
          path={f.path}
          g={g}
          file={text ?? undefined}
          ask={asks[`${g.at}:${g.from}`] ?? [0, 0]}
          split={split}
          context={context}
          onGrow={(t, b) => grow(g, t, b)}
        />
      );
      const here = opens ? gaps.filter((g) => g.at === k) : [];
      return [
        ...here.filter((g) => g.down).map(row),
        skipped,
        ...here.filter((g) => !g.down).map(row),
      ];
    },
  };
}

/**
 * The file's changes a card leaves out between two of its own, which another card holds: a row that names their lines, and pressed,
 * draws them there as the card draws its own, with no check of theirs, so the lines around them never read as one stretch.
 */
function LeftOut({
  f,
  hs,
  side,
}: {
  f: FileChange;
  hs: Hunk[];
  side: boolean;
}) {
  const [open, setOpen] = useState(false);
  const last = hs.at(-1)!;
  const lines =
    hs.length === 1
      ? where(last, f)
      : `Lines ${hs[0]!.new}–${last.new + Math.max(last.newLines, 1) - 1}`;
  return (
    <div class={`cleft ${open ? "open" : ""}`}>
      <button
        type="button"
        class="cmore both"
        aria-expanded={open}
        title={
          open
            ? "Hide the change another card holds"
            : "Show the change another card holds, here"
        }
        onClick={(e) => (e.stopPropagation(), setOpen(!open))}
      >
        <span class="cma">{open ? "−" : "+"}</span>
        {plural(hs.length, "change")} not in this card: {lines}
      </button>
      {open &&
        hs.map((h) =>
          side && twoSided(h) ? (
            <Split key={h.new} path={f.path} h={h} />
          ) : (
            <Lines key={h.new} path={f.path} h={h} />
          )
        )}
    </div>
  );
}

/** A gap of a card: the lines opened from its top edge, a row that opens more, the lines opened from its bottom edge. */
function GapRows({
  path,
  g,
  file,
  ask,
  split,
  context,
  onGrow,
}: {
  path: string;
  g: Gap;
  file?: readonly string[];
  ask: [number, number];
  split: boolean;
  context?: string;
  onGrow: (top: number, bottom: number) => void;
}) {
  const o = useMemo(
    () => opened(g, file, ask[0], ask[1]),
    [g, file, ask[0], ask[1]]
  );
  const pick = (e: PointerEvent) => dragLines(e, path);
  const left = o.hidden;
  const rows = (r: Ctx[]) =>
    r.length > 0 && <CtxRows path={path} rows={r} pick={pick} split={split} />;
  return (
    <div class="cgaps">
      {rows(o.head)}
      {left !== 0 &&
        (g.up && g.down ? (
          <div class="cgap">
            {left !== undefined && left <= 20 ? (
              <button
                type="button"
                class="cmore both"
                onClick={() => onGrow(left, 0)}
                title="Show the lines between these changes"
              >
                <span class="cma">↕</span>
                {plural(left, "line")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  class="cmore down"
                  onClick={() => onGrow(20, 0)}
                  title="Show the lines under the change above"
                >
                  <span class="cma">↓</span>
                </button>
                <button
                  type="button"
                  class="cmore up"
                  onClick={() => onGrow(0, 20)}
                  title="Show the lines over the change below"
                >
                  <span class="cma">↑</span>
                </button>
                <span class="faint">
                  {left === undefined ? "More lines" : plural(left, "line")}
                </span>
              </>
            )}
            {context && <span class="ctx mono">{context}</span>}
          </div>
        ) : (
          <MoreLines
            dir={g.up ? "up" : "down"}
            left={left}
            onMore={() => (g.up ? onGrow(0, 20) : onGrow(20, 0))}
          />
        ))}
      {rows(o.tail)}
    </div>
  );
}

/**
 * A hunk's lines, drawn near the view only (ui/VList.tsx): each side highlighted as one block, so a comment or string over lines
 * reads right, and changed words marked; an added or deleted file's numbered once, on its one side. The pre-review's calls and the
 * agent's doubts on its lines pin to the first of them as the agent's mark: it, or their numbers, hovered lights their block and shows
 * them, and pressed opens them (ui/AgentCall.tsx#LineCall).
 */
function Lines({
  path,
  h,
  focus,
  doubted,
  calls,
}: {
  path: string;
  h: Hunk;
  focus?: Focus;
  doubted?: readonly Doubted[];
  calls?: readonly TourStep[];
}) {
  const lines = useMemo(() => body(h.lines), [h]);
  const [oldCode, newCode] = useMemo(() => sidesOf(lines), [lines]);
  const before = useTokens(path, oldCode);
  const after = useTokens(path, newCode);
  const words = useMemo(() => wordMarks(lines), [lines]);
  const pos = useMemo(() => positions(lines, h.new), [lines]);
  const rows = useMemo(() => numbered(lines, h.old, h.new), [lines]);
  // An added file has no line before the change, a deleted one none after it: one column of numbers
  const one = h.oldLines === 0 ? "new" : h.newLines === 0 ? "old" : undefined;
  // With whitespace hidden (w), a removed line and the added one that is it but for spaces read as one unchanged line
  const ws = hidden.value.includes("space");
  const same = useMemo(
    () => (ws ? respaced(lines) : new Map<number, number>()),
    [lines, ws]
  );
  // The rows shown, each a line of the hunk's
  const shown = useMemo(() => {
    const gone = new Set(same.values());
    return lines.flatMap((_, i) => (gone.has(i) ? [] : [i]));
  }, [lines, same]);
  const pins = useMemo(
    () =>
      callPins(
        shown.map((i) => rows[i]!.new),
        calls ?? [],
        doubted
      ),
    [shown, calls, doubted]
  );
  // The rows they cover, your agent's edge down them, each naming its block, which a hover lights (ui/AgentCall.tsx#LineCall)
  const agent = useMemo(() => pinnedRows(pins), [pins]);
  const wrap = settings.value.wrap;
  // Where lines wrap, how many lines each fills before it is drawn; else the room the widest needs, so the view scrolls to its end
  const [lens, width] = useMemo(() => {
    const texts = shown.map((i) => lines[i]!.slice(1));
    const tab = settings.value.tabWidth;
    return wrap
      ? [texts.map((t) => columns(t, tab)), undefined]
      : [undefined, { "--vn": String(widest(texts)) }];
  }, [shown, wrap, settings.value.tabWidth]);
  const pick = (e: PointerEvent) => dragLines(e, path);
  // A row's sign: +, −, or none for a line left alone or only re-indented
  const markOf = (k: number) => {
    const i = shown[k];
    return i === undefined ? undefined : same.has(i) ? " " : lines[i]![0];
  };
  const row = (k: number) => {
    const i = shown[k]!;
    const l = lines[i]!;
    const r = rows[i]!;
    const mark = markOf(k)!;
    // The first and last rows of a run of changed lines, which draw its hairlines; none at the block's own top or foot, where the
    // card's edge, its header's or a bar's already is
    const run = `${mark !== " " && k > 0 && markOf(k - 1) !== mark ? "rt" : ""} ${mark !== " " && k < shown.length - 1 && markOf(k + 1) !== mark ? "rb" : ""}`;
    const oldN = same.has(i) ? rows[same.get(i)!]!.old : r.old;
    const toks = l[0] === "-" ? before[r.before!] : after[r.after!];
    const at = focus && (focus.side === "+" ? r.new : oldN);
    const hit = at !== undefined && at >= focus!.first && at <= focus!.last;
    const pin = pins.get(k);
    const num = (n?: number) => (
      <span class="ln" onPointerDown={pick} title={pickTip(hit, focus)}>
        {n}
      </span>
    );
    return (
      <div
        class={`cl ${mark === "+" ? "add" : mark === "-" ? "del" : ""} ${run} ${same.has(i) ? "wsq" : ""} ${hit ? "hl" : ""} ${agent.has(k) ? "agt" : ""}`}
        data-line={r.new}
        data-pos={pos[i]}
        data-pin={agent.get(k)}
      >
        {pin && <LineCall calls={pin.calls} doubts={pin.doubts} />}
        {one !== "new" && num(oldN)}
        {one !== "old" && num(r.new)}
        <span class="mk">{mark === " " ? "" : mark === "-" ? "−" : "+"}</span>
        <span
          class="src"
          dangerouslySetInnerHTML={{
            __html: paint(
              toks ?? [{ text: l.slice(1) }],
              same.has(i) ? undefined : words.get(i)
            ),
          }}
        />
      </div>
    );
  };
  return (
    <VList
      count={shown.length}
      row={row}
      cls={`lines ${one ? "n1" : ""}`}
      wrap={wrap}
      lens={lens}
      style={width}
    />
  );
}

/** The changed files, by folder: each one's lines, how much of it is reviewed, and whether some of it no node explains. */
function FilesPane({
  review,
  u,
  gen,
  current,
  onPick,
  onClose,
}: {
  review: Review;
  u: Units;
  gen: (path: string) => boolean;
  current?: string;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const m = marks.value;
  const loose = useMemo(
    () =>
      new Set(
        review.flags.flatMap((f) => (f.kind === "unexplained" ? [f.file] : []))
      ),
    [review]
  );
  const byPath = useMemo(
    () => new Map(review.files.map((f) => [f.path, f])),
    [review]
  );
  const stateIn = (f: FileChange) =>
    stateOf(
      (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).flatMap(
        (i) => u.change.get(hk(f.path, i)) ?? []
      ),
      m
    );
  // The filter hides files as it hides changes, all of a file reviewed for it to hide as reviewed; the file shown stays
  const all = review.files.map((f): [FileChange, boolean] => [
    f,
    stateIn(f) === "done",
  ]);
  const shown = all.filter(
    ([f, done]) => f.path === current || !hides(f, done, gen)
  );
  const paths = useMemo(
    () => shown.map(([f]) => f.path),
    [shown.map(([f]) => f.path).join("\0")]
  );
  return (
    <>
      <div class="phead">
        <div class="pt">
          <div class="t">Files</div>
          <div class="p">{plural(review.files.length, "changed file")}</div>
        </div>
        <div class="r">
          <NoiseMenu
            counts={tally(all, gen)}
            off={all.length - shown.length}
            what="files"
          />
          <button
            type="button"
            class="iconbtn"
            onClick={onClose}
            aria-label="Hide the files"
          >
            <X size={15} />
          </button>
        </div>
      </div>
      <FileTree
        paths={paths}
        current={current}
        onPick={onPick}
        rowClass={(path) =>
          stateIn(byPath.get(path)!) === "done" ? "done" : ""
        }
        side={(path) => {
          const f = byPath.get(path)!;
          const st = stateIn(f);
          const lines = f.hunks.flatMap((h) => h.lines);
          return (
            <>
              {loose.has(f.path) && (
                <span class="dot amber" title="Some of it no node explains" />
              )}
              <span class="num cnt">
                <span class="plus">
                  +{lines.filter((l) => l[0] === "+").length}
                </span>{" "}
                <span class="minus">
                  −{lines.filter((l) => l[0] === "-").length}
                </span>
              </span>
              <span
                class={`gst ${f.status}`}
                title={f.from ? `renamed from ${f.from}` : f.status}
              >
                {f.from
                  ? "R"
                  : f.status === "added"
                    ? "A"
                    : f.status === "deleted"
                      ? "D"
                      : "M"}
              </span>
              <span
                class={`fst ${st ?? ""}`}
                title={
                  st === "done"
                    ? "Reviewed"
                    : st === "part"
                      ? "Partly reviewed"
                      : "Not reviewed"
                }
              >
                {st === "done" ? <Check size={10} /> : null}
              </span>
            </>
          );
        }}
      />
    </>
  );
}

/**
 * The map: each flow drawn as its tree, only the nodes the change touches and the ones above them, against the changed files.
 * A cell counts the changes a node explains in a file; it turns green once they are reviewed.
 */
function MapView({
  review,
  views,
  u,
}: {
  review: Review;
  views: DocView[];
  u: Units;
}) {
  const p = project.value!;
  const m = marks.value;
  const rows = useMemo(() => docRows(p.catalog, review), [p, review]);
  const shown = useMemo(() => {
    const rank = new Map(rows.map((x, i) => [x.path, i]));
    return [...views]
      .sort(
        (a, b) => (rank.get(a.doc.path) ?? 1e9) - (rank.get(b.doc.path) ?? 1e9)
      )
      .filter((v) => v.changed.length || v.links.length);
  }, [views, rows]);
  const files = review.files;
  const cells = useMemo(() => {
    const out = new Map<string, { hunks: Set<number>; symbol: boolean }>();
    for (const l of review.links) {
      const k = `${l.doc}#${l.node}|${l.file}`;
      const c = out.get(k) ?? { hunks: new Set(), symbol: false };
      c.hunks.add(l.hunk);
      if (l.by === "symbol") {
        c.symbol = true;
      }
      out.set(k, c);
    }
    return out;
  }, [review]);
  const looseBy = useMemo(() => {
    const linked = new Set(review.links.map((l) => hk(l.file, l.hunk)));
    return new Map(
      files.map((f) => [
        f.path,
        (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).filter(
          (i) => !linked.has(hk(f.path, i))
        ),
      ])
    );
  }, [review, files]);
  const marked = (file: string, hunks: Iterable<number>) =>
    [...hunks].every((i) => m.has(u.change.get(hk(file, i)) ?? ""));
  if (!files.length || !shown.length) {
    return (
      <Empty icon={<Grid />} title="Nothing to map">
        The map puts each flow's nodes against the files they explain. This
        change has {files.length ? "no flow nodes" : "no code"} to map.
      </Empty>
    );
  }
  const pick = (doc: string, node?: string, file?: string, hunk?: number) =>
    patch({ mode: "split", doc, node, file, hunk });
  const allLoose = [...looseBy.values()].some((l) => l.length);
  return (
    <div class="map">
      <ViewHelp
        id="map"
        what={
          <>
            Which part of each flow explains which changed file. Rows are the
            nodes of the flows this change touches, with the nodes above them;
            columns are the changed files; a number counts the changes that node
            explains in that file.
          </>
        }
        steps={[
          <>
            Read down a file's column: the flows its changes belong to. A file
            under many nodes is doing many things.
          </>,
          <>Read along a node's row: the code that part of the flow touches.</>,
          <>
            The last row is code no node explains: each wants a node, or an
            answer in Flags.
          </>,
          <>
            Press a number to review those changes; it turns green as you check
            them.
          </>,
        ]}
      />
      <div class="map-intro">
        <span class="legend2">
          <span class="mpill symbol">2</span> by symbol{" "}
          <span class="mpill path">1</span> by path{" "}
          <span class="mpill done">1</span> reviewed{" "}
          <span class="mpill warn">1</span> no node
        </span>
      </div>
      <div class="mapwrap">
        <table class="mtable2">
          <thead>
            <tr>
              <th class="corner">
                {plural(shown.length, "flow")} · {plural(files.length, "file")}
              </th>
              {files.map((f) => {
                const { dir, name: base } = splitPath(f.path);
                return (
                  <th key={f.path} class="fcol" title={f.path}>
                    <span class="d">
                      {dir.split("/").slice(-3, -1).join("/") || " "}
                    </span>
                    <span class="n">{base}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((v) => {
              const rel = new Set(
                v.m.order.filter(
                  (id) =>
                    v.changed.includes(id) || v.links.some((l) => l.node === id)
                )
              );
              const keep = (id: string) =>
                [...rel].some((x) => x === id || x.startsWith(`${id}.`));
              const keys = u.doc.get(v.doc.path) ?? [];
              return (
                <Fragment key={v.doc.path}>
                  <tr class="mdoc">
                    <th colSpan={files.length + 1}>
                      <button type="button" onClick={() => pick(v.doc.path)}>
                        {v.doc.title}
                      </button>
                      <span class="mono faint">{v.doc.path}</span>
                      {keys.length > 0 && (
                        <span class="num faint">
                          {count(keys, m)}/{keys.length} reviewed
                        </span>
                      )}
                    </th>
                  </tr>
                  {groups(v.m.tree, new Set(), keep).map((g) => {
                    const st = stateOf(u.node.get(`${v.doc.path}#${g.id}`), m);
                    const unbacked = v.flags
                      .get(g.id)
                      ?.some((f) => f.kind === "unbacked");
                    return (
                      <tr
                        key={g.id}
                        class={`mrow2 ${rel.has(g.id) ? "" : "anc"}`}
                      >
                        <th class="ftree modern dense">
                          <TreeLine
                            g={g}
                            d={{
                              state: st === "done" ? "done" : undefined,
                              changed: v.changed.includes(g.id),
                              codes: v.links.some((l) => l.node === g.id)
                                ? 1
                                : 0,
                            }}
                            onPress={() => pick(v.doc.path, g.id)}
                          />
                          {unbacked && (
                            <span
                              class="dot amber"
                              title="Changed with no code behind it"
                            />
                          )}
                        </th>
                        {files.map((f) => {
                          const c = cells.get(
                            `${v.doc.path}#${g.id}|${f.path}`
                          );
                          return (
                            <td key={f.path}>
                              {c && (
                                <button
                                  type="button"
                                  class={`mpill ${marked(f.path, c.hunks) ? "done" : c.symbol ? "symbol" : "path"}`}
                                  title={`${v.m.names.get(g.id)} · ${f.path}`}
                                  onClick={() =>
                                    pick(
                                      v.doc.path,
                                      g.id,
                                      f.path,
                                      [...c.hunks][0]
                                    )
                                  }
                                >
                                  {c.hunks.size}
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
            {allLoose && (
              <tr class="mloose2">
                <th>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        mode: "split",
                        doc: LOOSE,
                        node: undefined,
                        file: undefined,
                        hunk: undefined,
                      })
                    }
                  >
                    <Alert size={13} /> Code no node explains
                  </button>
                </th>
                {files.map((f) => {
                  const l = looseBy.get(f.path) ?? [];
                  return (
                    <td key={f.path}>
                      {l.length > 0 && (
                        <button
                          type="button"
                          class={`mpill ${marked(f.path, l) ? "done" : "warn"}`}
                          onClick={() =>
                            patch({
                              mode: "split",
                              doc: LOOSE,
                              node: undefined,
                              file: f.path,
                              hunk: l[0],
                            })
                          }
                        >
                          {l.length}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th>Reviewed</th>
              {files.map((f) => {
                const keys = (
                  f.hunks.length ? f.hunks.map((_, i) => i) : [-1]
                ).flatMap((i) => u.change.get(hk(f.path, i)) ?? []);
                const k = count(keys, m);
                return (
                  <td
                    key={f.path}
                    class={`num ${k === keys.length ? "ok" : ""}`}
                  >
                    {k}/{keys.length}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** What a view is for and how to use it, in a block that folds away and stays folded in this browser. */
function ViewHelp({
  id,
  what,
  steps,
}: {
  id: string;
  what: ComponentChildren;
  steps: ComponentChildren[];
}) {
  const key = `treefy:help:${id}`;
  return (
    <details
      class="vhelp"
      open={kept.get(key, true)}
      onToggle={(e) =>
        kept.set(key, (e.currentTarget as HTMLDetailsElement).open)
      }
    >
      <summary>What this is, and how to use it</summary>
      <p>{what}</p>
      <ol>
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    </details>
  );
}

/** The PR body as GitHub shows it: each flow's tree as the app draws a tree's diff, its changed sections, and the flags answered. */
function PrBody({
  review,
  views,
  answers: a,
  names,
}: {
  review: Review;
  views: DocView[];
  answers: Record<string, string>;
  names: Map<string, Map<string, string>>;
}) {
  return (
    <div class="prbody">
      {review.docs.length > 0 && <h2>Flow</h2>}
      {review.docs.map((d) => {
        const v = views.find((x) => x.doc.path === d.path);
        return (
          <section key={d.path} class="prb-flow">
            <h3>
              <span class="mono">{d.path}</span>: {d.title}{" "}
              <span class="faint">
                ({d.status}
                {d.from ? ` from ${d.from}` : ""})
              </span>
            </h3>
            {v && (
              <FlowTree
                tree={v.m.tree}
                doc={d.path}
                decor={(x) => ({ changed: v.changed.includes(x) })}
                dense
              />
            )}
            {d.sections
              .filter((x) => x.change)
              .map((x) => (
                <Fragment key={x.heading}>
                  <h4>
                    {x.heading || "(under the tree)"}{" "}
                    <span class="faint">({WORD[x.change!]})</span>
                  </h4>
                  <pre class="prb-diff">
                    {x.lines.map((l, i) => (
                      <span
                        key={i}
                        class={l[0] === "+" ? "add" : l[0] === "-" ? "del" : ""}
                      >
                        {l}
                        {"\n"}
                      </span>
                    ))}
                  </pre>
                </Fragment>
              ))}
          </section>
        );
      })}
      <h2>Flags</h2>
      {review.flags.length ? (
        <ul class="prb-flags">
          {review.flags.map((f) => {
            const said = a[f.text]?.trim();
            return (
              <li key={f.text}>
                {flagWords(f, "doc" in f ? names.get(f.doc) : undefined)}
                {said ? (
                  <>
                    {" "}
                    → <b>{said}</b>
                  </>
                ) : (
                  <>
                    {" "}
                    <Badge tone="amber">unanswered</Badge>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>None.</p>
      )}
      <h2>Changed files</h2>
      <p class="faint">
        <span class="mono">treefy files</span> fills it in once the PR is open:
        the files as a tree, each linked to its hunk.
      </p>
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

/** Each flag with a place to answer it, and the PR body that carries the answers. */
function FlagsView({ review, views }: { review: Review; views: DocView[] }) {
  const a = answers.value;
  const names = new Map(views.map((v) => [v.doc.path, v.m.names]));
  const text = useMemo(() => {
    const lines = prBody(review).split("\n");
    const by = new Map(
      review.flags.map((f) => [`- ${quiet(f.text)}`, a[f.text]?.trim()])
    );
    return lines.map((l) => (by.get(l) ? `${l} → ${by.get(l)}` : l)).join("\n");
  }, [review, a]);
  const open = unanswered(review, text);
  const jump = (f: Flag) =>
    "node" in f
      ? patch({
          mode: "split",
          doc: f.doc,
          node: f.node,
          file: undefined,
          hunk: undefined,
        })
      : "file" in f
        ? patch({
            mode: "split",
            doc: LOOSE,
            file: f.file,
            hunk: f.hunks[0] ?? -1,
            node: undefined,
          })
        : patch({
            mode: "split",
            doc: f.doc,
            node: undefined,
            file: undefined,
            hunk: undefined,
          });
  return (
    <div class="flags">
      <ViewHelp
        id="flags"
        what={
          <>
            Flags are the questions treefy asks so nothing in a change slips
            past its flows: code no node explains, a node changed with nothing
            behind it, a reference to code that is gone, a doc the root tree
            can't reach, another worktree on the same doc.
          </>
        }
        steps={[
          <>Read each flag; Show takes you to it in Flows.</>,
          <>
            Fix it, in the tree doc or the code (your agent can), or answer it
            in a line: why it's fine, or what will fix it.
          </>,
          <>
            Add the PR body to the review session: your agent answers what's
            still open, keeping your answers, and opens or updates the PR with
            it. <span class="mono">treefy check</span> passes it once every flag
            is answered.
          </>,
        ]}
      />
      <div class="flags-in">
        <div>
          {review.flags.length === 0 && (
            <Empty icon={<Check size={20} />} title="No flags">
              Every code change has a node that explains it, and every changed
              node has code behind it.
            </Empty>
          )}
          {KIND_ORDER.filter((k) => review.flags.some((f) => f.kind === k)).map(
            (k) => (
              <div class="fgroup" key={k}>
                <div class="gh">
                  <h3>{k}</h3>
                  <Badge tone={KINDS[k].tone}>
                    {review.flags.filter((f) => f.kind === k).length}
                  </Badge>
                  <p>{KINDS[k].about}</p>
                </div>
                <div class="card">
                  {review.flags
                    .filter((f) => f.kind === k)
                    .map((f) => (
                      <div class="fitem" key={f.text} data-flag={f.text}>
                        <div class="ft">
                          <span
                            style={{
                              color: `var(--${KINDS[k].tone === "blue" ? "accent" : KINDS[k].tone})`,
                              marginTop: "2px",
                            }}
                          >
                            <FlagIcon size={14} />
                          </span>
                          <span class="tx">
                            {"doc" in f && (
                              <span
                                class="mono faint"
                                style={{ fontSize: "var(--text-sm)" }}
                              >
                                {f.doc} ›{" "}
                              </span>
                            )}
                            {flagWords(
                              f,
                              "doc" in f ? names.get(f.doc) : undefined
                            )}
                          </span>
                          <button
                            type="button"
                            class="btn small ghost"
                            onClick={() => jump(f)}
                            {...tip("Show where it is", "showFlag")}
                          >
                            Show
                          </button>
                          <button
                            type="button"
                            class="iconbtn sm"
                            title="Add it to the review session"
                            aria-label="Add the flag to the review session"
                            onClick={() =>
                              writeNote(
                                "node" in f
                                  ? {
                                      doc: f.doc,
                                      node:
                                        names.get(f.doc)?.get(f.node) ?? f.node,
                                    }
                                  : "file" in f
                                    ? { file: f.file }
                                    : { doc: f.doc }
                              )
                            }
                          >
                            <Message size={14} />
                          </button>
                        </div>
                        <div class="ans">
                          <span class="arrow">→</span>
                          <input
                            class="input"
                            placeholder="Your answer: why it's fine, or what will fix it; Enter goes to the next one"
                            value={a[f.text] ?? ""}
                            onInput={(e) =>
                              setAnswer(f.text, e.currentTarget.value)
                            }
                            onKeyDown={(e) => {
                              if (e.isComposing) {
                                return;
                              }
                              // Shift and Enter shows where it is; Enter goes on to the next
                              if (hit(e, "showFlag")) {
                                e.preventDefault();
                                jump(f);
                              } else if (e.key === "Enter" && !e.shiftKey) {
                                e.currentTarget.blur();
                                nextFlag(review, false, f.text);
                              }
                            }}
                            aria-label={`Answer to: ${f.text}`}
                          />
                          {a[f.text]?.trim() && (
                            <span style={{ color: "var(--green)" }}>
                              <Check size={14} />
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )
          )}
        </div>
        <div class="card pr">
          <div class="ph">
            <h3>PR body</h3>
            {open.length ? (
              <Badge tone="amber">
                {plural(open.length, "flag")} unanswered
              </Badge>
            ) : (
              <Badge tone="green">
                <Check size={11} /> passes treefy check
              </Badge>
            )}
            <button
              type="button"
              class="btn small"
              style={{ marginLeft: "auto" }}
              {...tip(
                "A note to your agent: answer the open flags, keeping yours, and open or update the PR with this body"
              )}
              onClick={() =>
                void askAgent(prAsk(review, a)).then(
                  () =>
                    toast(
                      "Added to the review session: your agent reads it with treefy notes"
                    ),
                  (e: unknown) =>
                    toast(
                      `The note wasn't saved: ${e instanceof Error ? e.message : String(e)}`
                    )
                )
              }
            >
              <Message size={14} /> Add to the review session
            </button>
          </div>
          <div
            class="muted"
            style={{ padding: "0 16px 12px", fontSize: "var(--text-md)" }}
          >
            As GitHub shows it: the flows with their changes marked, their
            changed sections, and the flags with your answers, as{" "}
            <span class="mono">treefy review --body</span> writes them.
          </div>
          <PrBody review={review} views={views} answers={a} names={names} />
        </div>
      </div>
    </div>
  );
}

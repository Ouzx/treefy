import { computed, signal } from "@preact/signals";
import { heldAt, repoIn, revOf } from "@treefy/core";
import type { Review, Seen, Verdict } from "@treefy/core";
import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { docView } from "../../shared/derive";
import { Check, External, Message } from "../../shared/icons";
import { units } from "../../shared/marks";
import { Modal } from "../../shared/Modal";
import { graph, graphs, inside, prsHere, repoName } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { used } from "../../shared/used";
import { clock, plural, store as kept } from "../../shared/util";
import {
  askedOn,
  changeReview,
  marks,
  marksFrom,
  here,
  name,
  nextKind,
  notes,
  notesFrom,
  notesKnown,
  noting,
  project,
  reviewed,
  reviews,
  settings,
  src,
  stale,
  toast,
  writeNote,
} from "../../store";
import { MAYBE, VIEWED_AT_ONCE } from "../../types";
import type { Pr } from "../../types";
import { readPrs } from "../prs/Prs";
import { onGitHub, viewedTurns, wordsOf } from "./github";
import { goneFrom, goneSaid, known } from "./gone";
import { tooNew } from "./news";

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** How an action on GitHub that failed is led in: as not done, unless gh never answered and it may be. */
const undone = (done: string, e: unknown) =>
  said(e).includes(MAYBE) ? `Perhaps ${done}` : `Not ${done}`;

/** A PR a verdict goes to: its repo by its path in the workspace, "" its own, with its folder's name when the change is in several; the head you reviewed, and the commit it was compared with; and what Request changes says there. */
interface GhPr {
  repo: string;
  name?: string;
  number: number;
  title: string;
  sha: string;
  base: string;
  words: string;
}
/** A verdict for GitHub: the project it was given in, its change and PRs, and which it is. */
interface GhVerdict {
  at: string;
  entry: string;
  prs: GhPr[];
  kind: Verdict["kind"];
}
/** Whether a PR takes a verdict: one still open, a draft too. */
const takes = (state?: Pr["state"]) => state === "open" || state === "draft";
const prWord = (p: GhPr) => `${p.name ? `${p.name} ` : ""}#${p.number}`;

/** A verdict waiting for your yes before it goes to GitHub, with what will be posted. */
export const askingVerdict = signal<GhVerdict | undefined>(undefined);

/** The changes whose verdict went to GitHub, each with its project, as two may have a branch of one name: taking one back here says GitHub keeps it. */
const SENT = "treefy:sent-verdicts";
const sentAs = (at: string, entry: string) => `${at} ${entry}`;

/** The verdicts on their way to GitHub: the same one given again meanwhile, taken back in between, is that one. */
const going = new Map<string, Promise<unknown>>();

/**
 * Sends a verdict to GitHub as your review, in the project it was given in, on the commit you reviewed: Approve, or Request changes
 * with each PR's own words, and none to a PR with no words, as GitHub needs them (ADR-113). A PR whose head on GitHub moved, or that
 * shows more there than you reviewed, is refused, and why is said, as gh's refusal is; the verdict stays here either way. One taken back while it was on its way is there all the same, and is said so.
 */
export async function sendVerdict({ at, entry, prs, kind }: GhVerdict) {
  const sent: string[] = [];
  const goes = (p: GhPr) => kind === "approved" || !!p.words.trim();
  for (const p of prs.filter(goes)) {
    const { number, sha, base, repo, words } = p;
    try {
      const what = JSON.stringify([at, repo, number, sha, base, kind, words]);
      const post =
        going.get(what) ??
        src.value!.act!(
          at,
          "review",
          kind === "approved"
            ? { number, verdict: "approve", sha, base }
            : { number, verdict: "changes", body: words, sha, base },
          repo
        ).finally(() => going.delete(what));
      going.set(what, post);
      await post;
      sent.push(prWord(p));
    } catch (e) {
      toast(
        `${undone("sent to GitHub", e)}: ${p.name ? `${p.name}: ` : ""}${said(e)}. Your verdict is kept here`
      );
    }
  }
  if (sent.length) {
    kept.set(SENT, [
      ...new Set([...kept.get<string[]>(SENT, []), sentAs(at, entry)]),
    ]);
    const not = prs.filter((p) => !goes(p)).map(prWord);
    const back = name.value === at && verdicts.value[entry]?.kind !== kind;
    toast(
      `Sent to GitHub as your review: ${sent.join(", ")} ${kind === "approved" ? "approved" : "changes requested"}${not.length ? `; not ${not.join(", ")}, as no note is on it` : ""}${back ? "; taken back here since: dismiss it there" : ""}`
    );
  }
}

/**
 * A verdict given or taken back on a PR's change, at the head reviewed, as the setting says: asked first (the default), sent at once,
 * or kept here alone; the PRs read first when nothing has read them yet, and nothing done if another project opened meanwhile, or
 * another verdict was given or this one taken back. A worktree's or a commit's change has none.
 */
async function onPr(
  entry: string,
  kind: Verdict["kind"] | undefined,
  r: Pick<Review, "repos">
) {
  const at = name.value;
  const given = verdicts.value[entry]?.at;
  // A workspace's own may be read before those of the repos in it
  const read = graph.value?.at === at && inside.value?.at === at;
  const its = () => (prsHere().get(entry) ?? []).filter((p) => p.number);
  // With none for a branch in the list here, it may be older than its PR: GitHub is asked again
  const sends =
    !!src.value?.act &&
    entry.startsWith("branch:") &&
    settings.value.ghVerdict !== "never";
  if (src.value?.act && (!read || (sends && !its().length))) {
    await readPrs(read).catch(() => {});
  }
  if (name.value !== at || verdicts.value[entry]?.at !== given) {
    return;
  }
  // Each repo's still open, at the head this review read there
  const all = prsHere().get(entry) ?? [];
  const repos = [
    ...new Set([
      "",
      ...r.repos.map((x) => x.path),
      ...graphs.value.map((g) => g.repo ?? ""),
      ...Object.keys(project.value?.inner ?? {}),
    ]),
  ];
  const prs = all.flatMap(({ repo = "", number, title, state }): GhPr[] => {
    const { head: sha, base } = r.repos.find((x) => x.path === repo) ?? {};
    return number && sha && base && takes(state)
      ? [
          {
            repo,
            ...((repo || all.length > 1) && { name: repoName(repo) }),
            number,
            title,
            sha,
            base,
            words:
              kind === "changes"
                ? wordsOf(notes.value, entry, repo, repos)
                : "",
          },
        ]
      : [];
  });
  if (!prs.length || !src.value?.act) {
    // Not known is never none
    if (
      kind &&
      sends &&
      !its().length &&
      graphs.value.some(
        (g) =>
          g.source === "local" &&
          r.repos.some((x) => x.path === (g.repo ?? "")) &&
          (g.repo ? project.value?.inner?.[g.repo] : project.value?.github)
      )
    ) {
      toast(
        "Kept here, and not sent to GitHub: its PRs couldn't be read, so whether this has one isn't known"
      );
    }
    return;
  }
  if (!kind) {
    // By its name alone, as treefy 0.44 and before kept it
    if (
      kept
        .get<string[]>(SENT, [])
        .some((x) => x === sentAs(at, entry) || x === entry)
    ) {
      toast(
        "Taken back here; the review you sent stays on GitHub: dismiss it there"
      );
    }
    return;
  }
  const words = prs.map((p) => p.words).join("");
  const what = onGitHub(settings.value.ghVerdict, kind, words);
  const v = { at, entry, prs, kind };
  if (what === "send") {
    void sendVerdict(v);
  } else if (what === "ask") {
    askingVerdict.value = v;
  }
}

/** Asks before a verdict goes to GitHub: what will be posted, as you; Request changes' words to write or edit, each PR's its own. Esc posts nothing. */
export function GitHubVerdict() {
  const a = askingVerdict.value!;
  const [words, setWords] = useState(() => a.prs.map((p) => p.words));
  const close = () => (askingVerdict.value = undefined);
  const changes = a.kind === "changes";
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => field.current?.focus(), []);
  return (
    <Modal
      cls="pask"
      icon={<External />}
      title="Send your verdict to GitHub?"
      alert
      onClose={close}
    >
      <div class="ghv">
        <p>
          <b>{changes ? "Request changes" : "Approve"}</b> on{" "}
          {a.prs.map((p, i) => (
            <Fragment key={i}>
              {i > 0 && ", "}
              {prWord(p)} {p.title}
            </Fragment>
          ))}
          , posted as your review under your own name on GitHub.
        </p>
        {changes &&
          a.prs.map((p, i) => (
            <label key={i}>
              {a.prs.length > 1 && <b>{prWord(p)}</b>}
              <textarea
                ref={i ? undefined : field}
                class="input"
                rows={6}
                value={words[i]}
                placeholder={
                  a.prs.length > 1
                    ? "What to change: with no words, this one gets no review"
                    : "What to change: GitHub needs words for Request changes"
                }
                aria-label={`What to change${a.prs.length > 1 ? ` in ${prWord(p)}` : ""}`}
                onInput={(e) => setWords(words.with(i, e.currentTarget.value))}
              />
            </label>
          ))}
        <p class="faint">
          Esc posts nothing. Your verdict stays here either way; a review posted
          can't be taken back on GitHub, only dismissed there.
        </p>
      </div>
      <div class="pask-foot">
        <button type="button" class="btn small ghost" onClick={close}>
          Not on GitHub
        </button>
        <button
          type="button"
          class="btn small primary"
          disabled={changes && !words.some((w) => w.trim())}
          onClick={() => {
            close();
            void sendVerdict({
              ...a,
              prs: a.prs.map((p, i) => ({ ...p, words: words[i]! })),
            });
          }}
        >
          Post to GitHub
        </button>
      </div>
    </Modal>
  );
}

/** A change's files checked whole, as GitHub was told them last and as they are now, and the heads they were checked at. */
interface Told {
  sent: Set<string>;
  now: ReadonlySet<string>;
  repos: Review["repos"];
}
/**
 * Where each change's files stand, by entry, for the project open: a view opened on the change goes on from there, so an undo taken in
 * another view unmarks too. Another project drops it, as its marks are read anew.
 */
const told = new Map<string, Told>();
let toldIn = "";
/** Viewed's posts, one at a time, so a verdict sent meanwhile waits behind one, not all; and whether the last one failed. */
let viewing = Promise.resolve();
let failing = false;

/**
 * Tells GitHub the files of a change's PRs, each in its own repo, checked whole (`done`) since it was last told, as Viewed, and those unchecked since as
 * not, at the head reviewed, as the setting says; the PRs read first when nothing read them yet. Only how each stands as its turn
 * comes is sent, so one checked and unchecked meanwhile sends nothing. A failure is said once, and what it held and the rest wait for
 * the next check, which tells them with its own: a file marked twice is marked once, so one gh never answered may go again. None is told
 * for no change, a worktree's or a commit's, nor before your marks are read, or all of them would look checked just now.
 */
export function tellViewed(entry: string | undefined, done: readonly string[]) {
  const at = name.value;
  if (toldIn !== at) {
    told.clear();
    toldIn = at;
  }
  if (!entry || marksFrom.value !== at) {
    return;
  }
  const now = new Set(done);
  const repos = reviews.value.get(entry)?.repos ?? [];
  const t = told.get(entry) ?? { now, repos, sent: new Set(now) };
  told.set(entry, Object.assign(t, { now, repos }));
  const act = src.value?.act;
  if (!settings.value.ghViewed || !act) {
    t.sent = new Set(now);
  }
  if (!viewedTurns(t.sent, now).length || !act) {
    return;
  }
  viewing = viewing.then(async () => {
    if (graph.value?.at !== at || inside.value?.at !== at) {
      await readPrs().catch(() => {});
    }
    const prs = name.value === at ? (prsHere().get(entry) ?? []) : [];
    const repoOf = (path: string) =>
      repoIn(
        t.repos.map((x) => x.path),
        path
      );
    // Those of a repo with no PR known are told with the first check made once it has one
    const waits: (() => void)[] = [];
    for (;;) {
      const turns = viewedTurns(t.sent, t.now);
      const [first] = turns;
      if (!first) {
        for (const back of waits) {
          back();
        }
        return;
      }
      // Those of one repo and one way in one ask, as a step checked whole is dozens
      const { viewed } = first;
      const repo = repoOf(first.path);
      const paths = turns
        .filter((x) => x.viewed === viewed && repoOf(x.path) === repo)
        .slice(0, VIEWED_AT_ONCE)
        .map((x) => x.path);
      for (const path of paths) {
        t.sent[viewed ? "add" : "delete"](path);
      }
      const pr = prs.find((p) => (p.repo ?? "") === repo);
      const read = t.repos.find((x) => x.path === repo);
      if (!pr?.number || !read) {
        waits.push(() => {
          for (const path of paths) {
            t.sent[viewed ? "delete" : "add"](path);
          }
        });
        continue;
      }
      try {
        await act(
          at,
          "viewed",
          {
            number: pr.number,
            sha: read.head,
            base: read.base,
            paths: repo ? paths.map((x) => x.slice(repo.length + 1)) : paths,
            viewed,
          },
          pr.repo
        );
        failing = false;
      } catch (e) {
        if (!failing) {
          toast(`${undone("marked Viewed on GitHub", e)}: ${said(e)}`);
        }
        failing = true;
        for (const path of paths) {
          t.sent[viewed ? "delete" : "add"](path);
        }
        for (const back of waits) {
          back();
        }
        return;
      }
    }
  });
}

/**
 * A PR's files marked Viewed on GitHub as you check them whole here, and unmarked as one is unchecked (the setting, on by default):
 * told as the files checked whole change (tellViewed). Viewed is your own, so nobody is told.
 */
export function useViewed(
  entry: string | undefined,
  files: ReadonlyMap<string, readonly string[]>
) {
  const m = marks.value;
  const from = marksFrom.value;
  const done = [...files]
    .filter(([p, ks]) => p && ks.length > 0 && ks.every((k) => m.has(k)))
    .map(([p]) => p)
    .sort();
  useEffect(() => tellViewed(entry, done), [entry, from, done.join("\n")]);
}

/** What you said of each change, and when you last looked at it, by entry: a part of your review of each (`reviewed`). */
export const verdicts = computed<Readonly<Record<string, Verdict>>>(() =>
  Object.fromEntries(
    Object.entries(reviewed.value).flatMap(([e, r]) =>
      r.verdict ? [[e, r.verdict]] : []
    )
  )
);
export const seen = computed<Readonly<Record<string, Seen>>>(() =>
  Object.fromEntries(
    Object.entries(reviewed.value).flatMap(([e, r]) =>
      r.seen ? [[e, r.seen]] : []
    )
  )
);

/** Lets go of a verdict that waits for its must-fix to be written before its PR hears of it. */
let forget = () => {};

/** Says a change is approved at its revision, or takes it back; or asks for changes, a must-fix to write there on what's picked. */
export function judge(
  entry: string,
  r: Review,
  kind: Verdict["kind"] | undefined
) {
  changeReview(
    {
      verdict: kind
        ? { kind, rev: revOf(r), at: new Date().toISOString() }
        : null,
    },
    entry
  );
  used({ t: "verdict", change: entry, to: kind ?? "none" });
  forget();
  if (kind === "changes") {
    // What to change is written right there, on what's picked; in the session's window while that's open
    (here.note ?? writeNote)();
    nextKind.value = noting.value ? nextKind.value : "must-fix";
  }
  const box = kind === "changes" ? noting.value : undefined;
  // In whichever session it's written, as a new one leaves it open
  const held = (n: { entry?: string; kind?: string; resolved?: string }) =>
    n.entry === entry && n.kind === "must-fix" && !n.resolved;
  const must = askedOn(entry).filter(held).length;
  const away = !notes.value.some(held);
  // Approved over what you said must change first: kept here, never told to its PR as if nothing were open
  const waiting = kind === "approved" && must > 0;
  if (box) {
    noting.value = { ...box, must: true };
    const at = name.value;
    // Its PR hears of it once the box is gone, with the words written in it; not one gone as another project opened
    forget = noting.subscribe((n) => {
      if (n?.id !== box.id) {
        forget();
        if (name.value === at) {
          void onPr(entry, kind, r);
        }
      }
    });
  } else if (!waiting) {
    void onPr(entry, kind, r);
  }
  const told =
    settings.value.ghVerdict !== "never" &&
    prsHere()
      .get(entry)
      ?.some((p) => p.number && takes(p.state));
  toast(
    kind === "approved"
      ? waiting
        ? `Approved here, but ${plural(must, "must-fix is", "must-fixes are")} still open${away ? " in another session" : ""}${told ? ": nothing sent to GitHub" : ""}`
        : "Approved: nothing waits on the agent; [[approve]] takes it back"
      : kind === "changes"
        ? "Changes requested: write each must-fix where it is"
        : "Verdict taken back"
  );
}

const counted = new WeakMap<Review, ReadonlyMap<string, readonly string[]>>();
/** The files of a change that aren't read, and how many it has: the whole change's, whatever commits of it are on the page. */
function unread(r: Review) {
  let files = counted.get(r);
  if (!files) {
    ({ files } = units(
      r,
      r.docs.map((d) => docView(r, d))
    ));
    counted.set(r, files);
  }
  const m = marks.value;
  return {
    left: [...files]
      .filter(([, ks]) => !ks.every((k) => m.has(k)))
      .map(([f]) => f),
    total: files.size,
  };
}

/** An approval asked for with files not read, which waits for its second press: its project and change, at its revision, the files it's of, and when. */
const sure = signal<
  | {
      of: string;
      entry: string;
      rev: string;
      left: readonly string[];
      at: number;
      says: string;
    }
  | undefined
>(undefined);
/** How long it waits, and how soon a press is the first one's slip, in milliseconds. */
const WAITS = 6000;
const SLIP = 250;

/** Whether an approval may go: with files not read, or something you checked gone unseen, it says how many and takes a second press. */
function isSure(entry: string, r: Review) {
  const { left, total } = unread(r);
  const gone = goneFrom(entry, r);
  if (!left.length && !gone.length) {
    return true;
  }
  const rev = revOf(r);
  const was = sure.value;
  if (
    was?.entry === entry &&
    was.of === name.value &&
    was.rev === rev &&
    left.every((f) => was.left.includes(f))
  ) {
    if (performance.now() - was.at < SLIP) {
      return false;
    }
    sure.value = undefined;
    known(entry, gone);
    return true;
  }
  const says = [
    left.length && `${left.length} of ${total} files not read`,
    gone.length && goneSaid(gone.length),
  ]
    .filter(Boolean)
    .join(", ");
  const now = {
    of: name.value,
    entry,
    rev,
    left,
    at: performance.now(),
    says,
  };
  sure.value = now;
  setTimeout(() => sure.value === now && (sure.value = undefined), WAITS);
  toast(`${says}: [[approve]] again approves it all the same`, "sure");
  return false;
}

/** A verdict that waits for your notes: given once they're read, else said why not, the next press asking for them again. */
let waits = false;
async function afterNotes(k: "approve" | "changes", entry: string, r: Review) {
  if (waits) {
    return;
  }
  waits = true;
  const at = name.value;
  const known = await notesKnown();
  waits = false;
  if (known) {
    judgeKey(k, entry, r);
  } else if (name.value === at) {
    toast(
      `Your notes couldn't be read: no verdict till they are. [[${k}]] tries again`
    );
  }
}

/**
 * R or Shift and R on a change, its bar's buttons too, in Review and in Diff: approved at its revision, or taken back when it is at
 * this one; changes requested, or taken back. Kept by the change's entry, so a verdict given in either tab is the other's.
 */
export function judgeKey(k: "approve" | "changes", entry: string, r: Review) {
  const v = verdicts.value[entry];
  const back =
    k === "approve"
      ? v?.kind === "approved" && heldAt(v.rev, revOf(r))
      : v?.kind === "changes";
  // Nor any verdict on a change that may be another by now
  const old = back ? undefined : stale.value.get(entry);
  if (old) {
    toast(
      `It couldn't be read again, and may have changed since ${clock(old.since)}: no verdict till it is`
    );
    return;
  }
  // Nor before your notes are read: a must-fix among them holds it. Read as the project opens, so it hardly ever waits
  if (!back && notesFrom.value !== name.value) {
    void afterNotes(k, entry, r);
    return;
  }
  // Never an approval of what came as it was pressed, nor of what you didn't read, but by a second press
  if (k === "approve" && !back && (tooNew() || !isSure(entry, r))) {
    return;
  }
  judge(entry, r, back ? undefined : k === "approve" ? "approved" : k);
}

/** Remembers that you looked at a change now, at its revision: what changes after this is new to you. Done as you leave it. */
export function useLooked(entry: string, r: Review | undefined) {
  useEffect(() => {
    if (!r) {
      return;
    }
    // Left as another project opens: that one has no say in this entry
    const of = name.value;
    const look = () =>
      name.value === of &&
      changeReview(
        { seen: { rev: revOf(r), at: new Date().toISOString() } },
        entry
      );
    const hide = () => document.visibilityState === "hidden" && look();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      look();
    };
  }, [entry, r]);
}

/**
 * The review's verdict: Approve and Request changes, each with its key, each pressed again to take it back. Icons alone beside other
 * controls; in words where they're what's next, as at the Wizard's end.
 */
export function VerdictBar({
  entry,
  r,
  words = false,
  of,
}: {
  entry: string;
  r: Review;
  words?: boolean;
  /** The branch it approves, named where the page shows only some of its commits. */
  of?: string;
}) {
  const v = verdicts.value[entry];
  const approved = v?.kind === "approved" && heldAt(v.rev, revOf(r));
  const asks =
    sure.value?.entry === entry && sure.value.of === name.value
      ? sure.value.says
      : undefined;
  return (
    // A key held down on either is one press, as R's is: the ask it opened, sent, gives the keys back to it
    <span class="verdict" onKeyDown={(e) => e.repeat && e.preventDefault()}>
      <button
        type="button"
        class={`btn ${words ? (v ? "" : "primary") : "small square"} vbtn ok ${approved ? "on" : ""} ${asks ? "sure" : ""}`}
        aria-label={of ? `Approve ${of}` : "Approve"}
        aria-pressed={approved}
        {...tip(
          asks
            ? `${asks}: press again to approve it all the same`
            : approved
              ? "Approved: press to take it back"
              : of
                ? `Approve all of ${of}, not these commits alone`
                : "Approve this change",
          "approve"
        )}
        onClick={() => judgeKey("approve", entry, r)}
      >
        <Check size={14} />
        {words &&
          (asks
            ? ` ${asks}: approve anyway?`
            : ` ${approved ? "Approved" : "Approve"}${of ? ` ${of}` : ""}`)}
      </button>
      <button
        type="button"
        class={`btn ${words ? "" : "small square"} vbtn ask ${v?.kind === "changes" ? "on" : ""}`}
        aria-label="Request changes"
        aria-pressed={v?.kind === "changes"}
        {...tip(
          v?.kind === "changes"
            ? "Changes requested: press to take it back"
            : "Request changes: write each must-fix where it is",
          "changes"
        )}
        onClick={() => judgeKey("changes", entry, r)}
      >
        <Message size={14} />
        {words && " Request changes"}
      </button>
    </span>
  );
}

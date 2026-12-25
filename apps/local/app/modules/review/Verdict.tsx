import { computed, signal } from "@preact/signals";
import { heldAt, revOf } from "@treefy/core";
import type { Review, Seen, Verdict } from "@treefy/core";
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { Check, External, Message } from "../../shared/icons";
import { benched, rowsOf, turnFor } from "../../shared/inbox";
import { Modal } from "../../shared/Modal";
import {
  allPrs,
  graph,
  headsOf,
  inside,
  prsHere,
  remotes,
  repoName,
} from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { used } from "../../shared/used";
import { store as kept } from "../../shared/util";
import {
  changeReview,
  marks,
  go,
  here,
  loadReview,
  name,
  nextKind,
  notes,
  noting,
  project,
  reviewed,
  reviews,
  route,
  settings,
  src,
  toast,
  writeNote,
} from "../../store";
import { MAYBE } from "../../types";
import type { Pr } from "../../types";
import { readPrs } from "../prs/Prs";
import { onGitHub, viewedTurns, wordsOf } from "./github";

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** How an action on GitHub that failed is led in: as not done, unless gh never answered and it may be. */
const undone = (done: string, e: unknown) =>
  said(e).includes(MAYBE) ? `Perhaps ${done}` : `Not ${done}`;

/** A PR a verdict goes to: its repo by its path in the workspace, "" its own, with its folder's name when the change is in several; and the head you reviewed. */
interface GhPr {
  repo: string;
  name?: string;
  number: number;
  title: string;
  sha: string;
}
/** A verdict for GitHub: the project it was given in, its change and PRs, and what will be posted. */
interface GhVerdict {
  at: string;
  entry: string;
  prs: GhPr[];
  kind: Verdict["kind"];
  words: string;
}
/** Whether a PR takes a verdict: one still open, a draft too. */
const takes = (state?: Pr["state"]) => state === "open" || state === "draft";
const prWord = (p: GhPr) => `${p.name ? `${p.name} ` : ""}#${p.number}`;

/** A verdict waiting for your yes before it goes to GitHub, with what will be posted. */
export const askingVerdict = signal<GhVerdict | undefined>(undefined);

/** The changes whose verdict went to GitHub: taking one back here says GitHub keeps it. */
const SENT = "treefy:sent-verdicts";

/**
 * Sends a verdict to GitHub as your review, in the project it was given in, for the head you reviewed: gh pr review, Approve, or
 * Request changes with its words (ADR-113). A PR whose head on GitHub moved is refused, and why is said, as gh's refusal is; the
 * verdict stays here either way.
 */
export async function sendVerdict({ at, entry, prs, kind, words }: GhVerdict) {
  const sent: string[] = [];
  for (const p of prs) {
    const { number, sha, repo } = p;
    try {
      await src.value!.act!(
        at,
        "review",
        kind === "approved"
          ? { number, verdict: "approve", sha }
          : { number, verdict: "changes", body: words, sha },
        repo
      );
      sent.push(prWord(p));
    } catch (e) {
      toast(
        `${undone("sent to GitHub", e)}: ${p.name ? `${p.name}: ` : ""}${said(e)}. Your verdict is kept here`
      );
    }
  }
  if (sent.length) {
    kept.set(SENT, [...new Set([...kept.get<string[]>(SENT, []), entry])]);
    toast(
      `Sent to GitHub as your review: ${sent.join(", ")} ${kind === "approved" ? "approved" : "changes requested"}`
    );
  }
}

/**
 * A verdict given or taken back on a PR's change, at the head reviewed, as the setting says: asked first (the default), sent at once,
 * or kept here alone; the PRs read first when nothing has read them yet, and nothing done if another project opened meanwhile. A
 * worktree's or a commit's change has none.
 */
async function onPr(
  entry: string,
  kind: Verdict["kind"] | undefined,
  r: Pick<Review, "repos">
) {
  const at = name.value;
  // A workspace's own may be read before those of the repos in it
  const read = graph.value?.at === at && inside.value?.at === at;
  if (!read && src.value?.act) {
    await readPrs().catch(() => {});
  }
  if (name.value !== at) {
    return;
  }
  // Each repo's still open, at the head this review read there
  const prs = prsHere().get(entry) ?? [];
  toGitHub(
    [entry],
    kind,
    prs.flatMap(({ repo = "", number, title, state }) => {
      const sha = r.repos.find((x) => x.path === repo)?.head;
      return number && sha && takes(state)
        ? [
            {
              repo,
              ...((repo || prs.length > 1) && { name: repoName(repo) }),
              number,
              title,
              sha,
            },
          ]
        : [];
    })
  );
}

/** A verdict on a change's PRs, or one taken back, as the setting says: `entries` the branches its words are read from, the first its own. */
function toGitHub(
  entries: string[],
  kind: Verdict["kind"] | undefined,
  prs: GhPr[]
) {
  const entry = entries[0]!;
  if (!prs.length || !src.value?.act) {
    return;
  }
  if (!kind) {
    if (kept.get<string[]>(SENT, []).includes(entry)) {
      toast(
        "Taken back here; the review you sent stays on GitHub: dismiss it there"
      );
    }
    return;
  }
  const words = entries
    .flatMap((e) => wordsOf(notes.value, e) || [])
    .join("\n");
  const what = onGitHub(settings.value.ghVerdict, kind, words);
  const v = { at: name.value, entry, prs, kind, words };
  if (what === "send") {
    void sendVerdict(v);
  } else if (what === "ask") {
    askingVerdict.value = v;
  }
}

/** Asks before a verdict goes to GitHub: what will be posted, as you; Request changes' words to write or edit. Esc posts nothing. */
export function GitHubVerdict() {
  const a = askingVerdict.value!;
  const [words, setWords] = useState(a.words);
  const close = () => (askingVerdict.value = undefined);
  const changes = a.kind === "changes";
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);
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
        {changes && (
          <textarea
            ref={field}
            class="input"
            rows={6}
            value={words}
            placeholder="What to change: GitHub needs words for Request changes"
            aria-label="What to change"
            onInput={(e) => setWords(e.currentTarget.value)}
          />
        )}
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
          disabled={changes && !words.trim()}
          onClick={() => {
            close();
            void sendVerdict({ ...a, words });
          }}
        >
          Post to GitHub
        </button>
      </div>
    </Modal>
  );
}

/**
 * Where each change's files stood when Viewed was last told, by entry, for the project open: a view opened on the change goes on
 * from there, so an undo taken in another view unmarks too. Another project drops it, as its marks are read anew.
 */
const told = new Map<string, ReadonlySet<string>>();
let toldIn = "";
/** Viewed's posts, one at a time, so a verdict sent meanwhile waits behind one, not all; and whether the last one failed. */
let viewing = Promise.resolve();
let failing = false;

/**
 * Tells GitHub the files of a change's PRs, each in its own repo, checked whole (`done`) since it was last told, as Viewed, and those unchecked since as
 * not, at the head reviewed, as the setting says; the PRs read first when nothing read them yet. A failure is said once, and the
 * rest of that turn isn't sent; none is told for no change, a worktree's or a commit's.
 */
export function tellViewed(entry: string | undefined, done: readonly string[]) {
  const at = name.value;
  if (toldIn !== at) {
    told.clear();
    toldIn = at;
  }
  if (!entry) {
    return;
  }
  const before = told.get(entry);
  const now = new Set(done);
  told.set(entry, now);
  const turns = before ? viewedTurns(before, now) : [];
  const heads = headsOf(reviews.value.get(entry));
  const act = src.value?.act;
  if (!turns.length || !settings.value.ghViewed || !act) {
    return;
  }
  viewing = viewing.then(async () => {
    if (graph.value?.at !== at || inside.value?.at !== at) {
      await readPrs().catch(() => {});
    }
    const prs = name.value === at ? (prsHere().get(entry) ?? []) : [];
    for (const { path, viewed } of turns) {
      // The repo the file is in, the innermost whose folder holds it, and its PR there
      const repo = Object.keys(heads)
        .filter((r) => !r || path.startsWith(`${r}/`))
        .sort((a, b) => b.length - a.length)[0];
      const pr = prs.find((p) => (p.repo ?? "") === repo);
      if (!pr?.number) {
        continue;
      }
      try {
        await act(
          at,
          "viewed",
          {
            number: pr.number,
            sha: heads[repo!],
            path: repo ? path.slice(repo.length + 1) : path,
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
  const done = [...files]
    .filter(([, ks]) => ks.length > 0 && ks.every((k) => m.has(k)))
    .map(([p]) => p)
    .sort();
  useEffect(() => tellViewed(entry, done), [entry, done.join("\n")]);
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

/** A change's state and whose turn it is now: no one's for a commit already in the integration branch. */
export const turnIn = (entry: string, r: Review) =>
  turnFor(
    project.value?.entries.find((e) => e.id === entry),
    {
      rev: revOf(r),
      notes: notes.value.filter((n) => n.entry === entry),
      seen: seen.value[entry],
      verdict: verdicts.value[entry],
    }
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
  if (box) {
    noting.value = { ...box, must: true };
    // Its PR hears of it once the box is gone, with the words written in it
    forget = noting.subscribe((n) => {
      if (n?.id !== box.id) {
        forget();
        void onPr(entry, kind, r);
      }
    });
  } else {
    void onPr(entry, kind, r);
  }
  toast(
    kind === "approved"
      ? "Approved: nothing waits on the agent; [[approve]] takes it back"
      : kind === "changes"
        ? "Changes requested: write each must-fix where it is"
        : "Verdict taken back"
  );
}

/**
 * R or Shift and R on a change, its bar's buttons too, in Review and in Diff: approved at its revision, or taken back when it is at
 * this one; changes requested, or taken back. Kept by the change's entry, so a verdict given in either tab is the other's.
 */
export function judgeKey(k: "approve" | "changes", entry: string, r: Review) {
  const v = verdicts.value[entry];
  judge(
    entry,
    r,
    k === "approve"
      ? v?.kind === "approved" && heldAt(v.rev, revOf(r))
        ? undefined
        : "approved"
      : v?.kind === "changes"
        ? undefined
        : "changes"
  );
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
 * Opens the next branch or worktree whose turn is yours, after the one open, each review read first if it wasn't; else says none is.
 * A branch that is no longer anyone's turn is skipped where the inbox leaves it out (benched).
 */
export async function nextYours() {
  const entries = project.value?.entries ?? [];
  // Those origin alone has a PR for too, as the inbox lists them
  const by = prsHere();
  const away = remotes.value.filter((e) => by.has(e.id));
  const rows = new Map(
    rowsOf(entries, allPrs.value, away).map((r) => [r.id, r])
  );
  const list = [...entries, ...away].filter(
    (e) =>
      e.target.kind !== "commit" &&
      !benched({
        stale: e.stale,
        prs: rows.get(e.id)?.prs,
        dirty: rows.get(e.id)?.dirty,
      })
  );
  const at = list.findIndex((e) => e.id === route.value.entry);
  const rest = [...list.slice(at + 1), ...list.slice(0, Math.max(0, at))];
  const find = async (again: boolean) => {
    const read = await Promise.all(
      rest.map((e) =>
        (again
          ? src.value.review(name.value, e.id, undefined, true)
          : loadReview(e.id)
        ).catch(() => undefined)
      )
    );
    return rest.flatMap((e, i) => {
      const turn = read[i] && turnIn(e.id, read[i]);
      return turn?.turn === "yours" ? [{ e, why: turn.why }] : [];
    })[0];
  };
  // By the copies kept; one its agent moved since shows only in a new read, so none waits only once each is read anew
  const mine = (await find(false)) ?? (await find(true));
  if (!mine) {
    return toast("No other change waits on you");
  }
  go({ view: "review", entry: mine.e.id });
  toast(`Your turn: ${mine.e.label}, ${mine.why}`);
}

const WORDS = { yours: "Your turn", agent: "Agent's turn", done: "Done" };

/**
 * A change's state and turn as a pill, colored by its state: changes requested red, approved green, else by whose turn it is, yours
 * blue and the agent's amber. It says the state, then whose turn and why; small, whose turn alone. It pops as it changes.
 */
export function TurnPill({
  entry,
  r,
  small,
}: {
  entry: string;
  r: Review;
  small?: boolean;
}) {
  const t = turnIn(entry, r);
  const state =
    t.state === "approved"
      ? "Approved"
      : t.state === "changes"
        ? "Changes requested"
        : undefined;
  const turn = t.state === "approved" ? "Approved" : WORDS[t.turn];
  return (
    <span
      class={`turn ${t.turn} ${t.state ?? ""} ${small ? "small" : ""}`}
      title={`${state ? `${state}. ` : ""}${WORDS[t.turn]}: ${t.why}`}
      key={`${t.state}${t.turn}`}
    >
      {t.state === "approved" ? <Check size={11} /> : <span class="tdot" />}
      {small ? turn : (state ?? turn)}
      {!small && t.state !== "approved" && (
        <span class="twhy">
          {state ? `${WORDS[t.turn].toLowerCase()}: ${t.why}` : t.why}
        </span>
      )}
    </span>
  );
}

/** The review's verdict: its turn, and Approve and Request changes, each with its key, each pressed again to take it back. */
export function VerdictBar({ entry, r }: { entry: string; r: Review }) {
  const v = verdicts.value[entry];
  const approved = v?.kind === "approved" && heldAt(v.rev, revOf(r));
  return (
    <span class="verdict">
      {/* Icons alone, their names for a screen reader, their state in the tooltip (round 17) */}
      <button
        type="button"
        class={`btn small square vbtn ok ${approved ? "on" : ""}`}
        aria-label="Approve"
        aria-pressed={approved}
        {...tip(
          approved ? "Approved: press to take it back" : "Approve this change",
          "approve"
        )}
        onClick={() => judgeKey("approve", entry, r)}
      >
        <Check size={14} />
      </button>
      <button
        type="button"
        class={`btn small square vbtn ask ${v?.kind === "changes" ? "on" : ""}`}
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
      </button>
    </span>
  );
}

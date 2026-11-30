import { effect, signal } from "@preact/signals";
import { Fragment } from "preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { docView } from "../lib/derive";
import { which } from "../lib/keys";
import { units } from "../lib/marks";
import { answered, headOf, stackOf, turns } from "../lib/prs";
import { chime } from "../lib/sound";
import { ago, fuzzy, plural, store as kept } from "../lib/util";
import {
  go,
  here,
  loadNotes,
  loadReview,
  marksIn,
  name,
  notes,
  patch,
  project,
  reviewed as yourReview,
  reviews,
  sessionOpen,
  settings,
  src,
  toast,
  writeNote,
} from "../store";
import type {
  CheckoutPlan,
  Checks,
  CleanPlan,
  Method,
  Pr,
  PrGraph,
  PrLink,
  Restacked,
  RestackPlan,
} from "../types";
import { Badge, Keys, tip, useLayer } from "./bits";
import {
  Branch,
  Check,
  ChevronRight,
  Code,
  External,
  Link,
  Message,
  Search,
  X,
} from "./icons";
import { typing } from "./Review";

export const STATES: Pr["state"][] = [
  "open",
  "draft",
  "local",
  "merged",
  "closed",
];
const WORD: Record<Pr["state"], string> = {
  open: "open",
  draft: "draft",
  local: "branch, no PR",
  merged: "merged",
  closed: "closed",
};
const TONE: Record<
  Pr["state"],
  "green" | "blue" | "purple" | "red" | undefined
> = {
  open: "green",
  draft: undefined,
  local: "blue",
  merged: "purple",
  closed: "red",
};

const branches = (n: number) => `${n} ${n === 1 ? "branch" : "branches"}`;

/** Which PR states the atlas shows, kept in this browser. */
export const shownStates = () =>
  new Set(kept.get<Pr["state"][]>("treefy:pr-states", STATES));

/** What GitHub says of merging a PR, and of its reviews, as a badge's words and tone. */
const MERGE: Record<NonNullable<Pr["merge"]>, [string, string]> = {
  conflicts: ["conflicts", "red"],
  behind: ["behind", "amber"],
  blocked: ["blocked", "outline"],
  ready: ["ready to merge", "green"],
};
const REVIEW: Record<NonNullable<Pr["review"]>, [string, string]> = {
  approved: ["approved", "green"],
  changes: ["changes requested", "red"],
  required: ["review required", "amber"],
};

/** A PR's checks as one glyph: a tick when all pass, a cross when one fails, a pulsing dot while one runs. */
export function CheckDot({ c }: { c?: Checks }) {
  if (!c) {
    return null;
  }
  const all = plural(c.pass + c.fail + c.pending, "check");
  const words =
    c.state === "fail"
      ? `${c.fail} of ${all} failing`
      : c.state === "pending"
        ? `${c.pending} of ${all} running`
        : `${all} passing`;
  return (
    <span
      key={c.state}
      class={`pchk ${c.state}`}
      title={words}
      role="img"
      aria-label={words}
    >
      {c.state === "pass" ? (
        <Check size={10} />
      ) : c.state === "fail" ? (
        <X size={10} />
      ) : null}
    </span>
  );
}

/** What makes a PR news: its branch's tip here, its head on GitHub, its last change there, its checks, reviews and merging. */
const stamp = (p: Pr) =>
  [p.tip, p.sha, p.updated, p.checks?.state, p.review, p.merge].join("|");

/** Each PR's stamp when you last looked at it, kept in this browser per project; a first visit takes every PR as seen. */
let looked: { at: string; seen: Record<string, string> } | undefined;
function seenOf(g: PrGraph) {
  const key = `treefy:looked:${name.value}`;
  if (looked?.at !== key) {
    const saved = kept.get<Record<string, string> | null>(key, null);
    looked = {
      at: key,
      seen: saved ?? Object.fromEntries(g.prs.map((p) => [p.id, stamp(p)])),
    };
    if (!saved) {
      kept.set(key, looked.seen);
    }
  }
  return looked;
}
/** Whether a PR changed since you last looked at it; and looking at it, which keeps it seen. */
export const isNews = (g: PrGraph, p: Pr) => seenOf(g).seen[p.id] !== stamp(p);
export function look(g: PrGraph, p: Pr) {
  const l = seenOf(g);
  l.seen = { ...l.seen, [p.id]: stamp(p) };
  kept.set(l.at, l.seen);
}

/**
 * The PR atlas's side: where its PRs come from, which states show, the list to find one in, and the one picked: its stack, what it
 * names and what names it, the links you drew, the flows it touches, and what to do with it.
 */
export function PrSide({
  g,
  links,
  sel,
  states,
  setStates,
  flowsOf,
  connecting,
  setConnecting,
  reload,
}: {
  g?: PrGraph;
  links: PrLink[];
  sel?: string;
  states: ReadonlySet<Pr["state"]>;
  setStates: (s: Set<Pr["state"]>) => void;
  flowsOf: (pr: Pr) => { path: string; title: string }[];
  connecting?: string;
  setConnecting: (id?: string) => void;
  reload: (again?: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const [, seen] = useState(0);
  const pr = sel ? g?.prs.find((p) => p.id === sel) : undefined;
  // Picking a PR is looking at it: what was new about it no longer is
  useEffect(() => {
    if (g && pr && isNews(g, pr)) {
      (look(g, pr), seen((n) => n + 1));
    }
  }, [g, pr]);
  // The watch for your turn read something newer than the atlas holds: the atlas reads again
  const watched = graph.value?.at === name.value ? graph.value.g : undefined;
  useEffect(() => {
    if (watched && g && JSON.stringify(watched) !== JSON.stringify(g)) {
      reload();
    }
  }, [watched]);
  // Reviewed: approved on GitHub, or every change of its branch marked here, which needs its review read
  useEffect(() => {
    if (pr?.entry) {
      loadReview(pr.entry).catch(() => {});
    }
  }, [pr?.entry]);
  // F adds the PR picked to the review session
  useEffect(() => {
    here.note = pr && (() => writeNote({ pr: pr.id }));
    return () => void (here.note = undefined);
  }, [pr?.id]);
  const review = pr?.entry ? reviews.value.get(pr.entry) : undefined;
  const marked = useMemo(() => {
    if (!review || !pr?.entry) {
      return false;
    }
    const all = units(
      review,
      review.docs.map((d) => docView(review, d))
    ).all;
    const mine = marksIn(pr.entry);
    return all.length > 0 && all.every((k) => mine.has(k));
    // And again as your review changes, here or in another app
  }, [review, pr?.entry, yourReview.value]);
  // The marks are for the head the review read: GitHub merges its own, so they count only when it's that one
  const reviewed =
    pr?.review === "approved" ||
    (marked && !!pr?.sha && headOf(review) === pr.sha);
  if (!g) {
    return <div class="prside muted">Reading the PRs…</div>;
  }
  const byId = new Map(g.prs.map((p) => [p.id, p]));
  const merged = new Set(
    g.prs.filter((p) => p.state === "merged" && p.entry).map((p) => p.head)
  ).size;
  // After a restack or a clean up: the PRs read again, the project too, and the reviews of the branches that moved
  const after = (moved: string[]) => {
    reload(true);
    reviews.value = new Map(
      [...reviews.value].filter(
        ([k]) => !moved.includes(k.replace(/^branch:/, ""))
      )
    );
    const at = name.value;
    void src.value
      .project(at, (p) => name.value === at && (project.value = p))
      .then((p) => name.value === at && (project.value = p));
  };
  const flip = (s: Pr["state"]) => {
    const n = new Set(states);
    if (!n.delete(s)) {
      n.add(s);
    }
    kept.set("treefy:pr-states", [...n]);
    setStates(n);
  };
  const list = g.prs
    .filter(
      (p) =>
        states.has(p.state) &&
        (!q.trim() ||
          fuzzy(q, `${p.number ?? ""} ${p.title} ${p.head} ${p.author ?? ""}`))
    )
    .sort(
      (a, b) =>
        STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
        Date.parse(b.created) - Date.parse(a.created)
    );
  const word = (id: string) => {
    const p = byId.get(id);
    return p ? (p.number ? `#${p.number} ${p.title}` : p.head) : id;
  };
  const pick = (id: string) => patch({ pr: id });
  const unlink = (l: PrLink) =>
    src.value
      .deleteLink(name.value, l.from, l.to)
      .then(() => reload())
      .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
  return (
    <div class="prside">
      <div class="head">
        <div>
          <div style={{ fontWeight: 600, letterSpacing: "-0.02em" }}>
            PR atlas
          </div>
          <div class="muted" style={{ fontSize: "var(--text-md)" }}>
            {plural(g.prs.filter((p) => p.number).length, "PR")} from{" "}
            {g.source === "github" ? "GitHub" : "no GitHub here"},{" "}
            {branches(g.prs.filter((p) => !p.number).length)} with none, into{" "}
            <span class="mono">{g.base}</span>
          </div>
        </div>
        <div class="pstates" role="group" aria-label="The states to show">
          {STATES.map((s) => (
            <button
              type="button"
              key={s}
              class={`pstate ${s} ${states.has(s) ? "on" : ""}`}
              aria-pressed={states.has(s)}
              onClick={() => flip(s)}
            >
              <span class="pdot" /> {s === "local" ? "no PR yet" : s}{" "}
              <span class="faint num">
                {g.prs.filter((p) => p.state === s).length}
              </span>
            </button>
          ))}
        </div>
        <div style={{ position: "relative" }}>
          <span
            style={{
              position: "absolute",
              left: "10px",
              top: "9px",
              color: "var(--fg-3)",
            }}
          >
            <Search size={15} />
          </span>
          <input
            class="input"
            style={{ paddingLeft: "32px" }}
            placeholder="Find a PR or a branch"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            aria-label="Find a PR or a branch"
          />
        </div>
        <div class="pheadacts">
          <button
            type="button"
            class="btn small ghost"
            onClick={() => reload(true)}
            {...tip("Read the PRs from GitHub again", "reread")}
          >
            Read again
          </button>
          {src.value.act && merged > 0 && (
            <button
              type="button"
              class="btn small ghost pclean"
              onClick={() => void askCleanup(undefined, after)}
              {...tip(
                "Delete the branches here whose PRs merged, and their worktrees, after a look at exactly what goes",
                "cleanup"
              )}
            >
              <Broom /> Clean up <span class="num faint">{merged}</span>
            </button>
          )}
        </div>
      </div>
      {connecting && (
        <div class="pconnect">
          Press the PR to connect <b>{word(connecting)}</b> to.
          <button
            type="button"
            class="btn small ghost"
            onClick={() => setConnecting(undefined)}
          >
            Cancel
          </button>
        </div>
      )}
      {pr && (
        <div class="pcard" data-at={JSON.stringify({ pr: pr.id })}>
          <div class="pct">
            <span class={`pdot ${pr.state}`} />
            <b>
              {pr.number ? `#${pr.number} ` : ""}
              {pr.title}
            </b>
            <button
              type="button"
              class="iconbtn sm pclose"
              {...tip("Close the card", "close")}
              aria-label="Close the card"
              onClick={() => patch({ pr: undefined })}
            >
              <X size={14} />
            </button>
          </div>
          <div class="pmeta">
            <Badge tone={TONE[pr.state]}>{WORD[pr.state]}</Badge>
            {pr.review && (pr.state === "open" || pr.state === "draft") && (
              <Badge tone={REVIEW[pr.review][1]}>{REVIEW[pr.review][0]}</Badge>
            )}
            {pr.merge && (pr.state === "open" || pr.state === "draft") && (
              <Badge tone={MERGE[pr.merge][1]}>{MERGE[pr.merge][0]}</Badge>
            )}
            <span class="mono">
              {pr.base} ← {pr.head}
            </span>
          </div>
          {pr.checks && (
            <div class="prow">
              <span class="faint">Checks</span>
              <CheckDot c={pr.checks} />
              <span>
                {pr.checks.state === "pass"
                  ? `all ${pr.checks.pass} passing`
                  : [
                      pr.checks.pass && `${pr.checks.pass} passing`,
                      pr.checks.fail && `${pr.checks.fail} failing`,
                      pr.checks.pending && `${pr.checks.pending} running`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
              </span>
              {pr.checks.failing.map((f, i) =>
                f.url ? (
                  <a
                    key={i}
                    class="linkish pfail"
                    href={f.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    title={`Open the run of ${f.name}`}
                  >
                    {f.name} <External size={11} />
                  </a>
                ) : (
                  <span key={i} class="pfail">
                    {f.name}
                  </span>
                )
              )}
            </div>
          )}
          {pr.conflicts?.map((c) => {
            const other = g.prs.find(
              (p) => p.head === c.with && p.tip && p.id !== pr.id
            );
            return (
              <div class="prow pclash" key={c.with}>
                <span class="faint">Conflicts with</span>
                {other ? (
                  <button
                    type="button"
                    class="linkish"
                    onClick={() => pick(other.id)}
                  >
                    {c.with}
                  </button>
                ) : (
                  <span class="mono">{c.with}</span>
                )}
                <span class="faint">in</span>
                {c.files.slice(0, 6).map((f) => (
                  <span key={f} class="chip mono">
                    {f}
                  </span>
                ))}
                {c.files.length > 6 && (
                  <span class="faint">and {c.files.length - 6} more</span>
                )}
              </div>
            );
          })}
          <div class="pmeta faint">
            {pr.author && <span>{pr.author}</span>}
            <span>opened {ago(pr.created)}</span>
            {pr.closed && (
              <span>
                {pr.state === "merged" ? "merged" : "closed"} {ago(pr.closed)}
              </span>
            )}
            <span>
              <span class="plus">+{pr.additions}</span>{" "}
              <span class="minus">−{pr.deletions}</span> in{" "}
              {plural(pr.files.length, "file")}
            </span>
          </div>
          {flowsOf(pr).length > 0 && (
            <div class="prow">
              <span class="faint">Flows</span>
              {flowsOf(pr).map((f) => (
                <button
                  type="button"
                  key={f.path}
                  class="chip link"
                  onClick={() => go({ view: "docs", doc: f.path })}
                >
                  {f.title}
                </button>
              ))}
            </div>
          )}
          {pr.parent && (
            <div class="prow">
              <span class="faint">Stacked on</span>
              <button
                type="button"
                class="linkish"
                onClick={() => pick(pr.parent!)}
              >
                {word(pr.parent)}
              </button>
            </div>
          )}
          {g.prs.some((p) => p.parent === pr.id) && (
            <div class="prow">
              <span class="faint">Under it</span>
              {g.prs
                .filter((p) => p.parent === pr.id)
                .map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    class="linkish"
                    onClick={() => pick(p.id)}
                  >
                    {word(p.id)}
                  </button>
                ))}
            </div>
          )}
          {(pr.mentions.length > 0 ||
            g.prs.some((p) => p.mentions.includes(pr.id))) && (
            <div class="prow">
              <span class="faint">Names</span>
              {[
                ...pr.mentions,
                ...g.prs
                  .filter((p) => p.mentions.includes(pr.id))
                  .map((p) => p.id),
              ].map((m) => (
                <button
                  type="button"
                  key={m}
                  class="linkish"
                  onClick={() => pick(m)}
                >
                  {word(m)}
                </button>
              ))}
            </div>
          )}
          {links.some((l) => l.from === pr.id || l.to === pr.id) && (
            <div class="prow">
              <span class="faint">Your links</span>
              {links
                .filter((l) => l.from === pr.id || l.to === pr.id)
                .map((l) => {
                  const other = l.from === pr.id ? l.to : l.from;
                  return (
                    <span key={`${l.from}>${l.to}`} class="plink">
                      <button
                        type="button"
                        class="linkish"
                        onClick={() => pick(other)}
                      >
                        {word(other)}
                      </button>
                      <button
                        type="button"
                        class="iconbtn sm"
                        title="Remove the link"
                        aria-label="Remove the link"
                        onClick={() => void unlink(l)}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
            </div>
          )}
          {pr.restack && (
            <div class="prow prestack">
              <Restack size={13} />
              <span>
                {pr.base} moved on since this was built on it: a restack rebases
                it, and what's on it, onto the new commits
              </span>
            </div>
          )}
          {pr.state === "merged" && pr.entry && (
            <div class="prow faint">
              Merged; its branch is still here
              {pr.worktree ? (
                <>
                  , in <span class="mono">{pr.worktree}</span>
                </>
              ) : null}
            </div>
          )}
          {pr.auto && (
            <div class="prow pauto">
              <MergeIcon size={13} />
              <span>
                GitHub merges it with {WAY[pr.auto]} once its checks and reviews
                allow
              </span>
            </div>
          )}
          <div class="pact">
            {pr.entry && (
              <button
                type="button"
                class="btn small"
                onClick={() => go({ view: "review", entry: pr.entry })}
                {...tip("Open its review", "open")}
              >
                <Code size={14} /> Review it
              </button>
            )}
            {!pr.entry &&
              pr.number &&
              (pr.state === "open" || pr.state === "draft") &&
              src.value.act && (
                <button
                  type="button"
                  class="btn small pworktree"
                  onClick={() => void askCheckout(pr, after)}
                  {...tip(
                    "Check it out with gh pr checkout in a worktree of its own, then review it like a branch here",
                    "checkout"
                  )}
                >
                  <Code size={14} /> Review in a worktree
                </button>
              )}
            {pr.restack && src.value.act && (
              <button
                type="button"
                class="btn small prestack"
                onClick={() => void askRestack(pr, after)}
                {...tip(
                  `Rebase it onto ${pr.base}'s new commits, after a look at exactly what moves`,
                  "restack"
                )}
              >
                <Restack size={14} /> Restack
              </button>
            )}
            {pr.state === "merged" && pr.entry && src.value.act && (
              <button
                type="button"
                class="btn small ghost pclean"
                onClick={() => void askCleanup([pr.head], after)}
                {...tip(
                  "Delete its branch here, and its worktree, after a look at exactly what goes",
                  "cleanup"
                )}
              >
                <Broom />{" "}
                {pr.worktree ? "Remove its worktree" : "Delete its branch"}
              </button>
            )}
            {pr.state === "open" &&
              pr.number &&
              pr.sha &&
              g.method &&
              !pr.auto &&
              src.value.act && (
                <button
                  type="button"
                  class="btn small pmerge"
                  disabled={!reviewed}
                  {...tip(
                    reviewed
                      ? `GitHub merges it with ${WAY[g.method]} once its checks and reviews allow`
                      : marked
                        ? `GitHub's head ${pr.sha.slice(0, 7)} isn't the one reviewed here: fetch it, then look again`
                        : "Mark every change of it reviewed here, or approve it on GitHub, first",
                    "merge"
                  )}
                  onClick={() => askMerge(pr, g.method!, () => reload(true))}
                >
                  <MergeIcon size={14} /> Merge when ready
                </button>
              )}
            {pr.url && (
              <a
                class="btn small ghost"
                href={pr.url}
                target="_blank"
                rel="noreferrer noopener"
                {...tip("Open it on GitHub", "github")}
              >
                <External size={14} /> GitHub
              </a>
            )}
            <button
              type="button"
              class="btn small ghost"
              onClick={() => writeNote({ pr: pr.id })}
              {...tip("Add it to the review session", "note")}
            >
              <Message size={14} /> Note
            </button>
            <button
              type="button"
              class="btn small ghost"
              onClick={() => setConnecting(pr.id)}
              {...tip("Draw a link from it to another PR", "link")}
            >
              <Link size={14} /> Link to…
            </button>
          </div>
        </div>
      )}
      <div class="scroll plist">
        {list.map((p) => (
          <button
            type="button"
            key={p.id}
            data-at={JSON.stringify({ pr: p.id })}
            class={`pitem ${p.id === sel ? "on" : ""} ${isNews(g, p) ? "news" : ""}`}
            onClick={() => pick(p.id)}
            title={isNews(g, p) ? "New since you looked" : undefined}
          >
            <span class={`pdot ${p.state}`} />
            <span class="pbody">
              {/* A branch with no PR yet by its name, said so; a PR by its number and title, its branch beneath */}
              <span class="nm">
                {p.number ? `#${p.number} ` : ""}
                {p.state === "local" ? p.head : p.title}
              </span>
              <span class="pth">
                {p.parent ? <Branch size={11} /> : null}{" "}
                {p.state === "local" ? `no PR yet · ${p.title}` : p.head}
                {p.author ? ` · ${p.author}` : ""}
                {p.conflicts ? (
                  <span
                    class="ptag conflicts"
                    title={p.conflicts
                      .map((c) => `${c.with}: ${c.files.join(", ")}`)
                      .join("\n")}
                  >
                    {p.conflicts.length > 1
                      ? `${p.conflicts.length} conflicts`
                      : `conflicts with ${p.conflicts[0]!.with}`}
                  </span>
                ) : (
                  p.merge === "conflicts" && (
                    <span class="ptag conflicts">conflicts</span>
                  )
                )}
                {p.merge === "behind" && (
                  <span class="ptag behind">behind</span>
                )}
                {p.restack && <span class="ptag behind">restack</span>}
              </span>
            </span>
            <CheckDot c={p.checks} />
          </button>
        ))}
        {!list.length && (
          <p
            class="faint"
            style={{ padding: "12px 16px", fontSize: "var(--text-md)" }}
          >
            {g.prs.length
              ? "None in the states shown."
              : "No PRs, and no branches with work of their own."}
          </p>
        )}
      </div>
    </div>
  );
}

/** The PR graph outside the atlas, by project: the strip over a stacked review reads it. */
export const graph = signal<{ at: string; g: PrGraph } | undefined>(undefined);
/** Reads the project's PRs: the copy the server kept, at once, then the one built behind it when it differs. */
export async function readPrs(again = false) {
  const at = name.value;
  const put = (g: PrGraph) =>
    void (name.value === at && (graph.value = { at, g }));
  put(await src.value.prs(at, again, put));
}

/** Opens a PR of a stack: its review when its branch is here, else its card in the PR atlas. */
const openPr = (p: Pr) =>
  go(p.entry ? { view: "review", entry: p.entry } : { view: "prs", pr: p.id });

/** The stack over a stacked branch's review, from the bottom up, each with its state and checks, this one lit; Shift+J opens the one above, Shift+K the one below. */
export function PrStack({ entry }: { entry?: string }) {
  const g = graph.value?.at === name.value ? graph.value.g : undefined;
  useEffect(() => {
    if (!g) {
      readPrs().catch(() => {});
    }
  }, [g]);
  const chain = useMemo(
    () => (g && entry ? stackOf(g.prs, entry) : undefined),
    [g, entry]
  );
  const at = chain?.findIndex((p) => p.entry === entry) ?? -1;
  useEffect(() => {
    if (!chain) {
      return;
    }
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["stackUp", "stackDown"]);
      if (!k || typing(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const next = chain[at + (k === "stackUp" ? 1 : -1)];
      if (!next) {
        return;
      }
      e.preventDefault();
      openPr(next);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [chain, at]);
  if (!chain) {
    return null;
  }
  return (
    <nav
      class="pstack"
      aria-label="The stack this branch is in, from the bottom up"
    >
      <span class="faint">Stack</span>
      <span class="mono faint">{chain[0]!.base}</span>
      {chain.map((p, i) => (
        <Fragment key={p.id}>
          <ChevronRight size={12} class="pstk-sep" />
          <button
            type="button"
            class={`pstk ${i === at ? "on" : ""}`}
            aria-current={i === at ? "page" : undefined}
            title={`${p.number ? `#${p.number} ` : ""}${p.title}: ${WORD[p.state]}${i === at ? "" : p.entry ? "; press to review it" : "; press to see it in the PR atlas"}`}
            onClick={() => openPr(p)}
          >
            <span class={`pdot ${p.state}`} />
            <span class="pstk-n">{p.number ? `#${p.number}` : p.head}</span>
            {p.number ? <span class="pstk-t">{p.title}</span> : null}
            {p.restack && <span class="ptag behind">restack</span>}
            <CheckDot c={p.checks} />
          </button>
        </Fragment>
      ))}
      <span class="pstk-keys faint">
        <Keys k="stackDown" /> down <Keys k="stackUp" /> up
      </span>
    </nav>
  );
}

/** How each method merges, in a sentence. */
const WAY: Record<Method, string> = {
  merge: "a merge commit",
  squash: "its commits squashed into one",
  rebase: "its commits rebased",
};

/** git's merge glyph: two lines joining. */
export const MergeIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <circle cx="6" cy="5" r="2.2" />
    <circle cx="6" cy="19" r="2.2" />
    <circle cx="18" cy="12" r="2.2" />
    <path d="M6 7.2v9.6M6 7.5c0 3 3 4.5 9.8 4.5" />
  </svg>
);

/** A stack's glyph going round: rebased onto what moved. */
const Restack = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
  </svg>
);
/** A broom, for what's done and can go. */
export const Broom = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M14.5 3.5 10 11M7 11h7l1.5 9.5h-10zM9.5 15v5.5M12.5 15v5.5" />
  </svg>
);

/** An action's dry run: what it would change, and the tag that runs exactly that; its refusal said in a toast. */
async function planOf<T>(
  action: "restack" | "cleanup" | "checkout",
  input: object
) {
  try {
    return (await src.value.act!(name.value, action, {
      ...input,
      dry: true,
    })) as { plan: T; tag: string };
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    return undefined;
  }
}

/** Asks before a restack, with each rebase it runs, where, and the branches that move with each; a worktree with uncommitted changes holds it. */
async function askRestack(p: Pr, done: (moved: string[]) => void) {
  const at = name.value;
  const x = await planOf<RestackPlan>("restack", { branch: p.head });
  if (!x) {
    return;
  }
  asking.value = {
    title: `Restack ${p.head} onto ${x.plan.onto}?`,
    lines: x.plan.steps.map((s) => (
      <>
        Rebase <b>{s.branch}</b> onto <span class="mono">{s.on}</span>'s new tip
        {s.moves.length > 0 && (
          <>
            , and move <b>{s.moves.join(", ")}</b> with it
          </>
        )}
        , in{" "}
        {s.worktree ? (
          <span class="mono">{s.worktree}</span>
        ) : (
          "a worktree made for it, removed after"
        )}
        .
      </>
    )),
    note: "Runs git rebase --update-refs at each step, replaying every commit the branch holds past where it met the one below; a conflict stops it, the rebase undone. Nothing is pushed: the PRs keep their commits on GitHub until you push.",
    ...(x.plan.dirty.length
      ? {
          blocked: `Uncommitted changes in ${x.plan.dirty.join(", ")}: commit or stash them first.`,
        }
      : {}),
    go: "Restack",
    run: async () => {
      const r = (await src.value.act!(at, "restack", {
        branch: p.head,
        tag: x.tag,
      })) as Restacked;
      done(r.done);
      if (r.stopped) {
        const s = r.stopped;
        throw new Error(
          `${r.done.length ? `Restacked ${r.done.join(", ")}; ` : ""}${s.branch} ${s.files.length ? `conflicts with ${s.on} in ${s.files.join(", ")}` : `couldn't be rebased: ${s.error}`}, so it stays as it was.`
        );
      }
      return `Restacked ${r.done.join(", ")}: nothing pushed`;
    },
  };
}

/** Asks before a clean up: each branch it deletes and its worktree, and each merged one it keeps, with why. */
export async function askCleanup(
  only: string[] | undefined,
  done: (moved: string[]) => void
) {
  const at = name.value;
  const x = await planOf<CleanPlan>("cleanup", only ? { only } : {});
  if (!x) {
    return;
  }
  const n = x.plan.remove.length;
  asking.value = {
    title: only ? `Delete ${only[0]}?` : "Clean up the merged branches?",
    lines: [
      ...x.plan.remove.map((r) => (
        <>
          Delete <b>{r.branch}</b>, merged in #{r.pr}
          {r.worktree && (
            <>
              , and remove its worktree <span class="mono">{r.worktree}</span>
            </>
          )}
          .
        </>
      )),
      ...x.plan.kept.map((k) => (
        <span class="faint">
          Keep {k.branch} (#{k.pr}): {k.why}.
        </span>
      )),
    ],
    note: "Runs git worktree remove, which takes only a clean worktree, then git branch -D. Nothing is pushed: the branches on GitHub stay.",
    ...(n ? {} : { blocked: "Nothing to delete." }),
    danger: true,
    go: n === 1 ? `Delete ${x.plan.remove[0]!.branch}` : `Delete ${n} branches`,
    run: async () => {
      const r = (await src.value.act!(at, "cleanup", {
        ...(only && { only }),
        tag: x.tag,
      })) as {
        removed: CleanPlan["remove"];
        stopped?: { branch: string; error: string };
      };
      done(r.removed.map((y) => y.branch));
      if (r.stopped) {
        throw new Error(
          `${r.removed.length ? `Deleted ${r.removed.map((y) => y.branch).join(", ")}; ` : ""}${r.stopped.branch} stays: ${r.stopped.error}`
        );
      }
      return `Deleted ${r.removed.map((y) => y.branch).join(", ")}: nothing pushed`;
    },
  };
}

/** Asks before checking a PR out in a worktree of its own: where, on which branch, and the one line git's exclude file gains; then opens its review. */
export async function askCheckout(p: Pr, done: (moved: string[]) => void) {
  const at = name.value;
  const x = await planOf<CheckoutPlan>("checkout", { number: p.number });
  if (!x) {
    return;
  }
  asking.value = {
    title: `Review #${p.number} in a worktree?`,
    lines: [
      <>
        Check out{" "}
        <b>
          #{p.number} {p.title}
        </b>
        {p.author ? `, by ${p.author},` : ""} on its branch{" "}
        <span class="mono">{x.plan.branch}</span>, into a new worktree{" "}
        <span class="mono">{x.plan.path}</span>.
      </>,
      ...(x.plan.ignore
        ? [
            <>
              Add <span class="mono">/worktrees/</span> to the repo's own{" "}
              <span class="mono">.git/info/exclude</span>, so git ignores that
              folder there; nothing tracked changes.
            </>,
          ]
        : []),
    ],
    note: `Runs gh pr checkout ${p.number} --worktree ${x.plan.path}. Once it merges, its card offers to remove it.`,
    go: "Check out and review",
    run: async () => {
      const r = (await src.value.act!(at, "checkout", {
        number: p.number,
        tag: x.tag,
      })) as { entry: string; path: string };
      done([]);
      go({ view: "review", entry: r.entry });
      return `Checked out #${p.number} in ${r.path}`;
    },
  };
}

/** Asks before turning on auto-merge, naming the PR and the method; what stands in its way is said too. */
export function askMerge(p: Pr, method: Method, done: () => void) {
  asking.value = {
    title: `Merge #${p.number} when it's ready?`,
    lines: [
      <>
        GitHub merges{" "}
        <b>
          #{p.number} {p.title}
        </b>{" "}
        into <span class="mono">{p.base}</span> with {WAY[method]}, once its
        checks pass and its reviews are in; if they already are, at once.
      </>,
      <>
        Only the head you saw, <span class="mono">{p.sha!.slice(0, 7)}</span>: a
        push after it stops the merge.
      </>,
      ...(p.checks?.state === "fail"
        ? [<>Its checks are failing now: GitHub waits until they pass.</>]
        : []),
      ...(p.merge === "conflicts"
        ? [
            <>
              It conflicts with its base: GitHub can't merge it until that's
              fixed.
            </>,
          ]
        : []),
    ],
    note: `Runs gh pr merge ${p.number} --auto --${method}.`,
    go: "Merge when ready",
    run: async () => {
      const r = (await src.value.act!(name.value, "merge", {
        number: p.number,
        method,
        sha: p.sha,
      })) as { said?: string };
      done();
      return r.said || `Auto-merge is on for #${p.number}`;
    },
  };
}

/** What a confirm asks: what will change, exactly, the button's words, and what pressing it runs; why it can't run, when it can't. */
export interface Ask {
  title: string;
  lines: ComponentChildren[];
  note?: string;
  /** Why it can't run now: the button stays off. */
  blocked?: string;
  go: string;
  /** It removes something: Cancel takes the focus, so Enter doesn't press it. */
  danger?: boolean;
  /** Resolves what to say once done; rejects with why it was refused, which shows in place. */
  run: () => Promise<string>;
}
export const asking = signal<Ask | undefined>(undefined);

/** The confirm every action on the PRs goes through: what will change, then a press; its progress, its refusal in place, a tick when done. */
export function Confirm() {
  const a = asking.value;
  const [state, setState] = useState<"ask" | "busy" | "done" | "closing">(
    "ask"
  );
  const [error, setError] = useState<{ text: string; n: number }>();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setState("ask");
    setError(undefined);
    if (a) {
      setTimeout(() => first.current?.focus(), 0);
    }
  }, [a]);
  const close = () => {
    setState("closing");
    setTimeout(() => asking.value === a && (asking.value = undefined), 150);
  };
  const box = useRef<HTMLDivElement>(null);
  useLayer(!!a, () => state === "ask" && close(), box);
  if (!a) {
    return null;
  }
  const press = async () => {
    setState("busy");
    setError(undefined);
    try {
      const said = await a.run();
      setState("done");
      toast(said);
      setTimeout(close, 700);
    } catch (e) {
      setState("ask");
      setError((x) => ({
        text: e instanceof Error ? e.message : String(e),
        n: (x?.n ?? 0) + 1,
      }));
    }
  };
  return (
    <div class={`scrim pask-scrim ${state === "closing" ? "closing" : ""}`}>
      <div
        ref={box}
        class={`modal pask ${state}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="pask-title"
      >
        <div class="mh">
          <h2 id="pask-title">{a.title}</h2>
          <span class="spacer" />
          <Keys k="close" />
        </div>
        <ul class="pask-list">
          {a.lines.map((l, i) => (
            <li key={i} style={{ "--i": i }}>
              {l}
            </li>
          ))}
        </ul>
        {a.note && <p class="pask-note faint">{a.note}</p>}
        {a.blocked && <p class="pask-no">{a.blocked}</p>}
        {error && (
          <p key={error.n} class="pask-no shake" role="alert">
            {error.text}
          </p>
        )}
        <div class="pask-foot">
          <button
            type="button"
            class="btn small ghost"
            ref={a.danger ? first : undefined}
            disabled={state !== "ask"}
            onClick={close}
          >
            Cancel
          </button>
          <button
            type="button"
            class={`btn small ${a.danger ? "pdanger" : "primary"}`}
            ref={a.danger ? undefined : first}
            disabled={!!a.blocked || state !== "ask"}
            onClick={() => void press()}
          >
            {state === "busy" ? (
              <span class="pspin" aria-hidden="true" />
            ) : state === "done" ? (
              <Check size={14} class="pdone" />
            ) : null}
            {a.go}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Whether to tell you when it's your turn, kept in this browser; and how many times it told you, so the bell rings each time. */
const turnsOn = signal(kept.get("treefy:turns", false));
const rang = signal(0);

/** Tells you, at once for all that's new: a chime, and a notification when you're away from the tab, else a toast; pressing one opens it. */
function tell(news: { title: string; body: string; open: () => void }[]) {
  if (!news.length) {
    return;
  }
  const s = settings.value;
  if (s.sound) {
    chime("turn", s.volume);
  }
  rang.value++;
  const away = document.hidden || !document.hasFocus();
  for (const x of news) {
    if (
      away &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      const n = new Notification(x.title, {
        body: x.body,
        tag: `${x.title}\n${x.body}`,
      });
      n.onclick = () => (window.focus(), x.open(), n.close());
    } else {
      toast(`${x.title}: ${x.body}`);
    }
  }
}

// Each read of the PRs against the one before, per project: an agent's branch with new commits, a check that started failing
let before: { at: string; g: PrGraph } | undefined;
effect(() => {
  const now = graph.value;
  if (!now) {
    return;
  }
  const was = before?.at === now.at ? before.g : undefined;
  before = now;
  if (!was || !turnsOn.peek()) {
    return;
  }
  tell(
    turns(was, now.g, project.peek()?.head.branch).map((t) => {
      const what = t.pr.number ? `#${t.pr.number} ${t.pr.title}` : t.pr.title;
      return t.kind === "commits"
        ? {
            title: `New commits on ${t.pr.head}`,
            body: what,
            open: () => openPr(t.pr),
          }
        : {
            title: `Checks failing on ${t.pr.number ? `#${t.pr.number}` : t.pr.head}`,
            body: t.pr.checks!.failing.map((f) => f.name).join(", ") || what,
            open: () => go({ view: "prs", pr: t.pr.id }),
          };
    })
  );
});

/** The session's notes read again: the ones your agent answered since are news. */
async function readAnswers() {
  const at = name.value;
  const was = notes.value;
  await loadNotes(true);
  if (name.value !== at) {
    return;
  }
  tell(
    answered(was, notes.value).map((n) => ({
      title: "Your agent answered a note",
      body: (n.reply || n.text).split("\n")[0]!.slice(0, 140),
      open: () => (sessionOpen.value = true),
    }))
  );
}

const Bell = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </svg>
);

/**
 * Told when it's your turn: while the tab is open, the PRs and the session's notes are read every 20 seconds, and an agent's new
 * commits, a check that starts failing or an answer to a note chime and notify. The browser is asked to allow notifications only on
 * a press of the bell, never on load.
 */
export function TurnBell() {
  const on = turnsOn.value;
  useEffect(() => {
    if (!on || src.value.snapshot) {
      return;
    }
    const tick = () => {
      readPrs().catch(() => {});
      void readAnswers();
    };
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [on, name.value]);
  if (src.value.snapshot) {
    return null;
  }
  const flip = async () => {
    const next = !on;
    if (
      next &&
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      await Notification.requestPermission().catch(() => {});
    }
    turnsOn.value = next;
    kept.set("treefy:turns", next);
    if (!next) {
      return toast("I won't tell you when it's your turn");
    }
    // What's news counts from the next read on, not from whatever was read before the bell was on
    before = undefined;
    // The sound you'll hear; and a press lets the page play it from now on
    if (settings.value.sound) {
      chime("turn", settings.value.volume);
    }
    toast(
      typeof Notification !== "undefined" &&
        Notification.permission === "granted"
        ? "I'll tell you when it's your turn"
        : "I'll chime and say so here when it's your turn: this browser blocks notifications for the page"
    );
  };
  return (
    <button
      type="button"
      class={`iconbtn pbell ${on ? "on" : ""}`}
      aria-pressed={on}
      aria-label="Tell me when it's my turn"
      title={
        on
          ? "Telling you when it's your turn: an agent's new commits, a failing check, an answer to a note. Press to stop."
          : "Tell me when it's my turn: an agent's new commits, a failing check, an answer to a note"
      }
      onClick={() => void flip()}
    >
      <span key={rang.value} class={`pbell-i ${rang.value ? "rung" : ""}`}>
        <Bell />
      </span>
    </button>
  );
}

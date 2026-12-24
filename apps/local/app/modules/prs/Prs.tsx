import { batch, effect, signal, untracked } from "@preact/signals";
import { idWords } from "@treefy/core";
import { Fragment } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Badge } from "../../shared/bits";
import { docView } from "../../shared/derive";
import {
  Branch,
  Check,
  Code,
  External,
  Link,
  MergeIcon,
  Message,
  Search,
  X,
} from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { units } from "../../shared/marks";
import {
  allPrs,
  graph,
  graphOf,
  graphs,
  headsOf,
  inside,
  isWorkspace,
  refOf,
  repoName,
  routeTo,
} from "../../shared/prs";
import { readTasks } from "../../shared/tasks";
import { tip } from "../../shared/Tip";
import { ago, fuzzy, store as kept, plural } from "../../shared/util";
import {
  go,
  here,
  showReview,
  marksIn,
  name,
  patch,
  project,
  reviews,
  src,
  toast,
  writeNote,
  reviewed as yourReview,
} from "../../store";
import type { Checks, Pr, PrGraph, PrLink, Synced } from "../../types";
import {
  askCheckout,
  askCleanup,
  askMerge,
  askRestack,
  Broom,
  leftOver,
  Restack,
  WAY,
} from "./actions";
import { rereads, syncDue } from "./sync";
import type { Why } from "./sync";

export const STATES: Pr["state"][] = [
  "open",
  "draft",
  "local",
  "merged",
  "closed",
];
export const WORD: Record<Pr["state"], string> = {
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

/** Each PR's stamp when you last looked at it, kept in this browser per repo of a project; a first visit takes every PR as seen. */
const looked = new Map<string, Record<string, string>>();
function seenOf(p: Pr) {
  const key = `treefy:looked:${name.value}${p.repo ? `:${p.repo}` : ""}`;
  let seen = looked.get(key);
  if (!seen) {
    const saved = kept.get<Record<string, string> | null>(key, null);
    seen =
      saved ??
      Object.fromEntries((graphOf(p)?.prs ?? []).map((x) => [x.id, stamp(x)]));
    looked.set(key, seen);
    if (!saved) {
      kept.set(key, seen);
    }
  }
  return { key, seen };
}
/** Whether a PR changed since you last looked at it; and looking at it, which keeps it seen. */
export const isNews = (p: Pr) => seenOf(p).seen[p.id] !== stamp(p);
function look(p: Pr) {
  const { key, seen } = seenOf(p);
  const now = { ...seen, [p.id]: stamp(p) };
  looked.set(key, now);
  kept.set(key, now);
}

/** The project's repos as the PRs page lists them, the ones with a PR open first, and shows the first of them on its map. */
export const openFirst = (all: readonly PrGraph[]) => {
  const open = (g: PrGraph) =>
    g.prs.some((p) => p.state === "open" || p.state === "draft");
  return all.toSorted((a, b) => Number(open(b)) - Number(open(a)));
};

/**
 * The PR atlas's side: where its PRs come from, which states show, the list to find one in, in a workspace under each repo's name,
 * which puts that repo on the map (`map`, ADR-142), and the one picked: its stack, what it names and what names it, the links you
 * drew, the flows it touches, and what to do with it.
 */
export function PrSide({
  map,
  setMap,
  links,
  sel,
  states,
  setStates,
  flowsOf,
  connecting,
  setConnecting,
  pick,
  reload,
}: {
  map?: string;
  setMap: (repo: string) => void;
  links: PrLink[];
  sel?: string;
  states: ReadonlySet<Pr["state"]>;
  setStates: (s: Set<Pr["state"]>) => void;
  flowsOf: (pr: Pr) => { path: string; title: string }[];
  connecting?: string;
  setConnecting: (id?: string) => void;
  pick: (id: string) => void;
  reload: (again?: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const [, seen] = useState(0);
  const all = allPrs.value;
  const pr = sel ? all.find((p) => p.id === sel) : undefined;
  // The graph it's in: what it's stacked on, conflicts with and merges by
  const g = pr && graphOf(pr);
  // Picking a PR is looking at it: what was new about it no longer is
  useEffect(() => {
    if (pr && isNews(pr)) {
      (look(pr), seen((n) => n + 1));
    }
  }, [pr]);
  // Reviewed: approved on GitHub, or every change of its branch marked here, which needs its review read
  const entry = pr && reviewOf(pr);
  useEffect(() => (entry ? showReview(entry) : undefined), [entry]);
  // F adds the PR picked to the review session
  useEffect(() => {
    here.note = pr && (() => writeNote({ pr: pr.id }));
    return () => void (here.note = undefined);
  }, [pr?.id]);
  const review = entry ? reviews.value.get(entry) : undefined;
  const marked = useMemo(() => {
    if (!review || !entry) {
      return false;
    }
    const all = units(
      review,
      review.docs.map((d) => docView(review, d))
    ).all;
    const mine = marksIn(entry);
    return all.length > 0 && all.every((k) => mine.has(k));
    // And again as your review changes, here or in another app
  }, [review, entry, yourReview.value]);
  // The marks are for the head the review read: GitHub merges its own, so they count only when it's that one
  const reviewed =
    pr?.review === "approved" ||
    (marked && !!pr?.sha && headsOf(review)[pr.repo ?? ""] === pr.sha);
  if (!graphs.value.length) {
    return <div class="prside muted">Reading the PRs…</div>;
  }
  const many = isWorkspace();
  const byId = new Map(all.map((p) => [p.id, p]));
  const merged = new Set(
    all.filter(leftOver).map((p) => `${p.repo ?? ""}\n${p.head}`)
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
  const lists = openFirst(graphs.value).map((x) => ({
    repo: x.repo ?? "",
    prs: x.prs
      .filter(
        (p) =>
          states.has(p.state) &&
          (!q.trim() ||
            fuzzy(
              q,
              `${many ? repoName(p.repo) : ""} ${p.number ?? ""} ${p.title} ${p.head} ${p.author ?? ""}`
            ))
      )
      .sort(
        (a, b) =>
          STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
          Date.parse(b.created) - Date.parse(a.created)
      ),
  }));
  // Another by its words, with its repo's name where that's another too
  const word = (id: string) => {
    const p = byId.get(id);
    return p
      ? p.number
        ? `${p.repo === pr?.repo ? `#${p.number}` : refOf(p, true)} ${p.title}`
        : p.head
      : idWords(id);
  };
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
            {plural(all.filter((p) => p.number).length, "PR")} from{" "}
            {graphs.value.some((x) => x.source === "github")
              ? "GitHub"
              : "no GitHub here"}
            , {branches(all.filter((p) => !p.number).length)} with none,{" "}
            {many ? (
              `in ${graphs.value.length} repos`
            ) : (
              <>
                into <span class="mono">{graphs.value[0]!.base}</span>
              </>
            )}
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
                {all.filter((p) => p.state === s).length}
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
            onClick={() => void sync(name.value, "asked")}
            {...tip(
              "Fetch the remote's branches, and read the PRs from GitHub again",
              "reread"
            )}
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
          <SyncedLine />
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
      {pr && g && (
        <div class="pcard" data-at={JSON.stringify({ pr: pr.id })}>
          <div class="pct">
            <span class={`pdot ${pr.state}`} />
            <b>
              {pr.number ? `${refOf(pr, many)} ` : ""}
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
                ...new Set([
                  ...pr.mentions,
                  ...g.prs
                    .filter((p) => p.mentions.includes(pr.id))
                    .map((p) => p.id),
                ]),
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
            {entry && (
              <button
                type="button"
                class="btn small"
                onClick={() => go(routeTo(pr))}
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
                onClick={() => void askCleanup([pr], after)}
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
        {lists.map(({ repo, prs }) =>
          prs.length ? (
            <Fragment key={repo}>
              {many && (
                <button
                  type="button"
                  class={`pgroup ${repo === map ? "on" : ""}`}
                  aria-pressed={repo === map}
                  onClick={() => setMap(repo)}
                  title={
                    repo === map
                      ? "On the map"
                      : `Show ${repoName(repo)} on the map`
                  }
                >
                  <b>{repoName(repo)}</b>
                  <span class="faint num">{prs.length}</span>
                </button>
              )}
              {prs.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  data-at={JSON.stringify({ pr: p.id })}
                  class={`pitem ${p.id === sel ? "on" : ""} ${isNews(p) ? "news" : ""}`}
                  onClick={() => pick(p.id)}
                  title={isNews(p) ? "New since you looked" : undefined}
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
            </Fragment>
          ) : null
        )}
        {!lists.some((x) => x.prs.length) && (
          <p
            class="faint"
            style={{ padding: "12px 16px", fontSize: "var(--text-md)" }}
          >
            {all.length
              ? q.trim()
                ? `Nothing matches “${q.trim()}”.`
                : "None in the states shown."
              : "No PRs, and no branches with work of their own."}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Reads the PRs of the project's repos, its own and those inside it, and what their agents say of them, which the merge order goes by:
 * the copies the server kept, at once, then the ones built behind them when they differ.
 */
export async function readPrs(again = false) {
  const at = name.value;
  // The ones shown again, as nothing in them changed, are left as they are: nothing drawn for them
  const put = (g: PrGraph) =>
    void (
      name.value === at &&
      graph.value?.g !== g &&
      (graph.value = { at, g })
    );
  const putInside = (gs: PrGraph[]) =>
    void (
      name.value === at &&
      inside.value?.graphs !== gs &&
      (inside.value = { at, graphs: gs })
    );
  const own = src.value.prs(at, again, put);
  // Set together, so no list is worked out from half of them; what couldn't be read stays as it was, and with none here before,
  // there are none to wait for
  const [g, gs] = await Promise.all([
    own.catch(() => undefined),
    (src.value.prsInside?.(at, again, putInside) ?? Promise.resolve([])).catch(
      () => (inside.value?.at === at ? undefined : [])
    ),
    readTasks(),
  ]);
  batch(() => {
    if (g) {
      put(g);
    }
    if (gs) {
      putInside(gs);
    }
  });
  await own;
}

/** Each project's last sync as the server said it, and the ones syncing now: the PRs tab says when, quietly. */
export const synced = signal<Readonly<Record<string, Synced>>>({});
export const syncing = signal<ReadonlySet<string>>(new Set());
const asked = new Map<string, number>();

/**
 * Syncs a project with its remote, when due (ADR-117): the server fetches it, never two at once, and reads its PRs again, or answers
 * its last sync again while that is under SYNC_EVERY old, but on Read again; then the page reads them and the project when the sync
 * moved any of the remote's branches here, so the change switcher and the PR lists show what landed. The next is due counted from
 * the sync's own time. A failure is said where the time is, once, never as a toast. A snapshot has no remote: Read again reads its
 * PRs again.
 */
export async function sync(at: string, why: Why) {
  const s = src.value;
  if (!at || !syncDue(why, asked.get(at), Date.now())) {
    return;
  }
  if (!s.sync) {
    return why === "asked" ? readPrs(true).catch(() => {}) : undefined;
  }
  asked.set(at, Date.now());
  syncing.value = new Set(syncing.value).add(at);
  // A repo that's slow to answer holds itself alone: the others' PRs are read here meanwhile
  const early = setTimeout(
    () => name.value === at && void readPrs().catch(() => {}),
    3000
  );
  const done = await s
    .sync(at, why === "asked")
    .catch((e: unknown): Synced => ({
      at: new Date().toISOString(),
      remote: true,
      error: e instanceof Error ? e.message : String(e),
    }));
  clearTimeout(early);
  asked.set(at, Date.parse(done.at));
  const still = new Set(syncing.value);
  still.delete(at);
  synced.value = { ...synced.value, [at]: done };
  syncing.value = still;
  if (name.value === at) {
    await Promise.all([
      readPrs().catch(() => {}),
      rereads(done) &&
        s
          .project(at, (p) => name.value === at && (project.value = p), true)
          .catch(() => {}),
    ]);
  }
}

/** Syncs the project open as the app runs (ADR-117): as it opens, every five minutes, and as the window comes back after five or more. */
export function keepSynced() {
  effect(() => {
    const at = name.value;
    untracked(() => void sync(at, "open"));
  });
  setInterval(() => void sync(name.peek(), "tick"), 30_000);
  const front = () =>
    document.visibilityState === "visible" && void sync(name.peek(), "front");
  document.addEventListener("visibilitychange", front);
  addEventListener("focus", front);
}

/** When the project open last synced with its remote, quietly, beside Read again: syncing, a minute ago, or that it couldn't, and why. */
function SyncedLine() {
  // Said again as time passes, so its "ago" keeps up
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const s = synced.value[name.value];
  if (syncing.value.has(name.value)) {
    return <span class="psynced faint">Syncing…</span>;
  }
  if (!s?.remote) {
    return null;
  }
  return s.error ? (
    <span class="psynced faint" title={`Not fetched: ${s.error}`}>
      {s.failed ? `Synced but ${s.failed.join(", ")}` : "Not synced"}
    </span>
  ) : (
    <span
      class="psynced faint"
      title="The remote's branches fetched, and the PRs read again: by itself every five minutes, or by Read again"
    >
      Synced {ago(s.at)}
    </span>
  );
}

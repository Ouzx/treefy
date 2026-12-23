import type { Review } from "@treefy/core";
import { revOf } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Badge } from "../../shared/bits";
import { docView, factsOf } from "../../shared/derive";
import {
  Alert,
  Arrow,
  Book,
  Branch,
  Check,
  ChevronRight,
  Code,
  Commit,
  Diff,
  Info,
  Link,
  PrIcon,
  PullRequest,
  Sparkles,
  Tree,
  Worktree,
} from "../../shared/icons";
import {
  groupOf,
  OVERVIEW,
  rowsOf,
  SECTIONS,
  sortOf,
} from "../../shared/inbox";
import type { Row, Section, Sorted } from "../../shared/inbox";
import { inField, which } from "../../shared/keys";
import { units } from "../../shared/marks";
import { walk } from "../../shared/Modal";
import {
  allPrs,
  filesOf,
  graphOf,
  graphs,
  headsOf,
  prsHere,
  refsOf,
  remotes,
} from "../../shared/prs";
import { pressKey } from "../../shared/Tip";
import { paced, plural } from "../../shared/util";
import {
  changes,
  go,
  initTreefy,
  loadReview,
  marksIn,
  name,
  notes,
  project,
  reviews,
  src,
  toast,
} from "../../store";
import type { About, Lanes, Pr } from "../../types";
import { LaneGraph } from "../prs/Lanes";
import { MiniAtlas } from "../prs/MiniAtlas";
import { isNews, readPrs } from "../prs/Prs";
import { seen, verdicts } from "../review/Verdict";
import { goLink, linked, needLink } from "../settings/LinkedRepos";
import { firstEntry } from "../shell/Shell";
import { Around } from "./Around";
import { EntryRow, InboxRow } from "./InboxRow";
import { MergeOrder } from "./MergeOrder";
import { pageOf, Pager } from "./pager";

/** Initialize treefy now: a note asks your agent to set treefy up here, as the skill says; Overview's health and Diff offer it. */
export function InitNow() {
  return (
    <button
      type="button"
      class="btn small init-now"
      onClick={() =>
        void initTreefy().catch((e: unknown) =>
          toast(
            `The note wasn't saved: ${e instanceof Error ? e.message : String(e)}`
          )
        )
      }
    >
      <Sparkles size={14} /> Initialize treefy now
    </button>
  );
}

/** Each section's name, and what sorts a change into it; the legend says them too (modules/help/Legend.tsx). */
export const SECTION: Record<Section, { title: string; about: string }> = {
  yours: { title: "Your turn", about: "ready, or new since you looked" },
  agent: {
    title: "The agent's turn",
    about: "must-fixes open, or what keeps it from merging",
  },
  merge: {
    title: "Ready to merge",
    about: "reviewed or approved, checks green",
  },
  writing: { title: "In progress", about: "still being written" },
  merged: {
    title: "Merged lately",
    about: "merged; a branch still here offers to clean up",
  },
};

/** A row of the inbox, sorted: its section, why, next action, and the date it sorts by. */
export type Sorting = Row & { sorted: Sorted; date?: string };

/** Every change of a review marked reviewed here: its marks read once per review. */
const all = new WeakMap<Review, string[]>();
function markedAll(entry: string, r: Review) {
  let keys = all.get(r);
  if (!keys) {
    all.set(
      r,
      (keys = units(
        r,
        r.docs.map((d) => docView(r, d))
      ).all)
    );
  }
  const mine = marksIn(entry);
  return keys.length > 0 && keys.every((k) => mine.has(k));
}

/** The inbox's reads of the PRs, as the server tells changes. */
const again = paced(() => void readPrs().catch(() => {}), 3000);

export function Overview() {
  const p = project.value!;
  const cat = p.catalog;
  const facts = useMemo(() => factsOf(cat), [cat]);
  // W and S walk the inbox's rows, then the recent commits and the merge order; D or Enter on one opens it, as its button does; a
  // PR's keys press the focused row's action
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down", "in", "merge", "cleanup", "checkout"]);
      if (!k || inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const row = document.activeElement?.closest<HTMLElement>(
        ".ix-main, .entries .entry, .mo-main"
      );
      if (k === "up" || k === "down") {
        e.preventDefault();
        // A folded section's rows can't take the focus: they're passed over
        walk(
          [
            ...document.querySelectorAll<HTMLElement>(
              ".ix-main, .entries .entry, .mo-main"
            ),
          ].filter((x) => !x.closest("details:not([open])")),
          k === "down"
        );
      } else if (k === "in") {
        e.preventDefault();
        row?.click();
      } else if (pressKey(k, document.activeElement?.closest(".ix-row"))) {
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);

  // The PRs, read once a project; a change the server tells reads them again, as the store reads the reviews again, so each row follows it
  const none = !graphs.value.length;
  useEffect(() => {
    if (none) {
      readPrs().catch(() => {});
    }
  }, [none]);
  const told = changes.value;
  useEffect(() => {
    if (told) {
      again();
    }
  }, [told]);
  // Where the work stands: read with the page, and again as the server tells a change
  const [lanes, setLanes] = useState<Lanes>();
  useEffect(() => {
    const at = name.value;
    const put = (l: Lanes) => name.value === at && setLanes(l);
    src.value.lanes?.(at, put).then(put, () => {});
  }, [name.value, told]);
  // What Overview tells of the repo beyond its tree docs: read with the page, again as the server tells a change or the links change
  const [about, setAbout] = useState<About>();
  const links = linked.value;
  useEffect(() => {
    const at = name.value;
    const put = (a: About) => name.value === at && setAbout(a);
    src.value.about?.(at, put).then(put, () => {});
  }, [name.value, told, links]);
  // The page each list shows: the recent commits', each inbox section's, by its name
  const [pages, setPages] = useState<Record<string, number>>({});
  const turn = (list: string) => (page: number) =>
    setPages((x) => ({ ...x, [list]: page }));
  // A change stops being written a few minutes after its last commit: the inbox looks again every half minute
  const [, setNow] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const now = Date.now();
  // Each change here, and each origin has a PR for, with its PRs in every repo
  const by = prsHere();
  const changed = useMemo(
    () =>
      rowsOf(
        p.entries,
        allPrs.value,
        remotes.value.filter((e) => by.has(e.id))
      ),
    [p.entries, allPrs.value, remotes.value, by]
  );
  const groups = groupOf(
    changed.flatMap((row): Sorting[] => {
      const { entry, prs } = row;
      const id = entry?.id;
      const r = id ? reviews.value.get(id) : undefined;
      const sorted = sortOf(
        {
          kind: entry ? (entry.target.kind as "branch" | "worktree") : "pr",
          prs,
          ...(entry?.date && { date: entry.date }),
          ...(row.dirty && { dirty: true }),
          ...(entry?.stale && { stale: entry.stale }),
          ...(id && {
            rev: r && revOf(r),
            heads: headsOf(r),
            notes: notes.value.filter((n) => n.entry === id),
            seen: seen.value[id],
            verdict: verdicts.value[id],
            marked: !!r && markedAll(id, r),
          }),
          ...(!entry && { news: prs.some(isNews) }),
          into: prs.some((x) => {
            const g = graphOf(x);
            return (
              x.head === g?.base || !!g?.prs.some((q) => q.base === x.head)
            );
          }),
        },
        now
      );
      if (!sorted) {
        return [];
      }
      // The newest of what each of its PRs says
      const last = (of: (x: Pr) => string | undefined) =>
        prs
          .flatMap((x) => of(x) ?? [])
          .sort()
          .at(-1);
      const date =
        sorted.section === "merged"
          ? last((x) => x.closed)
          : (entry?.date ?? last((x) => x.updated) ?? last((x) => x.created));
      return [{ ...row, sorted, ...(date && { date }) }];
    })
  );
  const flowsOf = (row: Row): string[] => {
    const r = row.entry && reviews.value.get(row.entry.id);
    if (r) {
      return r.docs.map((d) => d.title);
    }
    const flows = cat.flows.filter((f) =>
      f.variants.includes(row.entry?.id ?? "")
    );
    return flows.length
      ? flows.map((f) => f.title)
      : [
          ...new Set(
            row.prs.flatMap(filesOf).flatMap((f) => facts.byFile.get(f) ?? [])
          ),
        ];
  };

  const commits = p.entries.filter((e) => e.target.kind === "commit");
  const recent = pageOf(commits, pages.commits ?? 0);
  const paged = new Map(
    groups.map(([s, rows]) => [s, pageOf(rows, pages[s] ?? 0)])
  );
  // Each row on screen has its review read by itself, two at a time, in the order shown: the inbox's pages, then the commits';
  // another page shown reads its rows as it shows them, and the project read again tries a row that failed
  const shown = [
    ...[...paged.values()].flatMap((x) =>
      x.rows.flatMap((r) => r.entry?.id ?? [])
    ),
    ...recent.rows.map((e) => e.id),
  ].join("\n");
  useEffect(() => {
    let alive = true;
    const queue = shown.split("\n").filter(Boolean);
    const worker = async () => {
      while (alive && queue.length) {
        await loadReview(queue.shift()!).catch(() => {});
      }
    };
    void Promise.all([worker(), worker()]);
    return () => {
      alive = false;
    };
  }, [shown, p]);
  // What's next: the first change whose turn is yours, else the first branch or worktree; never a commit already in the integration branch
  const lead =
    groups.find(([s]) => s === "yours")?.[1].find((x) => x.entry)?.entry ??
    firstEntry(p.entries.filter((e) => !e.integrated));
  const latest = lead && reviews.value.get(lead.id);
  const leadPrs = lead && prsHere().get(lead.id);
  const inRepos = about?.repos ? `in ${about.repos} repos` : undefined;
  const empty = SECTIONS.filter((s) => !groups.some(([x]) => x === s));
  return (
    <>
      <section class="hero">
        <div class="hero-in">
          {/* The repo's name, and on its row the change to review next: its PR's number and branch, else its name */}
          <div class="hero-top">
            <h1>{p.name}</h1>
            {lead && (
              <button
                type="button"
                class="btn primary hero-go"
                onClick={() => go({ view: "review", entry: lead.id })}
              >
                <span class="hero-lead">
                  Review{" "}
                  {leadPrs
                    ? `${refsOf(leadPrs)} ${leadPrs[0]!.head}`
                    : lead.label}
                </span>{" "}
                <Arrow size={15} />
              </button>
            )}
          </div>
          <div class="sub">
            <span>
              <Branch size={15} />
              <span class="mono" style={{ fontSize: "var(--text-md)" }}>
                {p.head.branch ?? "detached"}
              </span>
              <span class="mono faint" style={{ fontSize: "var(--text-md)" }}>
                {p.head.rev.slice(0, 7)}
              </span>
              {p.head.dirty && <Badge tone="amber">uncommitted changes</Badge>}
            </span>
            {/* The repos its docs link into that aren't linked: their number, a press from Settings' list */}
            {needLink.value.length > 0 && (
              <button
                type="button"
                class="lk-ov"
                onClick={() => goLink()}
                title="Link them in Settings › Linked repos, so their links open"
              >
                <Link size={15} />
                {plural(needLink.value.length, "repo")} to link
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      </section>
      <div class="page">
        {/* The repo in numbers, one slim band: the docs' cluster, then the repo's, git's and GitHub's from the server alone (ADR-122) */}
        <div class="card band">
          <div class="band-group">
            <Stat
              k="Tree docs"
              icon={<Book size={BIG} />}
              v={cat.flows.length}
              title={
                facts.rooted
                  ? `${facts.reached} reached from the root`
                  : undefined
              }
            />
            <Stat k="Nodes" icon={<Tree size={BIG} />} v={facts.nodes} />
            <Stat
              k="References"
              icon={<Code size={BIG} />}
              v={facts.refs}
              title={`in ${plural(facts.files, "file")}`}
            />
          </div>
          <div class="band-group">
            <Stat
              k="Open changes"
              icon={<Diff size={BIG} />}
              v={p.entries.length - commits.length}
              title={
                commits.length
                  ? `and ${plural(commits.length, "recent commit")}`
                  : undefined
              }
            />
            {src.value.about && (
              <>
                <Stat
                  k="Commits"
                  icon={<Commit size={BIG} />}
                  v={about?.commits}
                  title={about && `on ${about.base}`}
                />
                <Stat
                  k="Pull requests"
                  icon={<PullRequest size={BIG} />}
                  v={
                    about &&
                    (about.prs ? (
                      <span class="band-prs">
                        {(["open", "merged", "closed"] as const).map((s) => (
                          <span
                            key={s}
                            class="ix-state"
                            data-pr={s}
                            title={`${about.prs![s].toLocaleString()} ${s}`}
                          >
                            <PrIcon state={s} size={13} />
                            {about.prs![s].toLocaleString()}
                          </span>
                        ))}
                      </span>
                    ) : (
                      "—"
                    ))
                  }
                  title={
                    about && !about.prs
                      ? "gh can't read its PRs: no GitHub remote, or gh not installed or signed out"
                      : inRepos
                  }
                />
                <Stat
                  k="Branches"
                  icon={<Branch size={BIG} />}
                  v={about?.branches}
                  title={inRepos}
                />
                <Stat
                  k="Worktrees"
                  icon={<Worktree size={BIG} />}
                  v={about?.worktrees}
                  title={inRepos}
                />
              </>
            )}
          </div>
        </div>
        <div class="grid-2">
          <div class="stack">
            <div>
              <div class="section-head">
                <h2>What's next</h2>
                <span class="aside ix-aside">
                  every PR, then each branch and worktree with none, by whose
                  move it waits on
                </span>
              </div>
              <div class="ix">
                {/* The sections waiting on someone, then where work stands, then merged lately (OVERVIEW) */}
                {OVERVIEW.map((s) => {
                  if (s === "lanes") {
                    return lanes ? (
                      <LaneGraph
                        key="lanes"
                        data={lanes}
                        dirty={
                          new Set(
                            p.entries.flatMap((e) =>
                              e.target.kind === "worktree"
                                ? [e.target.path]
                                : []
                            )
                          )
                        }
                        sorted={
                          new Map(
                            groups.flatMap(([, rows]) =>
                              rows.map((x) => [x.id, x.sorted])
                            )
                          )
                        }
                        wip={p.head.dirty && p.head.branch === lanes.base}
                      />
                    ) : null;
                  }
                  const rows = groups.find(([x]) => x === s)?.[1];
                  const at = paged.get(s);
                  return rows && at ? (
                    <details key={s} class={`card ix-sec ${s}`} open>
                      <summary class="ix-head">
                        <span class="ix-dot" />
                        <b>{SECTION[s].title}</b>
                        <span key={rows.length} class="ix-count num">
                          {rows.length}
                        </span>
                        <span class="ix-about">{SECTION[s].about}</span>
                        <ChevronRight size={14} class="ix-chev" />
                      </summary>
                      <div class="ix-rows">
                        {at.rows.map((row, i) => (
                          <InboxRow
                            key={`${s}:${row.id}`}
                            row={row}
                            i={i}
                            flows={flowsOf(row)}
                          />
                        ))}
                      </div>
                      <Pager at={at} total={rows.length} go={turn(s)} />
                    </details>
                  ) : null;
                })}
                {!groups.length && (
                  <div class="card muted ix-quiet">
                    Nothing waits on anyone: no branch, worktree or PR has work
                    of its own.
                  </div>
                )}
                {groups.length > 0 && empty.length > 0 && (
                  <p class="ix-none">
                    Empty now:
                    {empty.map((s) => (
                      <span key={s} class={`ix-gone ${s}`}>
                        <span class="ix-dot" /> {SECTION[s].title}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </div>
            {commits.length > 0 && (
              <div>
                <div class="section-head">
                  <h2>Recent commits</h2>
                  <span class="aside">on {p.head.branch ?? "HEAD"}</span>
                </div>
                <div class="card entries">
                  {recent.rows.map((e, i) => (
                    <EntryRow key={e.id} e={e} i={i} />
                  ))}
                  <Pager
                    at={recent}
                    total={commits.length}
                    go={turn("commits")}
                  />
                </div>
              </div>
            )}
          </div>
          <div class="stack">
            <MergeOrder />
            <div class="card">
              <div class="card-pad" style={{ paddingBottom: "6px" }}>
                <h3>Health</h3>
              </div>
              <div class="card-pad health" style={{ paddingTop: 0 }}>
                <Health
                  ok={facts.rooted}
                  title={facts.rooted ? "Root tree" : "No root tree"}
                >
                  {facts.rooted ? (
                    `${(cat.roots?.length ?? 0) > 1 ? `The root trees of ${cat.roots!.length} repos reach` : `${cat.root} reaches`} ${facts.reached} of ${plural(cat.flows.length, "tree doc")}.`
                  ) : (
                    <>
                      Add docs/index.md that attaches every flow, so reach can
                      be checked; or have your agent set treefy up here.
                      <InitNow />
                    </>
                  )}
                </Health>
                {facts.rooted && (
                  <Health
                    ok={!facts.loose.length}
                    title={
                      facts.loose.length
                        ? `${plural(facts.loose.length, "doc")} the root can't reach`
                        : "Every doc is reachable"
                    }
                  >
                    {facts.loose.length
                      ? facts.loose.map((f) => f.path).join(", ")
                      : "Every tree doc hangs under the root tree."}
                  </Health>
                )}
                <Health
                  ok={!facts.overlaps.length}
                  warn
                  title={
                    facts.overlaps.length
                      ? `${plural(facts.overlaps.length, "flow")} changed in more than one place`
                      : "No overlapping changes"
                  }
                >
                  {facts.overlaps.length
                    ? facts.overlaps
                        .map((f) => `${f.path} (${f.variants.length})`)
                        .join(", ")
                    : "No two branches or worktrees change the same tree doc."}
                </Health>
              </div>
            </div>
            <div class="card" style={{ overflow: "hidden" }}>
              <div
                class="card-pad"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  paddingBottom: "0",
                }}
              >
                <h3>Atlas</h3>
                <span class="faint" style={{ fontSize: "var(--text-sm)" }}>
                  {latest ? `lit by ${lead?.label}` : ""}
                </span>
                <button
                  type="button"
                  class="btn ghost small"
                  style={{ marginLeft: "auto" }}
                  onClick={() => go({ view: "docs", entry: lead?.id })}
                >
                  Open <Arrow size={14} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => go({ view: "docs", entry: lead?.id })}
                style={{
                  border: 0,
                  background: "none",
                  padding: "8px 8px 12px",
                  width: "100%",
                  cursor: "pointer",
                }}
                aria-label="Open the atlas"
              >
                <MiniAtlas cat={cat} review={latest} />
              </button>
            </div>
            {about && <Around about={about} />}
          </div>
        </div>
      </div>
    </>
  );
}

/** The size of a number's icon in the band, behind it in its cell's corner. */
const BIG = 48;

/** A number of the band under its word, its icon behind it, what more there is to say in its title; a skeleton while it's read. */
const Stat = ({
  k,
  icon,
  v,
  title,
}: {
  k: string;
  icon: ComponentChildren;
  v?: ComponentChildren;
  title?: string;
}) => (
  <div class="stat" title={title}>
    <span class="stat-ico">{icon}</span>
    <div class="k">{k}</div>
    <div class="v">
      {v === undefined ? (
        <span class="skel" />
      ) : (
        <span key={typeof v === "number" ? v : undefined} class="stat-v">
          {typeof v === "number" ? v.toLocaleString() : v}
        </span>
      )}
    </div>
  </div>
);

function Health({
  ok,
  warn,
  title,
  children,
}: {
  ok: boolean;
  warn?: boolean;
  title: string;
  children: ComponentChildren;
}) {
  return (
    <div class="hrow">
      <span
        style={{
          color: ok ? "var(--green)" : warn ? "var(--amber)" : "var(--red)",
          marginTop: "2px",
        }}
      >
        {ok ? (
          <Check size={16} />
        ) : warn ? (
          <Info size={16} />
        ) : (
          <Alert size={16} />
        )}
      </span>
      <div class="t">
        <b>{title}</b>
        <p>{children}</p>
      </div>
    </div>
  );
}

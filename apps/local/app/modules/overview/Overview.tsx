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
  Info,
  Link,
  Orbit,
  Sparkles,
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
import { headOf, titleOf } from "../../shared/prs";
import { pressKey } from "../../shared/Tip";
import { plural } from "../../shared/util";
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
import type { Lanes } from "../../types";
import { LaneGraph } from "../prs/Lanes";
import { MiniAtlas } from "../prs/MiniAtlas";
import { graph, isNews, readPrs } from "../prs/Prs";
import { seen, verdicts } from "../review/Verdict";
import { goLink, needLink } from "../settings/LinkedRepos";
import { firstEntry, prsHere } from "../shell/Shell";
import { EntryRow, InboxRow } from "./InboxRow";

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

// The inbox's last read of the PRs, and the one waiting its turn
const PASS = 3000;
let lastPass = 0;
let queued: ReturnType<typeof setTimeout> | undefined;

export function Overview() {
  const p = project.value!;
  const cat = p.catalog;
  const facts = useMemo(() => factsOf(cat), [cat]);
  // W and S walk the inbox's rows, then the recent commits; D or Enter on one opens it, as its button does; a PR's keys press the
  // focused row's action
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down", "in", "merge", "cleanup", "checkout"]);
      if (!k || inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const row = document.activeElement?.closest<HTMLElement>(
        ".ix-main, .entries .entry"
      );
      if (k === "up" || k === "down") {
        e.preventDefault();
        // A folded section's rows can't take the focus: they're passed over
        walk(
          [
            ...document.querySelectorAll<HTMLElement>(
              ".ix-main, .entries .entry"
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

  // Read each change's review in the background, a few at a time, to fill in its numbers
  useEffect(() => {
    let alive = true;
    const queue = p.entries.slice(0, 16);
    const worker = async () => {
      while (alive && queue.length) {
        await loadReview(queue.shift()!.id).catch(() => {});
      }
    };
    void Promise.all([worker(), worker()]);
    return () => {
      alive = false;
    };
  }, [p]);

  // The PRs, read once a project; a change the server tells reads them again, as the store reads the reviews again, so each row follows it
  const g = graph.value?.at === name.value ? graph.value.g : undefined;
  useEffect(() => {
    if (!g) {
      readPrs().catch(() => {});
    }
  }, [g]);
  const told = changes.value;
  useEffect(() => {
    if (!told) {
      return;
    }
    // At most a pass every few seconds: an agent writing fast tells a change a second
    const pass = () => {
      lastPass = Date.now();
      queued = undefined;
      readPrs().catch(() => {});
    };
    const wait = PASS - (Date.now() - lastPass);
    if (wait <= 0) {
      pass();
    } else {
      queued ??= setTimeout(pass, wait);
    }
  }, [told]);
  // Where the work stands: read with the page, and again as the server tells a change
  const [lanes, setLanes] = useState<Lanes>();
  useEffect(() => {
    const at = name.value;
    const put = (l: Lanes) => name.value === at && setLanes(l);
    src.value.lanes?.(at, put).then(put, () => {});
  }, [name.value, told]);
  // A change stops being written a few minutes after its last commit: the inbox looks again every half minute
  const [, setNow] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const now = Date.now();
  const groups = groupOf(
    rowsOf(p.entries, g?.prs ?? []).flatMap((row): Sorting[] => {
      const id = row.entry?.id;
      const r = id ? reviews.value.get(id) : undefined;
      const sorted = sortOf(
        {
          kind: row.entry
            ? (row.entry.target.kind as "branch" | "worktree")
            : "pr",
          ...(row.pr && { pr: row.pr }),
          ...(row.entry?.date && { date: row.entry.date }),
          ...(row.dirty && { dirty: true }),
          ...(row.entry?.stale && { stale: row.entry.stale }),
          ...(id && {
            rev: r && revOf(r),
            head: headOf(r),
            notes: notes.value.filter((n) => n.entry === id),
            seen: seen.value[id],
            verdict: verdicts.value[id],
            marked: !!r && markedAll(id, r),
          }),
          ...(!row.entry && g && row.pr && { news: isNews(g, row.pr) }),
          ...(g &&
            row.pr &&
            (row.pr.head === g.base ||
              g.prs.some((q) => q.base === row.pr!.head)) && { into: true }),
        },
        now
      );
      if (!sorted) {
        return [];
      }
      const date =
        sorted.section === "merged"
          ? row.pr?.closed
          : (row.entry?.date ?? row.pr?.updated ?? row.pr?.created);
      return [{ ...row, sorted, ...(date && { date }) }];
    })
  );
  const flowsOf = (row: Row): string[] => {
    const r = row.entry && reviews.value.get(row.entry.id);
    if (r) {
      return r.docs.map((d) => d.title);
    }
    if (row.entry) {
      return cat.flows
        .filter((f) => f.variants.includes(row.entry!.id))
        .map((f) => f.title);
    }
    return [
      ...new Set(
        (row.pr?.files ?? []).flatMap((f) => facts.byFile.get(f) ?? [])
      ),
    ];
  };

  const commits = p.entries.filter((e) => e.target.kind === "commit");
  // What's next: the first change whose turn is yours, else the first branch or worktree; never a commit already in the integration branch
  const lead =
    groups.find(([s]) => s === "yours")?.[1].find((x) => x.entry)?.entry ??
    firstEntry(p.entries.filter((e) => !e.integrated));
  const latest = lead && reviews.value.get(lead.id);
  const empty = SECTIONS.filter((s) => !groups.some(([x]) => x === s));
  return (
    <>
      <section class="hero">
        <div class="hero-in">
          <div style={{ minWidth: 0 }}>
            <h1>{p.name}</h1>
            <div class="sub">
              <span>
                <Branch size={15} />
                <span class="mono" style={{ fontSize: "var(--text-md)" }}>
                  {p.head.branch ?? "detached"}
                </span>
                <span class="mono faint" style={{ fontSize: "var(--text-md)" }}>
                  {p.head.rev.slice(0, 7)}
                </span>
                {p.head.dirty && (
                  <Badge tone="amber">uncommitted changes</Badge>
                )}
              </span>
              <span>
                <Book size={15} /> root{" "}
                {cat.root ? (
                  <span class="mono" style={{ fontSize: "var(--text-md)" }}>
                    {cat.root}
                  </span>
                ) : (
                  <Badge tone="amber">none</Badge>
                )}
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
          <div class="actions">
            <button
              type="button"
              class="btn"
              onClick={() => go({ view: "docs", entry: lead?.id })}
            >
              <Orbit size={15} /> Open the atlas
            </button>
            {lead && (
              <button
                type="button"
                class="btn primary"
                onClick={() => go({ view: "review", entry: lead.id })}
              >
                <span class="hero-lead">
                  Review {titleOf(lead, prsHere().get(lead.id)).title}
                </span>{" "}
                <Arrow size={15} />
              </button>
            )}
          </div>
        </div>
      </section>
      <div class="page">
        <div class="card stats" style={{ marginBottom: "28px" }}>
          <Stat
            k="Tree docs"
            v={cat.flows.length}
            sub={facts.rooted ? `${facts.reached} reached` : undefined}
          />
          <Stat k="Nodes" v={facts.nodes} />
          <Stat
            k="Code references"
            v={facts.refs}
            sub={`${facts.files} files`}
          />
          <Stat
            k="Open changes"
            v={p.entries.length - commits.length}
            sub={commits.length ? `+ ${commits.length} commits` : undefined}
          />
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
                  return rows ? (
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
                        {rows.map((row, i) => (
                          <InboxRow
                            key={`${s}:${row.id}`}
                            row={row}
                            i={i}
                            g={g}
                            flows={flowsOf(row)}
                          />
                        ))}
                      </div>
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
                  {commits.map((e) => (
                    <EntryRow key={e.id} e={e} />
                  ))}
                </div>
              </div>
            )}
          </div>
          <div class="stack">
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
          </div>
        </div>
      </div>
    </>
  );
}

const Stat = ({ k, v, sub }: { k: string; v: number; sub?: string }) => (
  <div class="stat">
    <div class="k">{k}</div>
    <div class="v">
      {v.toLocaleString()}
      {sub && <small>{sub}</small>}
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

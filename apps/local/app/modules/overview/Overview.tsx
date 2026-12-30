import { factsOf } from "@treefy/core";
import type { Catalog, Facts } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useState } from "preact/hooks";

import { Count } from "../../shared/Count";
import {
  Arrow,
  Book,
  Branch,
  ChevronRight,
  Code,
  Commit,
  Diff,
  PrIcon,
  Tree,
  Worktree,
} from "../../shared/icons";
import { groupOf, OVERVIEW, rowsOf, SECTIONS } from "../../shared/inbox";
import type { Row, Section } from "../../shared/inbox";
import { inField, which } from "../../shared/keys";
import { walk } from "../../shared/Modal";
import { fileNamed, readFiles } from "../../shared/named";
import { allPrs, filesOf, graphs, prsHere, remotes } from "../../shared/prs";
import { SideLine } from "../../shared/SideLine";
import { pressKey } from "../../shared/Tip";
import { paced, plural } from "../../shared/util";
import {
  changes,
  go,
  loadReview,
  name,
  project,
  reviews,
  src,
} from "../../store";
import type { About, Entry, Lanes } from "../../types";
import { TourOffer } from "../help/Tour";
import { readPrs } from "../prs/Prs";
import { linked } from "../settings/LinkedRepos";
import { firstEntry } from "../shell/Shell";
import { Around } from "./Around";
import { Health } from "./Health";
import { Hero } from "./Hero";
import { CommitRow, InboxRow } from "./InboxRow";
import { LaneGraph } from "./Lanes";
import { lightAt } from "./light";
import { MergeOrder, ordered } from "./MergeOrder";
import { MiniAtlas } from "./MiniAtlas";
import { pageOf, Pager } from "./pager";
import { SECTION } from "./sections";
import { Shares, sharing, toldOf } from "./Shares";
import type { Told } from "./Shares";
import { sharesHere, sharesOf } from "./split";
import type { Share } from "./split";
import { sorting } from "./turns";

/** The inbox's reads of the PRs, as the server tells changes. */
const again = paced(() => void readPrs().catch(() => {}), 3000);

/** Where W and S go: the changes, the commits and the merge order, down each in turn. */
const ROWS = ".ix-main, .mo-main";

/** The docs in numbers, read once as they are: it goes over every node of every doc, a file looked up for each code place. */
const read = new WeakMap<Catalog, Facts>();

/** What the server alone tells of a project, as it last did: the page opens again with it, and nothing on it moves for it. */
const told = new Map<string, { lanes?: Lanes; about?: About }>();

/** Reads something the server keeps for the project open, again as `after` says something moved. */
function useTold<K extends "lanes" | "about">(
  what: K,
  after: readonly unknown[]
): { lanes?: Lanes; about?: About }[K] {
  const at = name.value;
  const [, came] = useState(0);
  useEffect(() => {
    const put = (x: Lanes | About) => {
      told.set(at, { ...told.get(at), [what]: x });
      came((n) => n + 1);
    };
    const ask = src.value[what] as
      | ((
          name: string,
          fresh: (x: Lanes | About) => void
        ) => Promise<Lanes | About>)
      | undefined;
    ask?.(at, put).then(put, () => {});
  }, [at, ...after]);
  return told.get(at)?.[what];
}

/**
 * The project at a look: its name and what its base saw, the change to review next, and its numbers; then every branch, worktree and PR
 * by whose move it is, where each stands against the base, and the recent commits; beside them the order to merge the PRs in, how the
 * docs stand, their map, and the repos and people around. What's named opens over the page. Its motion plays as things come, change or
 * meet the pointer, and at rest nothing moves.
 */
export function Overview() {
  const p = project.value!;
  const cat = p.catalog;
  // W and S walk the rows; D or Enter on one opens it, as its button does; a PR's keys press the focused row's action. Listened for
  // before the paint, as a dialog's keys are: one pressed as the page shows is never lost
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down", "in", "merge", "cleanup", "checkout"]);
      if (!k || inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      if (k === "up" || k === "down") {
        e.preventDefault();
        // A folded section's rows can't take the focus: they're passed over
        walk(
          [...document.querySelectorAll<HTMLElement>(ROWS)].filter(
            (x) => !x.closest("details:not([open])")
          ),
          k === "down"
        );
      } else if (k === "in") {
        e.preventDefault();
        document.activeElement?.closest<HTMLElement>(ROWS)?.click();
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
  const moved = changes.value;
  useEffect(() => {
    if (moved) {
      again();
    }
  }, [moved]);
  const lanes = useTold("lanes", [moved]);
  const about = useTold("about", [moved, linked.value]);
  // The rows first: what counts the docs and draws their map waits for them to show, and for the repo's files, which Files and a
  // reference open at once with too
  const [late, setLate] = useState(read.has(cat));
  useEffect(() => {
    let alive = true;
    void readFiles().then(() =>
      setTimeout(() => {
        if (alive) {
          setLate(true);
        }
      }, 0)
    );
    return () => void (alive = false);
  }, [p]);
  const facts = useMemo(() => {
    if (late && !read.has(cat)) {
      read.set(cat, factsOf(cat, fileNamed));
    }
    return read.get(cat);
  }, [cat, late]);
  // The page each list shows: the recent commits', each section's, by its name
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
    changed.flatMap((row) => sorting(row, reviews.value, now) ?? [])
  );
  // The flows a change touches: by its review once it's read, else the docs its branch writes, else the ones that name its PRs' files
  const flowsOf = (row: Row): { path: string; title: string }[] => {
    const r = row.entry && reviews.value.get(row.entry.id);
    if (r) {
      return r.docs;
    }
    const own = cat.flows.filter((f) =>
      f.variants.includes(row.entry?.id ?? "")
    );
    const named = new Set(
      row.prs.flatMap(filesOf).flatMap((f) => facts?.byFile.get(f) ?? [])
    );
    return own.length ? own : cat.flows.filter((f) => named.has(f.title));
  };

  const commits = p.entries.filter((e) => e.target.kind === "commit");
  const recent = pageOf(commits, pages.commits ?? 0);
  const paged = new Map(
    groups.map(([s, rows]) => [s, { rows, at: pageOf(rows, pages[s] ?? 0) }])
  );
  // Each row on screen has its review read by itself, two at a time, in the order shown: the inbox's pages, then the commits';
  // another page shown reads its rows as it shows them, and the project read again tries a row that failed
  const shown = [
    ...[...paged.values()].flatMap(({ at }) =>
      at.rows.flatMap((r) => r.entry?.id ?? [])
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
  // What's next: the first change whose turn is yours, else the first branch or worktree; never a commit already in the base
  const lead =
    groups.find(([s]) => s === "yours")?.[1].find((x) => x.entry)?.entry ??
    firstEntry(p.entries.filter((e) => !e.integrated));
  const empty = SECTIONS.filter((s) => !paged.has(s));
  const section = (s: Section) => {
    const list = paged.get(s);
    return (
      list && (
        <Part key={s} name={s} count={list.rows.length}>
          {list.at.rows.map((row, i) => (
            <InboxRow key={row.id} row={row} i={i} flows={flowsOf(row)} />
          ))}
          <Pager at={list.at} total={list.rows.length} go={turn(s)} />
        </Part>
      )
    );
  };
  return (
    <div
      class="overview"
      onPointerMove={(e) => {
        const card = (e.target as Element).closest<HTMLElement>(".card");
        if (card) {
          lightAt(card, e);
        }
      }}
    >
      <Hero lead={lead} about={about} />
      <div class="page">
        <Band
          cat={cat}
          facts={facts}
          open={p.entries.filter((e) => e.target.kind !== "commit")}
          about={about}
        />
        <div class="grid-2">
          <div class="ov-main">
            <section class="ix">
              <div class="ov-title">
                <h2>What's next</h2>
                <span class="ov-aside">
                  every PR, then each branch and worktree with none, by whose
                  move it waits on
                </span>
                <TourOffer />
              </div>
              {/* The sections waiting on someone, then where work stands, then merged lately */}
              {OVERVIEW.map((s) =>
                s === "lanes"
                  ? lanes && (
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
                    )
                  : section(s)
              )}
              {!groups.length && (
                <p class="card ix-quiet faint">
                  Nothing waits on anyone: no branch, worktree or PR has work of
                  its own.
                </p>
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
            </section>
            {commits.length > 0 && (
              <section class="recent">
                <div class="ov-title">
                  <h2>Recent commits</h2>
                  <span class="ov-aside">on {p.head.branch ?? "HEAD"}</span>
                </div>
                <div class="card ix-rows">
                  {recent.rows.map((e, i) => (
                    <CommitRow key={e.id} e={e} i={i} />
                  ))}
                  <Pager
                    at={recent}
                    total={commits.length}
                    go={turn("commits")}
                  />
                </div>
              </section>
            )}
          </div>
          <SideLine name="overview" keys />
          <div class="ov-side">
            {ordered() && <MergeOrder />}
            <Health cat={cat} facts={facts} />
            {cat.flows.length > 0 && (
              <section class="card ma" aria-label="The atlas">
                <div class="ov-head">
                  <h3>Atlas</h3>
                  {lead && reviews.value.has(lead.id) && (
                    <span class="faint" title={lead.label}>
                      lit by {lead.label}
                    </span>
                  )}
                  <button
                    type="button"
                    class="btn ghost small"
                    onClick={() => go({ view: "docs", entry: lead?.id })}
                  >
                    Open <Arrow size={14} />
                  </button>
                </div>
                {late ? (
                  <MiniAtlas
                    key={p.name}
                    cat={cat}
                    review={lead && reviews.value.get(lead.id)}
                  />
                ) : (
                  <div class="mini-atlas" aria-busy="true" />
                )}
              </section>
            )}
            {about && <Around about={about} />}
          </div>
        </div>
      </div>
      <Shares />
    </div>
  );
}

/** A section of the list: its title, how many it holds, what sorts a change into it, its rows; folded on its header. */
const Part = ({
  name: s,
  count,
  children,
}: {
  name: Section;
  count: number;
  children: ComponentChildren;
}) => (
  <details class={`card ix-sec ${s}`} open>
    <summary class="ix-head">
      {/* It beats as the section comes and as its count changes, then holds still */}
      <span key={count} class="ix-dot" />
      <h3>{SECTION[s].title}</h3>
      <span key={`n${count}`} class="ix-count num">
        {count}
      </span>
      <span class="ix-about">{SECTION[s].about}</span>
      <ChevronRight size={14} class="ix-chev" />
    </summary>
    <div class="ix-rows">{children}</div>
  </details>
);

/** The size of a number's icon in the band, as tall as its figures and their room. */
const ICON = 20;

/**
 * The project in numbers, one slim band: the docs' cluster, then the repo's; git's and GitHub's from the server alone (ADR-122). In a
 * workspace each is all its repos', and shows what each of them has of it (Shares.tsx).
 */
function Band({
  cat,
  facts,
  open,
  about,
}: {
  cat: Catalog;
  facts?: Facts;
  open: Entry[];
  about?: About;
}) {
  const { prs, repos } = about ?? {};
  const here = useMemo(
    () =>
      repos &&
      sharesHere(
        repos.map((r) => r.repo),
        cat,
        open,
        facts?.byDoc
      ),
    [repos, cat, open, facts]
  );
  const twice =
    !!here && here.changes.reduce((n, s) => n + s.n, 0) > open.length;
  return (
    <div class="card band">
      <div class="band-group">
        <Stat
          k="Tree docs"
          icon={<Book size={ICON} />}
          n={cat.flows.length}
          title={facts?.rooted ? `${facts.reached} reached from the root` : ""}
          shares={here?.docs}
        />
        <Stat
          k="Nodes"
          icon={<Tree size={ICON} />}
          n={facts?.nodes}
          shares={here?.nodes}
        />
        <Stat
          k="References"
          icon={<Code size={ICON} />}
          n={facts?.refs}
          title={facts && `in ${plural(facts.files, "file")}`}
          shares={here?.refs}
        />
      </div>
      <div class="band-group">
        <Stat
          k="Open changes"
          icon={<Diff size={ICON} />}
          n={open.length}
          title={twice ? "One in several repos counts in each" : ""}
          shares={here?.changes}
        />
        {src.value.about && (
          <>
            <Stat
              k="Commits"
              icon={<Commit size={ICON} />}
              n={about?.commits}
              title={
                about && (repos ? "on each repo's base" : `on ${about.base}`)
              }
              shares={repos && sharesOf(repos, (r) => r.commits)}
            />
            <Stat
              k="Pull requests"
              title={
                about && !prs
                  ? "gh can't read its PRs: no GitHub remote, or gh not installed or signed out"
                  : ""
              }
            >
              {prs
                ? (["open", "merged", "closed"] as const).map((s) => (
                    <Figure
                      key={s}
                      icon={<PrIcon state={s} size={ICON} />}
                      pr={s}
                      title={`${prs[s].toLocaleString()} ${s}`}
                      told={
                        repos &&
                        toldOf(
                          `Pull requests ${s}`,
                          prs[s],
                          sharesOf(repos, (r) => r.prs?.[s])
                        )
                      }
                    >
                      <Count of={s} n={prs[s]} />
                    </Figure>
                  ))
                : about && "—"}
            </Stat>
            <Stat
              k="Branches"
              icon={<Branch size={ICON} />}
              n={about?.branches}
              shares={repos && sharesOf(repos, (r) => r.branches)}
            />
            <Stat
              k="Worktrees"
              icon={<Worktree size={ICON} />}
              n={about?.worktrees}
              shares={repos && sharesOf(repos, (r) => r.worktrees)}
            />
          </>
        )}
      </div>
    </div>
  );
}

/** One figure of the band, its icon at its left; a PR's in its state's color. */
const Figure = ({
  icon,
  pr,
  title,
  told,
  children,
}: {
  icon: ComponentChildren;
  pr?: string;
  title?: string;
  told?: Told;
  children: ComponentChildren;
}) => (
  <span
    class="fig"
    data-pr={pr}
    title={told ? undefined : title}
    {...(told && sharing(told))}
  >
    <span class="fig-ico">{icon}</span>
    {children}
  </span>
);

/**
 * A number of the band under its word, what more there is to say in its title, or under each repo's share of it where it has them; a
 * skeleton while it's read. The PRs' cell has three.
 */
const Stat = ({
  k,
  icon,
  n,
  title,
  shares,
  children = n !== undefined && <Count of={k} n={n} />,
}: {
  k: string;
  icon?: ComponentChildren;
  n?: number;
  title?: string;
  shares?: Share[];
  children?: ComponentChildren;
}) => {
  const said = children || <span class="skel" />;
  const told = shares && n !== undefined;
  return (
    <div
      class="stat"
      title={told ? undefined : title || undefined}
      {...(told && sharing(toldOf(k, n, shares, title)))}
    >
      <div class="k">{k}</div>
      <div class="v">{icon ? <Figure icon={icon}>{said}</Figure> : said}</div>
    </div>
  );
};

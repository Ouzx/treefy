import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useState } from "preact/hooks";

import { Check, ChevronRight, Info, Sparkles } from "../../shared/icons";
import { groupOf, rowsOf } from "../../shared/inbox";
import type { Section } from "../../shared/inbox";
import { inField, which } from "../../shared/keys";
import { walk } from "../../shared/Modal";
import { peek, readFiles } from "../../shared/named";
import { allPrs, graphs, prsHere, remotes } from "../../shared/prs";
import { SideLine } from "../../shared/SideLine";
import { pressKey } from "../../shared/Tip";
import { paced, plural } from "../../shared/util";
import { changes, loadReview, project, reviews, SETUP_ASK } from "../../store";
import { TourOffer } from "../help/Tour";
import { readPrs } from "../prs/Prs";
import { AskButton } from "../session/Ask";
import { CommitRow, InboxRow } from "./InboxRow";
import { MergeOrder, ordered } from "./MergeOrder";
import { pageOf, Pager } from "./pager";
import { sorting } from "./turns";

/** Your agent asked to set treefy up here, as the skill says. */
const InitNow = () => (
  <AskButton
    ask={SETUP_ASK}
    cls="btn small init-now"
    icon={<Sparkles size={14} />}
  >
    Initialize treefy now
  </AskButton>
);

/** Each section's name, and what sorts a change into it, which the legend says (modules/help/Legend.tsx). */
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

/** The inbox's reads of the PRs, as the server tells changes. */
const again = paced(() => void readPrs().catch(() => {}), 3000);

/** Where W and S go: the changes, the commits and the merge order, down each in turn. */
const ROWS = ".ix-main, .mo-main";

/**
 * What waits on you: every branch, worktree and PR by whose move it is, then the recent commits; beside them the order to merge the
 * PRs in. The docs' health is one line at its foot, since keeping it is your agent's.
 */
export function Overview() {
  const p = project.value!;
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
  // The repo's files, ahead of the first look at Files or a reference, which open at once with them
  useEffect(() => void readFiles(), [p]);
  const told = changes.value;
  useEffect(() => {
    if (told) {
      again();
    }
  }, [told]);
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

  const commits = p.entries.filter((e) => e.target.kind === "commit");
  const recent = pageOf(commits, pages.commits ?? 0);
  const paged = groups.map(
    ([s, rows]) => [s, rows, pageOf(rows, pages[s] ?? 0)] as const
  );
  // Each row on screen has its review read by itself, two at a time, in the order shown: the inbox's pages, then the commits';
  // another page shown reads its rows as it shows them, and the project read again tries a row that failed
  const shown = [
    ...paged.flatMap(([, , at]) => at.rows.flatMap((r) => r.entry?.id ?? [])),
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
  const order = ordered();
  return (
    <div class={`page ${order ? "" : "solo"}`}>
      <div class="grid-2">
        <section class="ix">
          <div class="ix-top">
            <h1>What's next</h1>
            <TourOffer />
          </div>
          {paged.map(([s, rows, at]) => (
            <Part key={s} name={s} title={SECTION[s].title} count={rows.length}>
              {at.rows.map((row, i) => (
                <InboxRow key={row.id} row={row} i={i} />
              ))}
              <Pager at={at} total={rows.length} go={turn(s)} />
            </Part>
          ))}
          {!groups.length && (
            <p class="faint">
              Nothing waits on anyone: no branch, worktree or PR has work of its
              own.
            </p>
          )}
          {/* What's in already, folded while something waits on you */}
          {commits.length > 0 && (
            <Part name="recent" title="Recent commits" open={!groups.length}>
              {recent.rows.map((e, i) => (
                <CommitRow key={e.id} e={e} i={i} />
              ))}
              <Pager at={recent} total={commits.length} go={turn("commits")} />
            </Part>
          )}
        </section>
        {order && <SideLine name="overview" keys />}
        {order && <MergeOrder />}
      </div>
      <Health />
    </div>
  );
}

/** A section of the list: its title, how many it holds, its rows; folded on its header. */
const Part = ({
  name,
  title,
  count,
  open = true,
  children,
}: {
  name: Section | "recent";
  title: string;
  count?: number;
  open?: boolean;
  children: ComponentChildren;
}) => (
  <details class={`card ix-sec ${name}`} open={open}>
    <summary class="ix-head">
      <span class="ix-dot" />
      <h2>{title}</h2>
      {count !== undefined && (
        <span key={count} class="ix-count num">
          {count}
        </span>
      )}
      <ChevronRight size={14} class="ix-chev" />
    </summary>
    <div class="ix-rows">{children}</div>
  </details>
);

/**
 * Whether the root tree reaches every doc, in a line at the page's foot, and the ones two changes write: pressed, the docs it's about,
 * each opening in place. What a doc names that isn't there is your agent's, by `treefy health`. With no docs, it can be asked for some.
 */
function Health() {
  const cat = project.value!.catalog;
  if (!cat.roots?.length) {
    return (
      <p class="health">
        {cat.flows.length
          ? "No root tree holds the docs here."
          : "No tree docs here yet."}{" "}
        <InitNow />
      </p>
    );
  }
  const off = [
    { docs: cat.flows.filter((f) => f.loose), says: "the root can't reach" },
    {
      docs: cat.flows.filter((f) => f.variants.length > 1),
      says: "changed in more than one place",
    },
  ].filter((x) => x.docs.length);
  if (!off.length) {
    return (
      <p class="health">
        <Check size={14} /> The root tree reaches every doc.
      </p>
    );
  }
  return (
    <details class="health">
      <summary>
        <Info size={14} />
        {off
          .map(({ docs, says }) => `${plural(docs.length, "doc")} ${says}`)
          .join(", ")}
        <ChevronRight size={14} class="ix-chev" />
      </summary>
      {off.map(({ docs, says }) => (
        <ul key={says} aria-label={says}>
          {docs.map((f) => (
            <li key={f.path}>
              <button type="button" onClick={() => peek({ doc: f.path })}>
                {f.title} <span class="faint">{f.path}</span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </details>
  );
}

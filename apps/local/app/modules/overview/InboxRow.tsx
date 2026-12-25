import type { ComponentChildren } from "preact";

import { EntryIcon } from "../../shared/bits";
import { stats } from "../../shared/derive";
import { Branch, Broom, Code, MergeIcon } from "../../shared/icons";
import { echoes } from "../../shared/inbox";
import { pointer } from "../../shared/intent";
import { works } from "../../shared/merge";
import { PrMark } from "../../shared/PrMark";
import {
  graphOf,
  isWorkspace,
  refOf,
  reposOf,
  routeTo,
  conflicted,
} from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { ago } from "../../shared/util";
import {
  errors,
  go,
  loading,
  loadReview,
  name,
  project,
  reviews,
  src,
} from "../../store";
import type { Entry, Pr } from "../../types";
import { askCheckout, askCleanup, askMerge } from "../prs/actions";
import { PrRef } from "../prs/PrRef";
import { CheckDot, readPrs } from "../prs/Prs";
import type { Sorting } from "./Overview";

/** A row's review read ahead once the pointer rests on it (S2), so pressing it opens on what's loaded. */
export const ahead = (entry?: string) =>
  entry
    ? {
        onPointerEnter: () =>
          pointer.rest(() => void loadReview(entry).catch(() => {})),
        onPointerLeave: () => pointer.leave(),
      }
    : {};

/** After an action on the PRs: the PRs read again, and the project, as the branches it moved or made are. */
function after() {
  readPrs(true).catch(() => {});
  const at = name.value;
  void src.value
    .project(at, (x) => name.value === at && (project.value = x))
    .then(
      (x) => name.value === at && (project.value = x),
      () => {}
    );
}

/** A row: its icon, its title, a line under it only when there's more to say, its size and its age; the whole of it opens what it's on. */
function Line({
  icon,
  title,
  says = [],
  lines,
  date,
  i,
  label,
  onOpen,
}: {
  icon: ComponentChildren;
  title: ComponentChildren;
  says?: ComponentChildren[];
  lines: ComponentChildren;
  date?: string;
  /** Its place on its page, which staggers its rise. */
  i: number;
  label?: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      class="ix-main"
      style={{ "--i": Math.min(i, 12) }}
      title={label}
      onClick={onOpen}
    >
      <span class="ix-ico">{icon}</span>
      <span class="ix-body">
        <span class="ix-title">{title}</span>
        {says.length > 0 && <span class="ix-says">{says}</span>}
      </span>
      <span class="ix-nums num">{lines}</span>
      <span class="ix-when">{ago(date)}</span>
    </button>
  );
}

/** How many lines a change adds and removes: its review's, else GitHub's for a PR with none here to read. */
function linesOf(entry: string | undefined, prs: readonly Pr[]) {
  const r = entry && reviews.value.get(entry);
  const failed = entry && errors.value.get(entry);
  const s = r
    ? stats(r)
    : !entry && prs[0]?.number
      ? {
          added: prs.reduce((n, p) => n + p.additions, 0),
          removed: prs.reduce((n, p) => n + p.deletions, 0),
        }
      : undefined;
  return s ? (
    <>
      <span class="plus">+{s.added}</span>{" "}
      <span class="minus">−{s.removed}</span>
    </>
  ) : failed ? (
    <span class="ix-bad" title={failed}>
      can't be read
    </span>
  ) : (
    <span
      class="skel"
      style={entry && loading.value.has(entry) ? undefined : { opacity: 0.5 }}
    />
  );
}

/**
 * A change in the inbox: its title, and under it only what its section doesn't say: why it's there, its PRs where they're in a repo
 * inside the workspace, checks that don't pass, a base of its own, what holds its merge. Pressed, it opens its review, or a PR with
 * none, its branch neither here nor on origin, on the PRs page; its next action beside it when that's another.
 */
export function InboxRow({ row, i }: { row: Sorting; i: number }) {
  const { entry: e, prs, sorted } = row;
  const pr = prs[0];
  // Which repos its PRs are in, said where that isn't the workspace's own alone
  const named = isWorkspace() && prs.some((p) => p.number && p.repo);
  // A merged PR opens on its card on the PRs page, where what merged and what's left to clean up are
  const entry = e?.id ?? (pr?.state === "merged" ? undefined : pr?.entry);
  const open = () =>
    go(
      entry
        ? { view: "review", entry }
        : pr!.state === "merged"
          ? { view: "prs", pr: pr!.id }
          : routeTo(pr!)
    );
  const on = pr && graphOf(pr)?.base;
  const says = [
    !echoes(sorted) && (
      <span key={sorted.why} class="ix-why">
        {sorted.why}
      </span>
    ),
    // Alone, its mark is the row's icon
    named &&
      (prs.length > 1 ? (
        prs.map((p) => (
          <span key={p.id} class="ix-pr">
            <PrRef p={p} state={prs.some((x) => x.state !== p.state)} />
          </span>
        ))
      ) : (
        <span key="pr" class="ix-pr">
          {refOf(pr!, true)}
        </span>
      )),
    // One with no PR yet, the repos it's in
    e && !pr?.number && isWorkspace() && (
      <span key="repos">{reposOf(e).join(", ")}</span>
    ),
    prs.length === 1 && pr?.checks && pr.checks.state !== "pass" && (
      <CheckDot key="checks" c={pr.checks} />
    ),
    pr?.number && on && pr.base !== on && (
      <span key="on" class="ix-on">
        on {pr.base}
      </span>
    ),
    prs.some(conflicted) ? (
      <span key="held" class="ix-bad">
        conflicts
      </span>
    ) : (
      prs.some((p) => p.merge === "behind") && (
        <span key="held" class="ix-wait">
          behind {pr!.base}
        </span>
      )
    ),
    prs.some((p) => p.restack) && (
      <span key="restack" class="ix-wait">
        its parent moved on
      </span>
    ),
  ].filter(Boolean);
  return (
    <div class={`ix-row ${sorted.section}`} {...ahead(entry)}>
      <Line
        i={i}
        icon={
          pr?.number ? (
            <PrMark prs={prs} />
          ) : e ? (
            <EntryIcon entry={e} />
          ) : (
            <Branch size={14} />
          )
        }
        title={
          pr?.number ? (
            <>
              {!named && <span class="ix-num">#{pr.number}</span>} {pr.title}
            </>
          ) : (
            <>
              {e?.subject ?? pr?.title ?? e?.label ?? pr?.head}
              {(e?.subject ?? pr?.title) && (
                <span class="ix-num mono"> {e?.label ?? pr?.head}</span>
              )}
            </>
          )
        }
        says={says}
        lines={linesOf(e?.id, prs)}
        date={row.date}
        label={pr?.number ? `${pr.head} → ${pr.base}` : undefined}
        onOpen={open}
      />
      <NextAction row={row} act={!!src.value.act} />
    </div>
  );
}

/** A recent commit: what it says, who made it. */
export const CommitRow = ({ e, i }: { e: Entry; i: number }) => (
  <div class="ix-row" {...ahead(e.id)}>
    <Line
      i={i}
      icon={<EntryIcon entry={e} />}
      title={e.subject ?? e.label}
      says={e.author ? [e.author] : []}
      lines={linesOf(e.id, [])}
      date={e.date}
      onOpen={() => go({ view: "review", entry: e.id })}
    />
  </div>
);

/** What a row offers next other than its review, as the PR side does it, each after its confirm. */
function NextAction({ row, act }: { row: Sorting; act: boolean }) {
  const { prs, sorted } = row;
  // Of several, the first in the order they merge that GitHub isn't merging yet: one press, one PR
  const [pr] =
    sorted.next === "merge"
      ? (
          works.value.find((w) => w.prs.some((p) => prs.includes(p)))?.prs ??
          prs
        ).filter((p) => prs.includes(p) && !p.auto)
      : prs;
  const method = pr && graphOf(pr)?.method;
  if (sorted.next === "merge" && act && pr && method) {
    return (
      <button
        type="button"
        class="btn small ghost ix-go"
        onClick={() =>
          askMerge(pr, method, () => readPrs(true).catch(() => {}))
        }
        {...tip(
          "GitHub merges it once its checks and reviews allow, after a look at exactly what it does",
          "merge"
        )}
      >
        <MergeIcon size={14} />{" "}
        {prs.length > 1 ? `Merge ${refOf(pr, true)}` : "Merge when ready"}
      </button>
    );
  }
  if (sorted.next === "cleanup" && act && pr) {
    return (
      <button
        type="button"
        class="btn small ghost ix-go"
        onClick={() =>
          void askCleanup(
            prs.filter((p) => p.entry),
            after
          )
        }
        {...tip(
          "Delete its branch here, and its worktree, after a look at exactly what goes",
          "cleanup"
        )}
      >
        <Broom size={14} /> Clean up
      </button>
    );
  }
  if (sorted.next === "checkout" && act && pr) {
    return (
      <button
        type="button"
        class="btn small ghost ix-go"
        onClick={() => void askCheckout(pr, after)}
        {...tip(
          "Check it out with gh pr checkout in a worktree of its own, then review it like a branch here",
          "checkout"
        )}
      >
        <Code size={14} /> Review in a worktree
      </button>
    );
  }
  return null;
}

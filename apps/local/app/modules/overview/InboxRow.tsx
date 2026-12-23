import { Badge, EntryIcon } from "../../shared/bits";
import { KIND_ORDER, KINDS, stats } from "../../shared/derive";
import {
  Arrow,
  Branch,
  Check,
  Code,
  MergeIcon,
  PrIcon,
} from "../../shared/icons";
import { echoes } from "../../shared/inbox";
import { pointer } from "../../shared/intent";
import { works } from "../../shared/merge";
import {
  graphOf,
  isWorkspace,
  openIn,
  refOf,
  reposOf,
  routeTo,
} from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { ago, plural } from "../../shared/util";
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
import { askCheckout, askCleanup, askMerge, Broom } from "../prs/actions";
import { PrRef } from "../prs/PrRef";
import { CheckDot, readPrs } from "../prs/Prs";
import { TurnPill } from "../review/Verdict";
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

const WORD: Record<Pr["state"], string> = {
  open: "open",
  draft: "draft",
  local: "no PR yet",
  merged: "merged",
  closed: "closed",
};

/**
 * A change in the inbox: its name, its PRs where they're in a repo inside the workspace, why it sits where it does, its flows, its
 * lines and flags once its review is read, its PRs' state and checks, and its next action. Pressing it opens its review, or a PR with
 * none, its branch neither here nor on origin, in the PR atlas.
 */
export function InboxRow({
  row,
  i,
  flows,
}: {
  row: Sorting;
  i: number;
  flows: string[];
}) {
  const { entry: e, prs, sorted } = row;
  const pr = prs[0];
  // Which repos its PRs are in, said where that isn't the workspace's own alone
  const named = isWorkspace() && prs.some((p) => p.number && p.repo);
  const r = e && reviews.value.get(e.id);
  const s = r && stats(r, openIn(e.id, r));
  const failed = e && errors.value.get(e.id);
  // A merged PR opens on its card in the PR atlas, where what merged and what's left to clean up are
  const entry = e?.id ?? (pr?.state === "merged" ? undefined : pr?.entry);
  const open = () =>
    go(
      entry
        ? { view: "review", entry }
        : pr!.state === "merged"
          ? { view: "prs", pr: pr!.id }
          : routeTo(pr!)
    );
  const act = src.value.act;
  const flagged = s ? KIND_ORDER.filter((k) => s.flags[k]) : [];
  // Its lines: its review's, else GitHub's for a PR whose branch isn't here, which has none to read
  const lines =
    s ??
    (!e && pr?.number
      ? {
          added: prs.reduce((n, p) => n + p.additions, 0),
          removed: prs.reduce((n, p) => n + p.deletions, 0),
        }
      : undefined);
  return (
    <div
      class={`ix-row ${sorted.section}`}
      style={{ "--i": Math.min(i, 12) }}
      {...ahead(entry)}
    >
      <button
        type="button"
        class="ix-main"
        onClick={open}
        title={
          entry
            ? `Open the review of ${e?.label ?? pr?.head}`
            : "Open it in the PR atlas"
        }
      >
        <span
          class="ix-ico"
          data-pr={pr?.number ? pr.state : undefined}
          title={
            pr
              ? `${pr.number ? `#${pr.number}: ` : ""}${WORD[pr.state]}`
              : undefined
          }
        >
          {pr?.number ? (
            <PrIcon state={pr.state} />
          ) : e ? (
            <EntryIcon entry={e} />
          ) : (
            <Branch size={14} />
          )}
        </span>
        <span class="ix-body">
          {/* A PR's number and title, its branch in the top right's source → target; a branch with none, its name and newest commit */}
          {pr?.number ? (
            <span class="ix-name">
              {!named && <span class="ix-num">#{pr.number}</span>}
              {/* Up to three lines; cut, it's whole in its tooltip */}
              <span
                class="ix-title"
                onPointerEnter={(ev) => {
                  const t = ev.currentTarget;
                  if (t.scrollHeight > t.clientHeight) {
                    t.title = pr.title;
                  } else {
                    t.removeAttribute("title");
                  }
                }}
              >
                {pr.title}
              </span>
            </span>
          ) : (
            <span class="ix-name">
              <span class="mono">{e?.label ?? pr?.head}</span>
              {(e?.subject ?? pr?.title) && (
                <span class="ix-subj">{e?.subject ?? pr?.title}</span>
              )}
            </span>
          )}
          {named && (
            <span class="ix-prs">
              {prs.map((p) => (
                <span key={p.id}>
                  <PrRef p={p} state={prs.some((x) => x.state !== p.state)} />
                </span>
              ))}
            </span>
          )}
          {/* One with no PR yet, the repos it's in */}
          {e && !pr?.number && isWorkspace() && (
            <span class="ix-prs">
              <span>{reposOf(e).join(", ")}</span>
            </span>
          )}
          {/* Said once: a why that only repeats its section's title is left out */}
          {!echoes(sorted) && (
            <span key={sorted.why} class="ix-why">
              {sorted.why}
            </span>
          )}
          {flows.length > 0 && (
            <span class="ix-flows">
              {flows.slice(0, 3).map((f) => (
                <span key={f} class="chip link">
                  {f}
                </span>
              ))}
              {flows.length > 3 && (
                <span class="faint">+{flows.length - 3}</span>
              )}
            </span>
          )}
        </span>
      </button>
      {/* Its right side, a stack of three lines centred against its left: where it merges, its lines and flags, its age and next action */}
      <span class="ix-side">
        {pr && (
          <span class="ix-ref mono" title={`${pr.head} → ${pr.base}`}>
            <span class="ix-from">{pr.head}</span>
            <span class="ix-to">→</span>
            <span class="ix-from ix-into">{pr.base}</span>
          </span>
        )}
        <span class="ix-nums">
          {lines ? (
            <>
              <Badge>
                <span class="plus">+{lines.added}</span>
                <span class="minus">−{lines.removed}</span>
              </Badge>
              {s && flagged.length > 0 && (
                <Badge
                  tone={KINDS[flagged[0]!].tone}
                  title={flagged.map((k) => `${s.flags[k]} ${k}`).join(", ")}
                >
                  {plural(s.flagCount, "flag")}
                </Badge>
              )}
            </>
          ) : failed ? (
            <Badge tone="red" title={failed}>
              unreadable
            </Badge>
          ) : (
            e && (
              <span
                class="skel"
                style={loading.value.has(e.id) ? undefined : { opacity: 0.5 }}
              />
            )
          )}
          {prs.some(
            (p) =>
              p.merge === "conflicts" ||
              p.conflicts?.some((c) => c.with === graphOf(p)?.base)
          ) ? (
            <span class="ptag conflicts">conflicts</span>
          ) : prs.some((p) => p.merge === "behind") ? (
            <span class="ptag behind">behind</span>
          ) : null}
          {prs.some((p) => p.restack) && (
            <span class="ptag behind">restack</span>
          )}
          {!named && <CheckDot c={pr?.checks} />}
          {e?.target.kind === "worktree" && (
            <span class="ix-pr faint">uncommitted</span>
          )}
        </span>
        <span class="ix-next">
          <span class="ix-when">{ago(row.date)}</span>
          <NextAction row={row} act={!!act} open={open} />
        </span>
      </span>
    </div>
  );
}

/** What a row offers next, as the PR side does it, each after its confirm: else its review. */
function NextAction({
  row,
  act,
  open,
}: {
  row: Sorting;
  act: boolean;
  open: () => void;
}) {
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
        class="btn small pmerge ix-go"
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
        class="btn small ghost pclean ix-go"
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
        <Broom /> Clean up
      </button>
    );
  }
  if (sorted.next === "checkout" && act && pr) {
    return (
      <button
        type="button"
        class="btn small pworktree ix-go"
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
  if (!sorted.next || sorted.next === "cleanup") {
    return null;
  }
  return (
    <button
      type="button"
      class="btn small ix-go"
      onClick={open}
      {...tip("Open its review, as Enter on its row does", "open")}
    >
      {sorted.next === "checkout" ? "Open it" : "Review it"}{" "}
      <Arrow size={13} class="ix-arrow" />
    </button>
  );
}

/** A recent commit's row: its review's numbers once read; `i`, its place on its page, staggers its rise as a page shows. */
export function EntryRow({ e, i = 0 }: { e: Entry; i?: number }) {
  const r = reviews.value.get(e.id);
  const s = r && stats(r, openIn(e.id, r));
  const failed = errors.value.get(e.id);
  return (
    <button
      type="button"
      class="entry"
      style={{ "--i": i }}
      onClick={() => go({ view: "review", entry: e.id })}
      {...ahead(e.id)}
    >
      <span class="ico">
        <EntryIcon entry={e} />
      </span>
      <span style={{ minWidth: 0, display: "block" }}>
        <span class="title">
          <span class="name">{e.label}</span>
        </span>
        <span class="subject" style={{ display: "block" }}>
          {e.subject ?? ""}
          {e.author && <span class="faint"> · {e.author}</span>}
        </span>
      </span>
      <span class="meta">
        {s ? (
          <>
            <TurnPill entry={e.id} r={r!} small />
            {s.flows > 0 && (
              <Badge tone="blue">{plural(s.flows, "flow")}</Badge>
            )}
            <Badge>
              <span class="plus">+{s.added}</span>
              <span class="minus">−{s.removed}</span>
            </Badge>
            {KIND_ORDER.filter((k) => s.flags[k]).map((k) => (
              <Badge key={k} tone={KINDS[k].tone} title={KINDS[k].about}>
                {s.flags[k]} {k}
              </Badge>
            ))}
            {!s.flagCount && (
              <Badge tone="green">
                <Check size={11} /> clean
              </Badge>
            )}
          </>
        ) : failed ? (
          <Badge tone="red" title={failed}>
            unreadable
          </Badge>
        ) : (
          <span
            class="skel"
            style={loading.value.has(e.id) ? undefined : { opacity: 0.5 }}
          />
        )}
        <span class="when">{ago(e.date)}</span>
      </span>
    </button>
  );
}

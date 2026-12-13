import { Badge, EntryIcon } from "../../shared/bits";
import { KIND_ORDER, KINDS, stats } from "../../shared/derive";
import { Arrow, Branch, Check, Code, PullRequest } from "../../shared/icons";
import { pointer } from "../../shared/intent";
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
import type { Entry, Pr, PrGraph } from "../../types";
import {
  askCheckout,
  askCleanup,
  askMerge,
  Broom,
  MergeIcon,
} from "../prs/actions";
import { CheckDot, readPrs } from "../prs/Prs";
import { TurnPill } from "../review/Verdict";
import type { Sorting } from "./Overview";

/** A row's review read ahead once the pointer rests on it (S2), so pressing it opens on what's loaded. */
const ahead = (entry?: string) =>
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
  local: "no PR",
  merged: "merged",
  closed: "closed",
};

/**
 * A change in the inbox: its name, why it sits where it does, its flows, its lines and flags once its review is read, its PR's
 * state and checks, and its next action. Pressing it opens its review, or a PR whose branch isn't here in the PR atlas.
 */
export function InboxRow({
  row,
  i,
  g,
  flows,
}: {
  row: Sorting;
  i: number;
  g?: PrGraph;
  flows: string[];
}) {
  const { entry: e, pr, sorted } = row;
  const r = e && reviews.value.get(e.id);
  const s = r && stats(r);
  const failed = e && errors.value.get(e.id);
  // A merged PR opens on its card in the PR atlas, where what merged and what's left to clean up are
  const entry = e?.id ?? (pr?.state === "merged" ? undefined : pr?.entry);
  const open = () =>
    go(entry ? { view: "review", entry } : { view: "prs", pr: pr!.id });
  const act = src.value.act;
  const flagged = s ? KIND_ORDER.filter((k) => s.flags[k]) : [];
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
        <span class="ix-ico">
          {pr?.state === "merged" ? (
            <MergeIcon size={14} />
          ) : pr?.number ? (
            <PullRequest size={14} />
          ) : e ? (
            <EntryIcon entry={e} />
          ) : (
            <Branch size={14} />
          )}
        </span>
        <span class="ix-body">
          {/* A PR's number and title first, its branch after; a branch with none, its name and newest commit */}
          {pr?.number ? (
            <span class="ix-name">
              <span class="ix-num">#{pr.number}</span>
              <span class="ix-title">{pr.title}</span>
              <span class="mono ix-subj">{e?.label ?? pr.head}</span>
            </span>
          ) : (
            <span class="ix-name">
              <span class="mono">{e?.label ?? pr?.head}</span>
              {(e?.subject ?? pr?.title) && (
                <span class="ix-subj">{e?.subject ?? pr?.title}</span>
              )}
            </span>
          )}
          <span key={sorted.why} class="ix-why">
            {sorted.why}
          </span>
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
      <span class="ix-meta">
        {s ? (
          <>
            <Badge>
              <span class="plus">+{s.added}</span>
              <span class="minus">−{s.removed}</span>
            </Badge>
            {flagged.length > 0 && (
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
        {pr && (
          <span
            class="ix-pr"
            title={`${pr.number ? `#${pr.number}` : pr.head}: ${WORD[pr.state]}`}
          >
            <span class={`pdot ${pr.state}`} />
            {WORD[pr.state]}
            {pr.merge === "conflicts" ||
            pr.conflicts?.some((c) => c.with === g?.base) ? (
              <span class="ptag conflicts">conflicts</span>
            ) : pr.merge === "behind" ? (
              <span class="ptag behind">behind</span>
            ) : null}
            {pr.restack && <span class="ptag behind">restack</span>}
            <CheckDot c={pr.checks} />
          </span>
        )}
        {e?.target.kind === "worktree" && (
          <span class="ix-pr faint">uncommitted</span>
        )}
      </span>
      <span class="ix-when">{ago(row.date)}</span>
      <span class="ix-next">
        <NextAction row={row} g={g} act={!!act} open={open} />
      </span>
    </div>
  );
}

/** What a row offers next, as the PR side does it, each after its confirm: else its review. */
function NextAction({
  row,
  g,
  act,
  open,
}: {
  row: Sorting;
  g?: PrGraph;
  act: boolean;
  open: () => void;
}) {
  const { pr, sorted } = row;
  if (sorted.next === "merge" && act && pr && g?.method) {
    return (
      <button
        type="button"
        class="btn small pmerge ix-go"
        onClick={() =>
          askMerge(pr, g.method!, () => readPrs(true).catch(() => {}))
        }
        {...tip(
          "GitHub merges it once its checks and reviews allow, after a look at exactly what it does",
          "merge"
        )}
      >
        <MergeIcon size={14} /> Merge when ready
      </button>
    );
  }
  if (sorted.next === "cleanup" && act && pr) {
    return (
      <button
        type="button"
        class="btn small ghost pclean ix-go"
        onClick={() => void askCleanup([pr.head], after)}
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

export function EntryRow({ e }: { e: Entry }) {
  const r = reviews.value.get(e.id);
  const s = r && stats(r);
  const failed = errors.value.get(e.id);
  return (
    <button
      type="button"
      class="entry"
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

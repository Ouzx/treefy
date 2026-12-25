import { EntryIcon } from "../../shared/bits";
import { KINDS, stats } from "../../shared/derive";
import type { FlagKind } from "../../shared/derive";
import {
  Arrow,
  Branch,
  Broom,
  Check,
  Code,
  MergeIcon,
} from "../../shared/icons";
import { echoes } from "../../shared/inbox";
import { pointer } from "../../shared/intent";
import { works } from "../../shared/merge";
import { peek } from "../../shared/named";
import { PrMark } from "../../shared/PrMark";
import {
  graphOf,
  isWorkspace,
  openIn,
  refOf,
  reposOf,
  routeTo,
  conflicted,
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
import { askCheckout, askCleanup, askMerge } from "../prs/actions";
import { PrRef } from "../prs/PrRef";
import { CheckDot, readPrs } from "../prs/Prs";
import { markedAll } from "./turns";
import type { Sorting } from "./turns";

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

/** A press anywhere on a row that is no button's opens it, to its very edges; its review read ahead as the pointer rests there. */
const rowOf = (open: () => void, entry?: string) => ({
  ...ahead(entry),
  onClick: (e: MouseEvent) =>
    (e.target as Element).closest("button") ? undefined : open(),
});

/** A flag's kinds as a row's one pill tells them: the worst first, which gives it its color. */
const FLAGS = Object.keys(KINDS).sort(
  (a, b) =>
    Number(KINDS[b as FlagKind].tone === "red") -
    Number(KINDS[a as FlagKind].tone === "red")
) as FlagKind[];

/** A change in numbers: the lines it adds and removes, by its review, else GitHub's for a PR with none here to read; and its open flags. */
function Numbers({ entry, prs = [] }: { entry?: string; prs?: readonly Pr[] }) {
  const r = entry && reviews.value.get(entry);
  const failed = entry && errors.value.get(entry);
  const s = r ? stats(r, openIn(entry, r)) : undefined;
  const away = !entry && prs[0]?.number;
  if (!s && !away) {
    return failed ? (
      <span class="ix-tag bad" title={failed}>
        can't be read
      </span>
    ) : (
      <span
        class="skel"
        style={entry && loading.value.has(entry) ? undefined : { opacity: 0.5 }}
      />
    );
  }
  const { added, removed } = s ?? {
    added: prs.reduce((n, p) => n + p.additions, 0),
    removed: prs.reduce((n, p) => n + p.deletions, 0),
  };
  const kinds = s ? FLAGS.filter((k) => s.flags[k]) : [];
  return (
    <>
      <span class="ix-tag num">
        <span class="plus">+{added.toLocaleString()}</span>{" "}
        <span class="minus">−{removed.toLocaleString()}</span>
      </span>
      {kinds.length > 0 && (
        <span
          class={`ix-tag ${KINDS[kinds[0]!].tone === "red" ? "bad" : "wait"}`}
          title={kinds.map((k) => `${s!.flags[k]} ${k}`).join(", ")}
        >
          {plural(s!.flagCount, "flag")}
        </span>
      )}
    </>
  );
}

/** The flows a change touches, by their names, each opening in place; past three, how many more. */
const Flows = ({ flows }: { flows: { path: string; title: string }[] }) => (
  <span class="ix-flows">
    {flows.slice(0, 3).map((f) => (
      <button
        key={f.path}
        type="button"
        class="ix-flow"
        title={`Read ${f.path} here`}
        onClick={() => peek({ doc: f.path })}
      >
        {f.title}
      </button>
    ))}
    {flows.length > 3 && <span class="faint">+{flows.length - 3}</span>}
  </span>
);

/**
 * A change in the inbox: its title, its PRs where they're in a repo inside the workspace, why it sits where it does and the flows it
 * touches; at its right, where it merges, its size and flags, what holds it, its age and its next action. All of it but what opens
 * something of its own opens its review, or a PR with none, its branch neither here nor on origin, on the PRs page.
 */
export function InboxRow({
  row,
  i,
  flows,
}: {
  row: Sorting;
  i: number;
  flows: { path: string; title: string }[];
}) {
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
  return (
    <div
      class={`ix-row ${sorted.section}`}
      style={{ "--i": Math.min(i, 12) }}
      {...rowOf(open, entry)}
    >
      <button type="button" class="ix-main" onClick={open}>
        <span class="ix-ico">
          {pr?.number ? (
            <PrMark prs={prs} />
          ) : e ? (
            <EntryIcon entry={e} />
          ) : (
            <Branch size={14} />
          )}
        </span>
        <span class="ix-body">
          {/* Up to three lines; cut, it's whole in its tooltip */}
          <span
            class="ix-title"
            onPointerEnter={(ev) => {
              const t = ev.currentTarget;
              t.title =
                t.scrollHeight > t.clientHeight ? (t.textContent ?? "") : "";
            }}
          >
            {pr?.number ? (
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
            )}
          </span>
          {(named || (e && !pr?.number && isWorkspace())) && (
            <span class="ix-prs">
              {named
                ? prs.map((p) => (
                    <span key={p.id} class="ix-pr">
                      <PrRef
                        p={p}
                        state={prs.some((x) => x.state !== p.state)}
                      />
                    </span>
                  ))
                : reposOf(e!).join(", ")}
            </span>
          )}
          {/* Said once: a why that only repeats its section's title is left out */}
          {!echoes(sorted) && (
            <span key={sorted.why} class="ix-why">
              {sorted.why}
            </span>
          )}
        </span>
      </button>
      {flows.length > 0 && <Flows flows={flows} />}
      {/* Its right side, a stack of three lines centred against its left */}
      <span class="ix-side">
        {pr && (
          <span class="ix-ref mono" title={`${pr.head} → ${pr.base}`}>
            <span class="ix-from">{pr.head}</span>
            <span class="ix-to">→</span>
            <span class="ix-into">{pr.base}</span>
          </span>
        )}
        <span class="ix-nums">
          <Numbers entry={e?.id} prs={prs} />
          {prs.some(conflicted) ? (
            <span class="ix-tag bad">conflicts</span>
          ) : (
            prs.some((p) => p.merge === "behind") && (
              <span class="ix-tag wait">behind</span>
            )
          )}
          {prs.some((p) => p.restack) && (
            <span class="ix-tag wait" title="Its parent moved on">
              restack
            </span>
          )}
          {!named && pr?.checks && <CheckDot c={pr.checks} />}
        </span>
        <span class="ix-next">
          <span class="ix-when">{ago(row.date)}</span>
          <NextAction row={row} act={!!src.value.act} open={open} />
        </span>
      </span>
    </div>
  );
}

/** A recent commit: what it says, by whom; whether you reviewed it, its flows by number, its size and flags, its age. */
export function CommitRow({ e, i }: { e: Entry; i: number }) {
  const r = reviews.value.get(e.id);
  const flows = r?.docs.filter((d) => d.status !== "unchanged").length;
  const open = () => go({ view: "review", entry: e.id });
  return (
    <div
      class="ix-row"
      style={{ "--i": Math.min(i, 12) }}
      {...rowOf(open, e.id)}
    >
      <button type="button" class="ix-main" onClick={open}>
        <span class="ix-ico">
          <EntryIcon entry={e} />
        </span>
        <span class="ix-body">
          <span class="ix-title">{e.subject ?? e.label}</span>
          <span class="ix-by">
            <span class="mono">{e.label}</span>
            {e.author && ` · ${e.author}`}
          </span>
        </span>
      </button>
      <span class="ix-side row">
        <span class="ix-nums">
          {r && markedAll(e.id, r) && (
            <span class="ix-tag ok">
              <Check size={11} /> reviewed
            </span>
          )}
          {!!flows && <span class="ix-tag">{plural(flows, "flow")}</span>}
          <Numbers entry={e.id} />
        </span>
        <span class="ix-when">{ago(e.date)}</span>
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
        class="btn small ix-go merge"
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
        class="btn small ix-go checkout"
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
      {sorted.next === "checkout" ? "Open it" : "Review it"}
      <Arrow size={13} />
    </button>
  );
}

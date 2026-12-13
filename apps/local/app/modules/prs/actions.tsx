import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { Check } from "../../shared/icons";
import { Modal } from "../../shared/Modal";
import { go, name, src, toast } from "../../store";
import type {
  CheckoutPlan,
  CleanPlan,
  Method,
  Pr,
  Restacked,
  RestackPlan,
} from "../../types";

/** How each method merges, in a sentence. */
export const WAY: Record<Method, string> = {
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
export const Restack = ({ size = 16 }: { size?: number }) => (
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
export async function askRestack(p: Pr, done: (moved: string[]) => void) {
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
    <Modal
      alert
      scrim={`pask-scrim ${state === "closing" ? "closing" : ""}`}
      cls={`pask ${state}`}
      title={a.title}
      onClose={() => state === "ask" && close()}
    >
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
    </Modal>
  );
}

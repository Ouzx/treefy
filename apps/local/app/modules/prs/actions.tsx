import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { Check } from "../../shared/icons";
import { Modal } from "../../shared/Modal";
import { graphs, isWorkspace, refOf, repoName } from "../../shared/prs";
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

/** A PR by its number, with its repo's name in a workspace: what an action asks for names the repo it runs in. */
const named = (p: Pr) => refOf(p, isWorkspace());
/** A folder of a repo inside, from the workspace's own. */
const under = (p: Pick<Pr, "repo">, path: string) =>
  p.repo && !path.startsWith("/") ? `${p.repo}/${path}` : path;

/** Whether a PR merged and its branch is still here, to clean up. */
export const leftOver = (p: Pr) => p.state === "merged" && !!p.entry;

/** An action's dry run: what it would change, and the tag that runs exactly that; its refusal said in a toast. */
async function planOf<T>(
  action: "restack" | "cleanup" | "checkout",
  input: object,
  repo?: string
) {
  try {
    return (await src.value.act!(
      name.value,
      action,
      { ...input, dry: true },
      repo
    )) as { plan: T; tag: string };
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    return undefined;
  }
}

/** Asks before a restack, with each rebase it runs, where, and the branches that move with each; a worktree with uncommitted changes holds it. */
export async function askRestack(p: Pr, done: (moved: string[]) => void) {
  const at = name.value;
  const x = await planOf<RestackPlan>("restack", { branch: p.head }, p.repo);
  if (!x) {
    return;
  }
  asking.value = {
    title: `Restack ${p.head} onto ${x.plan.onto}${isWorkspace() ? ` in ${repoName(p.repo)}` : ""}?`,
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
          <span class="mono">{under(p, s.worktree)}</span>
        ) : (
          "a worktree made for it, removed after"
        )}
        .
      </>
    )),
    note: "Runs git rebase --update-refs at each step, replaying every commit the branch holds past where it met the one below; a conflict stops it, the rebase undone. Nothing is pushed: the PRs keep their commits on GitHub until you push.",
    ...(x.plan.dirty.length
      ? {
          blocked: `Uncommitted changes in ${x.plan.dirty.map((d) => under(p, d)).join(", ")}: commit or stash them first.`,
        }
      : {}),
    go: "Restack",
    run: async () => {
      const r = (await src.value.act!(
        at,
        "restack",
        { branch: p.head, tag: x.tag },
        p.repo
      )) as Restacked;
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

/**
 * Asks before a clean up: each branch it deletes and its worktree, and each merged one it keeps, with why; the branches of the merged
 * PRs given, each in its own repo, else every merged one still here, in each repo that has one: one ask for them all.
 */
export async function askCleanup(
  prs: readonly Pr[] | undefined,
  done: (moved: string[]) => void
) {
  const at = name.value;
  const where: { repo?: string; only?: string[] }[] = prs
    ? prs.map((p) => ({ repo: p.repo, only: [p.head] }))
    : graphs.value.filter((g) => g.prs.some(leftOver));
  const many = isWorkspace();
  const all = (
    await Promise.all(
      where.map(async ({ repo, only }) => {
        const input = only ? { only } : {};
        const x = await planOf<CleanPlan>("cleanup", input, repo);
        return x && { ...x, input, repo };
      })
    )
  ).filter((x) => x !== undefined);
  if (!all.length) {
    return;
  }
  const remove = all.flatMap(({ plan, repo }) =>
    plan.remove.map((r) => ({ ...r, repo }))
  );
  const kept = all.flatMap(({ plan, repo }) =>
    plan.kept.map((k) => ({ ...k, repo }))
  );
  const n = remove.length;
  const inRepo = (repo?: string) => (many ? ` in ${repoName(repo)}` : "");
  asking.value = {
    title: prs ? `Delete ${prs[0]!.head}?` : "Clean up the merged branches?",
    lines: [
      ...remove.map((r) => (
        <>
          Delete <b>{r.branch}</b>
          {inRepo(r.repo)}, merged in #{r.pr}
          {r.worktree && (
            <>
              , and remove its worktree{" "}
              <span class="mono">{under(r, r.worktree)}</span>
            </>
          )}
          .
        </>
      )),
      ...kept.map((k) => (
        <span class="faint">
          Keep {k.branch}
          {inRepo(k.repo)} (#{k.pr}): {k.why}.
        </span>
      )),
    ],
    note: "Runs git worktree remove, which takes only a clean worktree, then git branch -D. Nothing is pushed: the branches on GitHub stay.",
    ...(n ? {} : { blocked: "Nothing to delete." }),
    danger: true,
    go: n === 1 ? `Delete ${remove[0]!.branch}` : `Delete ${n} branches`,
    run: async () => {
      const gone: { branch: string; repo?: string }[] = [];
      // One git refuses stays, and the other repos' go on
      const stays: string[] = [];
      const said = () =>
        gone.map((x) => `${x.branch}${inRepo(x.repo)}`).join(", ");
      try {
        for (const { repo, input, tag } of all.filter(
          (x) => x.plan.remove.length
        )) {
          const r = (await src.value.act!(
            at,
            "cleanup",
            { ...input, tag },
            repo
          )) as {
            removed: CleanPlan["remove"];
            stopped?: { branch: string; error: string };
          };
          gone.push(...r.removed.map((x) => ({ branch: x.branch, repo })));
          if (r.stopped) {
            stays.push(
              `${r.stopped.branch}${inRepo(repo)} stays: ${r.stopped.error}`
            );
          }
        }
      } finally {
        done(gone.map((x) => x.branch));
      }
      if (stays.length) {
        throw new Error(
          `${gone.length ? `Deleted ${said()}; ` : ""}${stays.join("; ")}`
        );
      }
      return `Deleted ${said()}: nothing pushed`;
    },
  };
}

/** Asks before checking a PR out in a worktree of its own: where, on which branch, and the one line git's exclude file gains; then opens its review. */
export async function askCheckout(p: Pr, done: (moved: string[]) => void) {
  const at = name.value;
  const x = await planOf<CheckoutPlan>(
    "checkout",
    { number: p.number },
    p.repo
  );
  if (!x) {
    return;
  }
  asking.value = {
    title: `Review ${named(p)} in a worktree?`,
    lines: [
      <>
        Check out{" "}
        <b>
          {named(p)} {p.title}
        </b>
        {p.author ? `, by ${p.author},` : ""} on its branch{" "}
        <span class="mono">{x.plan.branch}</span>, into a new worktree{" "}
        <span class="mono">{under(p, x.plan.path)}</span>.
      </>,
      ...(x.plan.ignore
        ? [
            <>
              Add <span class="mono">/worktrees/</span> to{" "}
              {p.repo ? `${repoName(p.repo)}'s` : "the repo's"} own{" "}
              <span class="mono">.git/info/exclude</span>, so git ignores that
              folder there; nothing tracked changes.
            </>,
          ]
        : []),
    ],
    note: `Runs gh pr checkout ${p.number} --worktree ${x.plan.path}. Once it merges, its card offers to remove it.`,
    go: "Check out and review",
    run: async () => {
      const r = (await src.value.act!(
        at,
        "checkout",
        { number: p.number, tag: x.tag },
        p.repo
      )) as { entry: string; path: string };
      done([]);
      go({ view: "review", entry: r.entry });
      return `Checked out ${named(p)} in ${under(p, r.path)}`;
    },
  };
}

/** Asks before turning on auto-merge, naming the PR and the method; what stands in its way is said too. */
export function askMerge(p: Pr, method: Method, done: () => void) {
  const at = name.value;
  asking.value = {
    title: `Merge ${named(p)} when it's ready?`,
    lines: [
      <>
        GitHub merges{" "}
        <b>
          {named(p)} {p.title}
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
      const r = (await src.value.act!(
        at,
        "merge",
        { number: p.number, method, sha: p.sha },
        p.repo
      )) as { said?: string };
      done();
      return r.said || `Auto-merge is on for ${named(p)}`;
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

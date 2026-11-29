import type { EngineInterface } from "claude-code";

import { plural } from "../packages/core/src";
import type { ReviewNote } from "../packages/core/src";
import type { Line } from "./catchup";

// The repo's PRs, as treefy app serves them to its own page: the mod reads the same API, and acts through it

/** A PR, or a branch here with none, as /api/prs gives it (apps/local/app/types.ts#Pr): what the tab reads of it. */
export type Pr = {
  id: string;
  number?: number;
  title: string;
  state: "open" | "draft" | "merged" | "closed" | "local";
  base: string;
  head: string;
  parent?: string;
  entry?: string;
  sha?: string;
  checks?: {
    state: "pass" | "fail" | "pending";
    failing: { name: string }[];
  };
  review?: "approved" | "changes" | "required";
  merge?: "conflicts" | "behind" | "blocked" | "ready";
  conflicts?: { with: string; files: string[] }[];
  auto?: string;
  restack?: true;
};
export type Graph = {
  base: string;
  source: "github" | "local";
  prs: Pr[];
  method?: string;
};
/** What the PRs tab shows: a repo's PRs as treefy app serves them, or why they weren't read. */
export type Prs = { project: string; graph: Graph } | { error: string };
/** An action waiting on its confirm: what it does in words, and what to send. */
export type Confirm = {
  kind: "merge" | "restack";
  line: string;
  body: Record<string, unknown>;
};

const SERVER = "http://127.0.0.1:8733";
const DOWN =
  "The treefy app isn't running: open it from your app menu, or run treefy app, then read again.";

/** The run's key treefy app keeps for its port in a file only you can read, as the server writes it (apps/local/server.ts#serve). */
async function keyOf($: EngineInterface) {
  const config =
    (await $.env.get("XDG_CONFIG_HOME")) ||
    `${(await $.env.get("HOME")) ?? (await $.env.get("USERPROFILE"))}/.config`;
  return $.fs.read(`${config}/treefy/keys/8733`).catch(() => "");
}

/** Asks treefy app, with its key: its answer as JSON, or its refusal in its words. */
async function ask(
  $: EngineInterface,
  path: string,
  body?: Record<string, unknown>
): Promise<unknown> {
  const authorization = `Bearer ${await keyOf($)}`;
  const done = await $.http.fetch(`${SERVER}${path}`, {
    headers: {
      authorization,
      ...(body && { "content-type": "application/json" }),
    },
    ...(body && { method: "POST", body: JSON.stringify(body) }),
  });
  const data: unknown = JSON.parse(done.text || "null");
  if (!done.ok) {
    throw new Error(
      (data as { error?: string } | null)?.error ??
        `treefy app answered ${done.status}`
    );
  }
  return data;
}

/**
 * Starts the app in a repo, in the background, so it outlives this session: the installed treefy, found on the PATH or where
 * install.sh puts it; exit 127 when there's none. Its output goes nowhere, so the call returns at once.
 */
export const START = `cd "$1" || exit 1
for t in treefy "$HOME/.local/bin/treefy"; do
  if command -v "$t" >/dev/null 2>&1; then nohup "$t" app --no-open >/dev/null 2>&1 & exit 0; fi
done
exit 127`;

/** Whether the app answers on 127.0.0.1:8733, with the key it keeps for that port. */
function up($: EngineInterface) {
  return ask($, "/api/projects").then(
    () => true,
    () => false
  );
}

/**
 * Shows a review in treefy's app: the app connects the repo, if it doesn't serve it yet, and shows it in its window. An app not
 * running is started in the repo first, and waited for up to 10 seconds.
 */
export async function openApp($: EngineInterface, root: string, entry: string) {
  if (!(await up($))) {
    const started = await $.process
      .run(["sh", "-c", START, "sh", root])
      .catch(() => undefined);
    if (started?.exitCode !== 0) {
      $.ui.toast(
        "The treefy app isn't installed: install it with curl -fsSL https://treefy.ouzx.me/install.sh | sh, then press Open in treefy again."
      );
      return;
    }
    let ready = await up($);
    for (let i = 0; i < 40 && !ready; i++) {
      await $.clock.sleep(250);
      ready = await up($);
    }
    if (!ready) {
      $.ui.toast(
        "The treefy app didn't start: open it from your app menu, then press Open in treefy again."
      );
      return;
    }
  }
  try {
    const { name } = (await ask($, "/api/projects", { path: root })) as {
      name: string;
    };
    await ask($, "/api/open", {
      project: name,
      route: `review?entry=${encodeURIComponent(entry)}`,
    });
  } catch (e) {
    $.ui.toast(
      `treefy didn't open: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

/** The PRs of the repo at `root`, from the project treefy app serves at that folder. */
export async function readPrs($: EngineInterface, root: string): Promise<Prs> {
  const names = (await ask($, "/api/projects").catch(() => undefined)) as
    | string[]
    | undefined;
  if (!names) {
    return { error: DOWN };
  }
  try {
    for (const name of names) {
      const p = (await ask(
        $,
        `/api/project?project=${encodeURIComponent(name)}`
      )) as { root?: string };
      if (p.root === root) {
        const graph = (await ask(
          $,
          `/api/prs?project=${encodeURIComponent(name)}`
        )) as Graph;
        return { project: name, graph };
      }
    }
    return {
      error: `treefy app serves no repo at ${root}: connect it there, with Connect a folder, then read again.`,
    };
  } catch (e) {
    return {
      error: `The PRs weren't read: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/**
 * Whose move a PR waits on, from what GitHub and git say of it and the notes on its change: the agent's while a must-fix is open,
 * its checks fail, it conflicts or changes were asked for; ready once approved; else yours. The app also weighs when you last
 * looked at the change; a PR's change isn't read here, so that stays with the Session tab's turn (mod/catchup.tsx#turnOn).
 */
export function prTurn(p: Pr, notes: readonly ReviewNote[]) {
  if (p.state === "merged" || p.state === "closed") {
    return p.state;
  }
  const must = notes.filter(
    (n) => n.entry === p.entry && !n.resolved && n.kind === "must-fix"
  ).length;
  if (p.entry && must) {
    return `the agent's turn: ${plural(must, "must-fix", "must-fixes")} open`;
  }
  if (p.checks?.state === "fail") {
    return "the agent's turn: its checks fail";
  }
  if (p.merge === "conflicts" || p.conflicts?.length) {
    return `the agent's turn: it conflicts with ${p.conflicts?.[0]?.with ?? p.base}`;
  }
  if (p.review === "changes") {
    return "the agent's turn: changes requested on GitHub";
  }
  if (p.state === "draft") {
    return "in progress: a draft";
  }
  if (p.review === "approved") {
    return p.auto
      ? "ready: auto-merge on"
      : "ready to merge: approved on GitHub";
  }
  return `your turn: ${p.review === "required" ? "review required" : "waiting on your review"}`;
}

/** The PRs tab: where they come from, the action waiting on its confirm, then each stack from its bottom, a PR's own above the ones on it. */
export function prLines(
  prs: Prs | undefined,
  notes: readonly ReviewNote[],
  confirm: Confirm | undefined
): Line[] {
  if (!prs) {
    return [{ text: "Reading the PRs…", look: { dimColor: true } }];
  }
  if ("error" in prs) {
    return [{ text: prs.error, look: { color: "warning" } }];
  }
  const { project, graph } = prs;
  const list = graph.prs.filter((p) => p.state !== "closed");
  const byId = new Map(list.map((p) => [p.id, p]));
  const name = (p: Pr) => (p.number ? `#${p.number}` : p.head);
  const rows: Line[] = [];
  const add = (p: Pr, depth: number) => {
    const checks =
      p.checks &&
      {
        pass: "checks pass",
        pending: "checks running",
        fail: `checks fail: ${p.checks.failing.map((c) => c.name).join(", ")}`,
      }[p.checks.state];
    const parent = p.parent ? byId.get(p.parent) : undefined;
    const turn = prTurn(p, notes);
    const parts = [
      p.number ? `#${p.number} ${p.title}` : `${p.head} · no PR`,
      checks,
      ...(p.conflicts ?? []).map(
        (c) => `conflicts with ${c.with} in ${c.files.join(", ")}`
      ),
      p.restack &&
        `stacked on ${parent ? name(parent) : p.base}, which moved on`,
      turn,
    ].filter(Boolean);
    rows.push({
      text: `${"  ".repeat(depth)}${parts.join(" · ")}`,
      ...(turn.startsWith("the agent's") && { look: { color: "warning" } }),
      press: [
        ...(p.state === "open" &&
        p.number &&
        p.sha &&
        turn === "ready to merge: approved on GitHub"
          ? [{ key: `pr:merge:${p.number}`, label: "Merge when ready" }]
          : []),
        ...(p.restack
          ? [{ key: `pr:restack:${p.head}`, label: "Restack" }]
          : []),
      ],
    });
    for (const q of list.filter((x) => x.parent === p.id)) {
      add(q, depth + 1);
    }
  };
  for (const p of list.filter((x) => !x.parent || !byId.has(x.parent))) {
    add(p, 0);
  }
  return [
    {
      text: `PRs of ${project} into ${graph.base}, from ${graph.source === "github" ? "GitHub" : "its branches here"}${graph.method ? ` · merged by ${graph.method}` : ""}`,
      look: { weight: "bold" },
      press: [{ key: "prs:again", label: "Read again" }],
    },
    confirm
      ? {
          text: confirm.line,
          look: { color: "warning" },
          press: [
            { key: "prs:confirm", label: "Confirm" },
            { key: "prs:cancel", label: "Cancel" },
          ],
        }
      : { text: "" },
    ...rows,
  ];
}

/** A press of the PRs tab, the PRs and the action waiting as they are now: what waits next, and whether to read the PRs again. */
export async function prPress(
  $: EngineInterface,
  key: string,
  prs: Prs | undefined,
  confirm: Confirm | undefined
): Promise<{ confirm?: Confirm; again?: true }> {
  const graph = prs && "graph" in prs ? prs.graph : undefined;
  const [, kind, arg = ""] = key.split(":");
  if (key === "prs:again") {
    return { again: true };
  }
  if (key === "prs:cancel" || !graph) {
    return {};
  }
  try {
    if (key === "prs:confirm" && confirm) {
      const done = (await ask($, `/api/prs/${confirm.kind}`, confirm.body)) as {
        said?: string;
        done?: string[];
        stopped?: { branch: string; files: string[] };
      };
      $.ui.toast(
        confirm.kind === "merge"
          ? `#${confirm.body.number}: ${done.said}`
          : done.stopped
            ? `The restack stopped at ${done.stopped.branch}, on a conflict in ${done.stopped.files.join(", ")}: nothing moved past it`
            : `Restacked ${done.done?.join(", ")}`
      );
      return { again: true };
    }
    if (kind === "merge") {
      const p = graph.prs.find((x) => x.number === Number(arg));
      const method = graph.method ?? "merge";
      return p?.sha
        ? {
            confirm: {
              kind: "merge",
              line: `Merge #${p.number} by ${method} once GitHub allows it, at its head ${p.sha.slice(0, 7)}?`,
              body: { number: p.number, method, sha: p.sha },
            },
          }
        : {};
    }
    if (kind === "restack") {
      const { plan, tag } = (await ask($, "/api/prs/restack", {
        branch: arg,
        dry: true,
      })) as {
        plan: {
          onto: string;
          steps: { branch: string; on: string; moves: string[] }[];
          dirty: string[];
        };
        tag: string;
      };
      if (plan.dirty.length) {
        $.ui.toast(
          `No restack: uncommitted changes in ${plan.dirty.join(", ")}`
        );
        return {};
      }
      const steps = plan.steps.map(
        (s) =>
          `${s.branch} on ${s.on}${s.moves.length ? `, ${s.moves.join(", ")} with it` : ""}`
      );
      return {
        confirm: {
          kind: "restack",
          line: `Restack onto ${plan.onto}'s new commits: ${steps.join("; ")}?`,
          body: { branch: arg, tag },
        },
      };
    }
  } catch (e) {
    $.ui.toast(
      `treefy app refused it: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  return {};
}

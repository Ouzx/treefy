import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { saveNote, saveReviewed, saveTaskLine } from "../shared/notes";

/** A repo of the workspace: its files, commits on main, tree docs, and its PRs open and merged. */
interface Spec {
  name: string;
  files: number;
  commits: number;
  docs: number;
  open: number;
  merged: number;
}

/** The workspace's top first, "", then its submodules: 5 repos, 100 PRs, some 12,000 commits. */
const SPECS: Spec[] = [
  { name: "harbor", files: 60, commits: 600, docs: 12, open: 8, merged: 8 },
  { name: "crane", files: 700, commits: 5000, docs: 24, open: 18, merged: 14 },
  { name: "quay", files: 500, commits: 3500, docs: 18, open: 14, merged: 10 },
  { name: "buoy", files: 250, commits: 2000, docs: 10, open: 8, merged: 6 },
  { name: "rope", files: 120, commits: 900, docs: 6, open: 8, merged: 6 },
];

/** The newest commit's time, in Unix seconds: dates count back from it, so every run makes the same commits. */
const NOW = Date.parse("2026-12-20T12:00:00Z") / 1000;
const DAY = 86_400;
const WHO = ["Ada", "Bo", "Cy", "Dee", "Eli", "Fay"];
const LONG = "src/ledger.ts";

/** Numbers that look random and are the same each run (mulberry32). */
function dice(seed: number) {
  let a = seed;
  return (n: number) => {
    a = (a + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
  };
}

const pathOf = (i: number) => `src/part${i % 25}/mod${i}.ts`;
/** A module of some 120 lines; `turn` changes a few of them, so each version differs from the one before. */
const moduleOf = (i: number, turn: number) =>
  Array.from({ length: 24 }, (_, k) => [
    `/** Step ${k} of module ${i}: takes a load, and says how much is left. */`,
    `export function step${i}x${k}(load: number, at = ${k === turn % 24 ? turn : k}) {`,
    `  const left = load - at * ${k + 1};`,
    `  return left > 0 ? left : ${k === (turn * 7) % 24 ? -turn : 0};`,
    "}",
  ])
    .flat()
    .join("\n");
const longOf = (turn: number) =>
  Array.from(
    { length: 20_000 },
    (_, k) =>
      `export const entry${k} = { id: ${k}, amount: ${k % 400 === turn % 400 ? turn : k}, note: "row ${k} of the ledger" };`
  ).join("\n");
/** A tree doc whose nodes name some modules; the root doc attaches every other. */
const docOf = (d: number, files: number, turn: number) =>
  [
    `# Flow ${d}`,
    "",
    "```tree",
    `Flow ${d}: how a load moves through part ${d}${turn ? `, turn ${turn}` : ""}`,
    ...Array.from({ length: 8 }, (_, k) => {
      const i = (d * 11 + k * 25) % files;
      return [
        `${k === 7 ? "└──" : "├──"} step ${k} takes the load (${pathOf(i)}#step${i}x${k})`,
        `${k === 7 ? "   " : "│  "}   says what is left → ${pathOf((i + 25) % files)}`,
      ];
    }).flat(),
    "```",
    "",
    `Part ${d} is read first when a load is late.`,
    "",
  ].join("\n");
const rootDoc = (name: string, docs: number, inner: string[]) =>
  [
    `# ${name}`,
    "",
    "```tree",
    `${name}: the flows of its parts`,
    ...[
      ...Array.from(
        { length: docs },
        (_, d) => `flow ${d} → [[docs/flow${d}]]`
      ),
      ...inner.map((n) => `${n} → [[${n}/docs/index]]`),
    ].map((l, i, all) => `${i === all.length - 1 ? "└──" : "├──"} ${l}`),
    "```",
    "",
  ].join("\n");

/** A PR as `gh pr list --json` prints one. */
type GhPr = Record<string, unknown> & {
  number: number;
  headRefName: string;
  state: string;
};

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf-8",
    maxBuffer: Infinity,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** One repo's history as `git fast-import` reads it: main, then its merged PRs and the open ones' branches; and the PRs gh lists. */
function history(spec: Spec, seed: number, inner: string[]) {
  const roll = dice(seed);
  const out: string[] = [];
  const blob = (path: string, text: string) =>
    out.push(
      `M 100644 inline ${path}`,
      `data ${Buffer.byteLength(text) + 1}`,
      text
    );
  let mark = 0;
  const commit = (ref: string, when: number, title: string, from?: string) => {
    const who = WHO[roll(WHO.length)]!;
    const by = `${who} <${who.toLowerCase()}@example.com> ${Math.round(when)} +0000`;
    out.push(
      `commit ${ref}`,
      `mark :${++mark}`,
      `author ${by}`,
      `committer ${by}`,
      `data ${Buffer.byteLength(title)}`,
      title,
      ...(from ? [`from ${from}`] : [])
    );
    return `:${mark}`;
  };
  const MAIN = "refs/heads/main";
  const step = (120 * DAY) / spec.commits;
  const at = (i: number) => NOW - 2 * DAY - (spec.commits - i) * step;
  let tip = commit(MAIN, at(0), `feat: ${spec.name} starts`);
  for (let i = 0; i < spec.files; i++) {
    blob(pathOf(i), moduleOf(i, 0));
  }
  blob(LONG, longOf(0));
  blob("docs/index.md", rootDoc(spec.name, spec.docs, inner));
  for (let d = 0; d < spec.docs; d++) {
    blob(`docs/flow${d}.md`, docOf(d, spec.files, 0));
  }
  for (let i = 1; i < spec.commits; i++) {
    tip = commit(
      MAIN,
      at(i),
      `fix(part${roll(25)}): load ${i} keeps its place`,
      tip
    );
    for (let k = 0; k <= roll(3); k++) {
      const f = roll(spec.files);
      blob(pathOf(f), moduleOf(f, i));
    }
    if (i % 250 === 0) {
      blob(LONG, longOf(i));
    }
  }
  const prs: GhPr[] = [];
  const change = (n: number, name: string, open: boolean) => {
    const when = NOW - (open ? 6 : 20) * DAY + n * 3600;
    // The first open one is big: 150 files and the long one
    const many =
      n === spec.merged + 1 ? Math.min(150, spec.files - 5) : 3 + roll(12);
    let head = tip;
    const files: string[] = [];
    for (let c = 0; c < 1 + roll(4); c++) {
      head = commit(
        `refs/heads/${name}`,
        when + c * 600,
        `feat(part${n}): ${name}, step ${c + 1}`,
        head
      );
      for (let k = 0; k < many; k++) {
        const f = (n * 13 + k * 3 + c) % spec.files;
        blob(pathOf(f), moduleOf(f, 9000 + n * 10 + c));
        files.push(pathOf(f));
      }
      if (many > 100) {
        blob(LONG, longOf(9000 + c));
        files.push(LONG);
      }
      const d = n % spec.docs;
      blob(`docs/flow${d}.md`, docOf(d, spec.files, n));
      files.push(`docs/flow${d}.md`);
    }
    const iso = (t: number) => new Date(t * 1000).toISOString();
    prs.push({
      number: n,
      title: `feat(part${n}): ${name}`,
      state: open ? "OPEN" : "MERGED",
      isDraft: open && n % 9 === 0,
      baseRefName: "main",
      headRefName: name,
      author: { login: WHO[n % WHO.length]!.toLowerCase() },
      createdAt: iso(when),
      mergedAt: open ? null : iso(when + DAY),
      closedAt: open ? null : iso(when + DAY),
      url: `https://github.com/example/${spec.name}/pull/${n}`,
      additions: many * 6,
      deletions: many * 5,
      files: [...new Set(files)].map((path) => ({ path })),
      body: `${docOf(n % spec.docs, spec.files, n)}\nStands on #${Math.max(1, n - 1)}.\n`,
      statusCheckRollup: Array.from({ length: 6 }, (_, k) => ({
        name: `check ${k}`,
        status: "COMPLETED",
        conclusion: k === 5 && n % 7 === 0 ? "FAILURE" : "SUCCESS",
        detailsUrl: `https://github.com/example/${spec.name}/actions/${n}`,
      })),
      reviewDecision: n % 4 === 0 ? "APPROVED" : "REVIEW_REQUIRED",
      mergeable: "MERGEABLE",
      mergeStateStatus: open ? "BLOCKED" : "UNKNOWN",
      updatedAt: iso(when + 7200),
      autoMergeRequest: null,
      isCrossRepository: false,
      labels: [],
    });
    return head;
  };
  for (let n = 1; n <= spec.merged; n++) {
    const head = change(n, `done/${spec.name}-${n}`, false);
    tip = commit(MAIN, NOW - (19 * DAY - n * 3600), `Merge #${n}`, tip);
    out.push(`merge ${head}`);
  }
  for (let n = spec.merged + 1; n <= spec.merged + spec.open; n++) {
    // Every third one is a task across the workspace: the same branch name in several repos
    change(n, n % 3 === 0 ? `wt/task-${n}` : `wt/${spec.name}-${n}`, true);
  }
  return { stream: `${out.join("\n")}\ndone\n`, prs };
}

/** What the stand-in gh answers, from the PRs' JSON beside it, after a network's wait; every call written to the log. */
const GH = `#!/bin/sh
[ -n "$TREEFY_BENCH_LOG" ] && printf 'gh %s\\n' "$*" >> "$TREEFY_BENCH_LOG"
sleep "\${TREEFY_BENCH_NET:-0.3}"
here=$(dirname "$0")
repo=$(basename "$(git config --get remote.origin.url)" .git)
case "$1 $2" in
  "pr list")
    case "$*" in *"--state open"*) cat "$here/$repo.open.json" ;; *) cat "$here/$repo.all.json" ;; esac ;;
  "pr view")
    if [ -f "$here/$repo.pr.$3.json" ]; then cat "$here/$repo.pr.$3.json"
    else name=$(printf %s "$3" | tr / _); cat "$here/$repo.pr.$name.json" 2>/dev/null || { echo "no pull requests found" >&2; exit 1; }; fi ;;
  "repo view")
    echo '{"viewerDefaultMergeMethod":"SQUASH","mergeCommitAllowed":true,"squashMergeAllowed":true,"rebaseMergeAllowed":true}' ;;
  "api graphql")
    echo '{"data":{"repository":{"open":{"totalCount":12},"merged":{"totalCount":9},"closed":{"totalCount":1}}}}' ;;
  *) echo "gh: not in the bench: $*" >&2; exit 1 ;;
esac
`;
/** git, each call written to the log first: put before the real one only to count, as its own start costs a little. */
const GIT = `#!/bin/sh
printf 'git %s\\n' "$*" >> "$TREEFY_BENCH_LOG"
exec ${execFileSync("sh", ["-c", "command -v git"], { encoding: "utf-8" }).trim()} "$@"
`;

/** A made-up workspace: its top folder, the folder of the stand-in gh, and of the git that counts. */
export interface Workspace {
  top: string;
  gh: string;
  counted: string;
  /** Its worktrees, by branch, where agents write. */
  trees: Record<string, string>;
}

/** Makes the workspace in an empty folder: each repo's history, its origin, its worktrees and some of your review in the store. */
export function workspace(dir: string): Workspace {
  Object.assign(process.env, {
    GIT_CONFIG_COUNT: "4",
    GIT_CONFIG_KEY_0: "user.name",
    GIT_CONFIG_VALUE_0: "Ada",
    GIT_CONFIG_KEY_1: "user.email",
    GIT_CONFIG_VALUE_1: "ada@example.com",
    GIT_CONFIG_KEY_2: "protocol.file.allow",
    GIT_CONFIG_VALUE_2: "always",
    GIT_CONFIG_KEY_3: "core.hooksPath",
    GIT_CONFIG_VALUE_3: "/dev/null",
  });
  const [gh, counted, origins] = ["gh", "git", "origins"].map((d) =>
    join(dir, d)
  ) as [string, string, string];
  for (const d of [gh, counted, origins]) {
    mkdirSync(d, { recursive: true });
  }
  writeFileSync(join(gh, "gh"), GH, { mode: 0o755 });
  writeFileSync(join(counted, "git"), GIT, { mode: 0o755 });
  const inner = SPECS.slice(1).map((s) => s.name);
  const all = SPECS.map((spec, i) => {
    const origin = join(origins, `${spec.name}.git`);
    mkdirSync(origin);
    git(origin, "init", "-q", "--bare", "-b", "main");
    const { stream, prs } = history(spec, i + 1, i ? [] : inner);
    execFileSync("git", ["-C", origin, "fast-import", "--quiet", "--done"], {
      input: stream,
      maxBuffer: Infinity,
    });
    const json = (name: string, x: unknown) =>
      writeFileSync(join(gh, `${spec.name}.${name}.json`), JSON.stringify(x));
    for (const p of prs) {
      p.headRefOid = git(origin, "rev-parse", String(p.headRefName));
      const view = { ...p, comments: [] };
      json(`pr.${p.number}`, view);
      json(`pr.${String(p.headRefName).replaceAll("/", "_")}`, view);
      if (p.state === "MERGED") {
        git(origin, "branch", "-q", "-D", String(p.headRefName));
      }
    }
    json("open", prs.filter((p) => p.state === "OPEN").reverse());
    json("all", [...prs].reverse());
    return { spec, origin, prs };
  });
  const top = join(dir, "harbor");
  git(dir, "clone", "-q", all[0]!.origin, top);
  writeFileSync(join(top, ".gitignore"), "worktrees/\nnode_modules/\n");
  for (const { spec, origin } of all.slice(1)) {
    git(top, "submodule", "--quiet", "add", origin, spec.name);
  }
  git(top, "add", "-A");
  git(top, "commit", "-qm", "chore: the workspace's repos");
  git(top, "push", "-q", "origin", "main");
  const trees: Record<string, string> = {};
  for (const [i, { spec, prs }] of all.entries()) {
    const at = i ? join(top, spec.name) : top;
    git(at, "checkout", "-q", "main");
    // Two of three open PRs have their branch here, a few of them checked out by an agent, one with uncommitted changes
    const here = prs.filter((p) => p.state === "OPEN" && p.number % 3 !== 1);
    for (const [k, p] of here.entries()) {
      const name = p.headRefName;
      git(at, "branch", "-q", "--track", name, `origin/${name}`);
      if (k < 3) {
        const tree = join(top, "worktrees", `wt-${spec.name}-${p.number}`);
        git(at, "worktree", "add", "-q", tree, name);
        trees[`${spec.name}:${name}`] = tree;
        if (k === 1) {
          writeFileSync(join(tree, pathOf(3)), moduleOf(3, 12_345));
        }
      }
    }
    // And two with no PR yet
    for (const k of [1, 2]) {
      const name = `wt/${spec.name}-new-${k}`;
      git(at, "branch", "-q", name, "main");
      const from = git(
        at,
        "commit-tree",
        "-p",
        "main",
        "-m",
        `feat: new ${k}`,
        `${here[k]!.headRefName}^{tree}`
      );
      git(at, "update-ref", `refs/heads/${name}`, from);
    }
  }
  // Your review so far: notes in three sessions, marks on a dozen changes, a line in the merge order for each open branch
  const store = join(top, ".git", "treefy");
  mkdirSync(store, { recursive: true });
  const open = all.flatMap(({ prs }) => prs.filter((p) => p.state === "OPEN"));
  for (let n = 0; n < 60; n++) {
    const created = new Date((NOW - n * 600) * 1000).toISOString();
    saveNote(store, {
      id: `n${n}`,
      session: `s${n % 3}`,
      entry: `branch:${open[n % open.length]!.headRefName}`,
      at: { file: pathOf(n), lines: [1, 5] },
      text: `Note ${n}: say why this load keeps its place.`,
      created,
      ...(n % 2 && { resolved: created, reply: "Done." }),
    });
  }
  for (const [n, p] of open.entries()) {
    const entry = `branch:${p.headRefName}`;
    if (n < 12) {
      const keys = Array.from({ length: 40 }, (_, k) => `k${n}-${k}`);
      const at = new Date(NOW * 1000).toISOString();
      saveReviewed(store, "", (entries) => ({
        ...entries,
        [entry]: {
          marks: keys,
          marked: Object.fromEntries(keys.map((k) => [k, { rev: "r", at }])),
          answers: {},
        },
      }));
    }
    saveTaskLine(store, {
      entry,
      says: `Loads of part ${n} keep their place.`,
      after: [],
      repos: [],
      written: new Date(NOW * 1000).toISOString(),
    });
  }
  return { top, gh, counted, trees };
}

/**
 * The page's made-up repos, each a project of its own in a language of its own, so no two parts show the same example. Their trees
 * are messages (review_tree, flow_tree, hook_tree, ingest_tree, parts_tree, claude_tree, short_*_tree), written in the treefy format
 * and drawn by treefy's own core; here are their code, which nodes each line or change belongs to (by the nodes' order in those
 * trees), and the calls of a pre-review. Every name is made up; nothing here comes from real work.
 *
 * - shoebox (TypeScript), a photo backup app: the hero's review story, the map of PRs, the reply, the notes.
 * - moorline (Rust), a CLI that ships static sites to your own servers: how it loads its config, the flow beside its code.
 * - orders-api (Go), a shop's order service: a payment webhook taught to apply each event once, read by Review, the Wizard and Diff.
 * - meter-ingest (Python), a nightly pipeline of smart meters' readings: bad readings sent to a dead-letter queue, read three ways.
 */

import type { Call } from "@/shared/tree/tree.ts";

export interface CodeLine {
  /** Its number in the file after the change; none for a removed line. */
  n?: number;
  /** Its number before the change; none for an added line. */
  was?: number;
  mark?: "+" | "-";
  /** Unchanged lines left out here, as the app's bar between two parts of a change says. */
  more?: number;
  text: string;
  /** The nodes whose code holds it, by their index in the tree. */
  nodes: number[];
}

export interface CodeFile {
  path: string;
  lines: CodeLine[];
}

/** A made-up repo, and the language it is written in. */
export interface Repo {
  name: string;
  language: string;
}

/** A file's lines from `from` on, each with the nodes whose code holds it; the lines above it left out, as a bar says. */
const file = (
  path: string,
  nodes: number[][],
  text: string,
  from = 1
): CodeFile => ({
  lines: [
    ...(from > 1 ? [{ more: from - 1, nodes: [], text: "" }] : []),
    ...text
      .trim()
      .split("\n")
      .map((line, i) => ({ n: from + i, nodes: nodes[i] ?? [], text: line })),
  ],
  path,
});

export interface Change {
  id: string;
  path: string;
  /** The lines it covers, as the app names a change: "Lines 1–9". */
  at: string;
  /** The nodes that explain it; none for code no node explains, which is flagged, or for tests, which need none. */
  nodes: number[];
  lines: CodeLine[];
  tests?: true;
}

const hunk = (
  spec: (
    | [
        mark: "" | "+" | "-",
        was: number | undefined,
        n: number | undefined,
        text: string,
      ]
    | number
  )[]
): CodeLine[] =>
  spec.map((line) =>
    typeof line === "number"
      ? { more: line, nodes: [], text: "" }
      : {
          ...(line[0] && { mark: line[0] }),
          ...(line[2] !== undefined && { n: line[2] }),
          ...(line[1] !== undefined && { was: line[1] }),
          nodes: [],
          text: line[3],
        }
  );

/** Lines a change added, numbered from `from`. */
const added = (from: number, text: string): CodeLine[] =>
  hunk(
    text
      .trim()
      .split("\n")
      .map((line, i) => ["+", undefined, from + i, line])
  );

/** A change a review view reads: its repo, branch and PR, its flow's tree doc, its code, and a dot's kind by node. */
export interface Reviewed {
  repo: Repo;
  branch: string;
  pr: number;
  doc: string;
  changes: Change[];
  /** A dot's kind by node: `code`, a node whose words stayed while the code it names changed. */
  kinds: Record<number, string>;
}

// shoebox: the hero's review story (review_tree), kept as the owner chose

/** The change's code, each part under the nodes that explain it. */
const backoffChanges: Change[] = [
  {
    at: "1–10",
    id: "delay",
    lines: [
      ...hunk([
        ["+", undefined, 1, "export const delay = (attempt: number) =>"],
        ["+", undefined, 2, "  Math.min(30_000, 500 * 2 ** attempt);"],
        ["+", undefined, 3, ""],
        5,
        ["", 6, 9, "    if (await run()) return true;"],
        ["-", 7, undefined, "    await sleep(1000);"],
        ["+", undefined, 10, "    await sleep(delay(attempt));"],
      ]),
    ],
    nodes: [1, 2, 3],
    path: "src/retry.ts",
  },
  {
    at: "1–6",
    id: "online",
    lines: added(
      1,
      `
export const online = () =>
  navigator.onLine
    ? Promise.resolve()
    : new Promise((ok) =>
        addEventListener("online", ok, { once: true })
      );`
    ),
    nodes: [4],
    path: "src/net.ts",
  },
  {
    at: "1–2",
    id: "log",
    lines: added(
      1,
      `
export const debug = (...parts: unknown[]) =>
  import.meta.env.DEV && console.debug("[shoebox]", ...parts);`
    ),
    nodes: [],
    path: "src/log.ts",
  },
];

// moorline: how the CLI loads its config (flow_tree), the flow beside its code

/**
 * The code the flow names, every line the root's (0), the whole flow: default is node 1, find_file 2 (its options 3, 4 and 5),
 * Config.from_file 6 (an unknown key, 7), apply 9, token 10. Node 8 names from_env, which the code calls apply_env now: it is stale,
 * so its lines are the root's alone.
 */
export const flowCode: CodeFile[] = [
  file(
    "src/config.rs",
    [
      [0],
      [0],
      [0],
      [0],
      [0, 6, 7],
      [0],
      [0],
      [0],
      [0],
      [0],
      [0],
      [0, 1],
      [0, 1],
      [0, 1],
      [0, 1],
      [0, 1],
      [0],
      [0, 2],
      [0, 2, 3],
      [0, 2, 4],
      [0, 2, 5],
      [0, 2, 5],
      [0, 2],
      [0],
      [0],
      [0, 6],
      [0, 6],
      [0, 6, 7],
      [0, 6],
      [0],
      [0],
      [0],
      [0],
      [0],
      [0],
      [0],
      [0],
      [0],
    ],
    `
use std::{env, fs, path::{Path, PathBuf}};
use crate::{cli::Args, env::apply_env, error::ConfigError};

#[derive(Debug, serde::Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    pub target: String,
    pub parallel: usize,
    pub keep_releases: u32,
}

impl Default for Config {
    fn default() -> Self {
        Self { target: "staging".into(), parallel: 4, keep_releases: 5 }
    }
}

pub fn find_file(flag: Option<&Path>) -> Option<PathBuf> {
    flag.map(Path::to_path_buf)
        .or_else(|| env::var_os("MOORLINE_CONFIG").map(PathBuf::from))
        .or_else(|| Some(PathBuf::from("moorline.toml")).filter(|p| p.exists()))
        .or_else(|| dirs::config_dir().map(|d| d.join("moorline/config.toml")))
}

impl Config {
    pub fn from_file(path: &Path) -> Result<Self, ConfigError> {
        let text = fs::read_to_string(path)?;
        toml::from_str(&text).map_err(|err| ConfigError::at(path, err))
    }
}

pub fn load(args: &Args) -> Result<Config, ConfigError> {
    let config = match find_file(args.config.as_deref()) {
        Some(path) => Config::from_file(&path)?,
        None => Config::default(),
    };
    Ok(args.apply(apply_env(config)?))
}
`
  ),
  file(
    "src/env.rs",
    Array.from({ length: 9 }, () => [0]),
    `
pub fn apply_env(mut config: Config) -> Result<Config, ConfigError> {
    if let Ok(target) = env::var("MOORLINE_TARGET") {
        config.target = target;
    }
    if let Ok(n) = env::var("MOORLINE_PARALLEL") {
        config.parallel = n.parse()?;
    }
    Ok(config)
}
`,
    5
  ),
  file(
    "src/cli.rs",
    Array.from({ length: 9 }, () => [0, 9]),
    `
impl Args {
    pub fn apply(&self, mut config: Config) -> Config {
        if let Some(target) = &self.target {
            config.target = target.clone();
        }
        config.parallel = self.parallel.unwrap_or(config.parallel);
        config
    }
}
`,
    21
  ),
  file(
    "src/secret.rs",
    Array.from({ length: 8 }, () => [0, 10]),
    `
pub fn token() -> Result<String, ConfigError> {
    if let Ok(token) = env::var("MOORLINE_TOKEN") {
        return Ok(token);
    }
    keyring::Entry::new("moorline", "deploy")?
        .get_password()
        .map_err(|_| ConfigError::NoToken)
}
`,
    4
  ),
];

/** The flow's stale node: it names a symbol the code no longer has. */
export const flowStale = 8;

// orders-api: the webhook applies each payment event once (hook_tree), read by Review, the Wizard and Diff

const hookChanges: Change[] = [
  {
    at: "41–48",
    id: "apply",
    lines: hunk([
      [
        "",
        41,
        41,
        "func (h *Handler) apply(ctx context.Context, evt Event) error {",
      ],
      ["-", 42, undefined, "    return h.dispatch(ctx, h.db, evt)"],
      ["+", undefined, 42, "    return h.inTx(ctx, func(tx *sql.Tx) error {"],
      [
        "+",
        undefined,
        43,
        "        fresh, err := store.Remember(ctx, tx, evt.ID)",
      ],
      ["+", undefined, 44, "        if err != nil || !fresh {"],
      ["+", undefined, 45, "            return err"],
      ["+", undefined, 46, "        }"],
      ["+", undefined, 47, "        return h.dispatch(ctx, tx, evt)"],
      ["+", undefined, 48, "    })"],
    ]),
    nodes: [2, 3],
    path: "webhook/handler.go",
  },
  {
    at: "31–41",
    id: "events",
    lines: added(
      31,
      `
const keepFor = time.Hour

// Remember stores an event's id, and says whether it is new.
func Remember(ctx context.Context, tx *sql.Tx, id string) (bool, error) {
    res, err := tx.ExecContext(ctx, insertSeen, id, time.Now().Add(keepFor))
    if err != nil {
        return false, err
    }
    n, err := res.RowsAffected()
    return n == 1, err
}`
    ),
    nodes: [4, 5],
    path: "store/events.go",
  },
  {
    at: "1–8",
    id: "test",
    lines: added(
      1,
      `
func TestApplyTwice(t *testing.T) {
    h, evt := newHandler(t), paid("evt_1", "ord_42")
    h.apply(ctx, evt)
    h.apply(ctx, evt)
    if n := h.timesPaid("ord_42"); n != 1 {
        t.Fatalf("paid %d times, want 1", n)
    }
}`
    ),
    nodes: [],
    path: "webhook/apply_test.go",
    tests: true,
  },
  {
    at: "30–31",
    id: "debug",
    lines: hunk([
      ["", 30, 30, '    mux.Handle("/webhooks/payments", hooks)'],
      [
        "+",
        undefined,
        31,
        '    mux.HandleFunc("/debug/events", hooks.DumpEvents)',
      ],
    ]),
    nodes: [],
    path: "cmd/server/main.go",
  },
];

/** Why a call says what it says: its words' message, hook_why_<why>. */
export type Why = "tx" | "repeat" | "hour" | "twice" | "debug";

/**
 * A fresh agent's pre-review of the webhook's change, as the review demo marks it beside your checks: its calls by place, the flow's
 * nodes (by their order in hook_tree) and the changes (by id). The Wizard's order and Diff show the same calls.
 */
export const preReview: {
  nodes: Record<number, { call: Call; why: Why }>;
  changes: Record<string, { call: Call; why: Why }>;
} = {
  changes: {
    apply: { call: "✓", why: "tx" },
    debug: { call: "✗", why: "debug" },
    events: { call: "✗", why: "hour" },
    test: { call: "?", why: "twice" },
  },
  nodes: {
    3: { call: "✓", why: "tx" },
    4: { call: "?", why: "repeat" },
    5: { call: "✗", why: "hour" },
  },
};

// meter-ingest: bad readings to a dead-letter queue (ingest_tree), one change laid out three ways

/** One part of the change, as the core-idea section lays it out three ways. */
export interface Part {
  id: string;
  path: string;
  /** The lines it covers. */
  at: string;
  lines: CodeLine[];
  /** Its place A to Z, by flow and on the agent's tour; none by flow, it isn't in that layout (the doc's change is the flow). */
  az: number;
  flow?: number;
  tour: number;
  /** The nodes of the flow (ingest_tree) that explain it; none, no node does: tests, or code that is flagged. */
  nodes?: number[];
  tests?: true;
  /** A file the change adds. */
  added?: true;
}

/** The change's seven parts, in six files. */
export const parts: Part[] = [
  {
    at: "4–6",
    az: 1,
    id: "doc",
    lines: hunk([
      [
        "",
        3,
        3,
        "├── 2. parse and check each reading → ingest/parse.py#parse_row",
      ],
      ["-", 4, undefined, "│   └── a bad reading → fail the night"],
      [
        "+",
        undefined,
        4,
        "│   └── a bad reading → the dead-letter queue, and go on → ingest/deadletter.py#park",
      ],
      [
        "+",
        undefined,
        5,
        "│       └── over 1% of them → fail the night, page whoever is on call → ingest/run.py#check_parked",
      ],
    ]),
    path: "docs/ingest.md",
    tour: 1,
  },
  {
    added: true,
    at: "1–6",
    az: 2,
    flow: 3,
    id: "park",
    lines: added(
      1,
      `
from .queues import dead_letters


def park(row: dict, reason: str, run_id: str) -> None:
    """Send a reading the checks refused, and why, to the dead-letter queue."""
    dead_letters.publish({"run": run_id, "row": row, "reason": reason})`
    ),
    nodes: [4],
    path: "ingest/deadletter.py",
    tour: 2,
  },
  {
    at: "42–46",
    az: 3,
    flow: 2,
    id: "parse",
    lines: hunk([
      ["", 42, 42, "        reading = Reading.from_row(row)"],
      ["-", 43, undefined, "    except ValueError:"],
      ["-", 44, undefined, "        raise"],
      ["+", undefined, 43, "    except ValueError as err:"],
      ["+", undefined, 44, "        park(row, str(err), run_id)"],
      ["+", undefined, 45, "        return None"],
    ]),
    nodes: [2],
    path: "ingest/parse.py",
    tour: 3,
  },
  {
    at: "12–17",
    az: 4,
    flow: 4,
    id: "limit",
    lines: added(
      12,
      `
MAX_PARKED = 0.01


def check_parked(parked: int, total: int) -> None:
    if total and parked / total > MAX_PARKED:
        raise TooManyParked(f"{parked} of {total} readings parked")`
    ),
    nodes: [5],
    path: "ingest/run.py",
    tour: 4,
  },
  {
    at: "67–68",
    az: 5,
    flow: 1,
    id: "night",
    lines: hunk([
      ["", 67, 67, "    loaded = load_batch(good)"],
      [
        "+",
        undefined,
        68,
        "    check_parked(len(rows) - len(good), len(rows))",
      ],
    ]),
    nodes: [0],
    path: "ingest/run.py",
    tour: 5,
  },
  {
    at: "9",
    az: 6,
    flow: 6,
    id: "schedule",
    lines: hunk([
      ["-", 9, undefined, 'NIGHTLY = "0 2 * * *"'],
      ["+", undefined, 9, 'NIGHTLY = "*/5 * * * *"'],
    ]),
    nodes: [],
    path: "ingest/schedule.py",
    tour: 7,
  },
  {
    added: true,
    at: "1–5",
    az: 7,
    flow: 5,
    id: "test",
    lines: added(
      1,
      `
def test_a_bad_reading_is_parked(queues, warehouse):
    run_night([good_row(), {"meter": "M-1042", "kwh": "n/a"}])

    assert warehouse.count("readings") == 1
    assert queues.dead_letters.size() == 1`
    ),
    nodes: [],
    path: "tests/test_deadletter.py",
    tests: true,
    tour: 6,
  },
];

/** The change's parts by flow, as the app's review lists them: each a change under the nodes that explain it. */
const ingestChanges: Change[] = parts
  .filter((part) => part.flow !== undefined)
  .toSorted((a, b) => (a.flow ?? 0) - (b.flow ?? 0))
  .map(({ at, id, lines, nodes = [], path, tests }) => ({
    at,
    id,
    lines,
    nodes,
    path,
    ...(tests && { tests }),
  }));

/** Each review a review view reads, by the sample it shows. */
export const reviews = {
  backoff: {
    branch: "wt/backoff",
    changes: backoffChanges,
    doc: "docs/retry.md",
    kinds: { 3: "code" },
    pr: 41,
    repo: { language: "TypeScript", name: "shoebox" },
  },
  hook: {
    branch: "wt/idempotency",
    changes: hookChanges,
    doc: "docs/webhooks.md",
    kinds: {},
    pr: 212,
    repo: { language: "Go", name: "orders-api" },
  },
  ingest: {
    branch: "wt/dead-letter",
    changes: ingestChanges,
    doc: "docs/ingest.md",
    kinds: {},
    pr: 87,
    repo: { language: "Python", name: "meter-ingest" },
  },
} satisfies Record<string, Reviewed>;

export type Sample = keyof typeof reviews;

/** The flow demo's repo. */
export const flowRepo: Repo = { language: "Rust", name: "moorline" };

/** The PR atlas: main, and each PR on its own colored line, stacks continuing along it. */
export interface Station {
  id: string;
  /** Its number, or none for a branch with no PR. */
  pr?: number;
  /** Its title's message: atlas_pr_<n>, or atlas_branch_<name>. */
  title: string;
  branch: string;
  who: string;
  state: "open" | "draft" | "local" | "merged";
  /** Its line's color, 0 to 6, as the atlas gives each line one. */
  hue: number;
  x: number;
  y: number;
  /** Below its marker rather than above. */
  below?: boolean;
  checks?: "pass" | "fail" | "pending";
  clash?: boolean;
  restack?: boolean;
}

export const stations: Station[] = [
  {
    below: true,
    branch: "wt/states",
    hue: 3,
    id: "s36",
    pr: 36,
    state: "merged",
    title: "atlas_pr_36",
    who: "Noor",
    x: 168,
    y: 262,
  },
  {
    branch: "wt/backoff",
    checks: "pass",
    hue: 0,
    id: "s41",
    pr: 41,
    state: "open",
    title: "atlas_pr_41",
    who: "claude",
    x: 292,
    y: 112,
  },
  {
    branch: "wt/jitter",
    hue: 0,
    id: "s42",
    pr: 42,
    state: "draft",
    title: "atlas_pr_42",
    who: "claude",
    x: 500,
    y: 112,
  },
  {
    below: true,
    branch: "wt/resume",
    checks: "pending",
    clash: true,
    hue: 1,
    id: "s38",
    pr: 38,
    state: "open",
    title: "atlas_pr_38",
    who: "Ada",
    x: 400,
    y: 262,
  },
  {
    below: true,
    branch: "wt/progress",
    checks: "fail",
    hue: 1,
    id: "s43",
    pr: 43,
    restack: true,
    state: "open",
    title: "atlas_pr_43",
    who: "claude",
    x: 616,
    y: 262,
  },
  {
    branch: "wt/thumbs",
    hue: 2,
    id: "thumbs",
    state: "local",
    title: "atlas_branch_thumbs",
    who: "Kemal",
    x: 680,
    y: 40,
  },
];

/** Each line: where it leaves main, its stations in order, and whether it runs on to now or merged back. */
export const lines = [
  { from: 96, hue: 3, ids: ["s36"], merged: 268, y: 262 },
  { from: 220, hue: 0, ids: ["s41", "s42"], y: 112 },
  { from: 330, hue: 1, ids: ["s38", "s43"], y: 262 },
  { from: 606, hue: 2, ids: ["thumbs"], y: 40 },
];

/**
 * What each line of the shorter section's trees stands for: by the node's place in its tree (and `flag`, the PR's flag), the parts
 * of the agent's wall of text it says (the messages short_*_wall, cut at each |). A part no line names is what the tree left out.
 */
export const shortened: Record<
  "reply" | "doc" | "pr",
  Record<string, number[]>
> = {
  doc: { 0: [0], 1: [1], 2: [1], 3: [2], 4: [3], 5: [4] },
  pr: { 0: [0], 1: [1], 2: [1], 4: [2], flag: [3] },
  reply: { 0: [0], 1: [1, 2], 2: [3], 3: [4], 4: [5] },
};

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { io } from "./shared/io";
import { home, savePrereview, saveTour } from "./shared/notes";
import { snapshotData } from "./snapshot";

/**
 * The app's tour runs on this: tea-timer, a small made-up repo, as a snapshot holds it (app/sample.json). Its tree docs, a branch
 * to review with a tour its agent wrote, made with fixed dates and author, so the same code writes the same file.
 */

const TREES = {
  "docs/index.md": `# tea-timer

\`\`\`tree
tea-timer: brews a cup on time, and tells you when it's ready
├── brewing a cup → [[docs/brew]]
└── telling you it's ready → [[docs/notify]]
\`\`\`

The root tree: every flow hangs under one of its nodes.
`,
  "docs/brew.md": `# Brewing a cup

\`\`\`tree
Brewing a cup: the tea picked, the water heated, the leaves steeped on time (src/brew.ts#brew)
├── 1. pick the tea → its steep time and its water's heat → src/teas.ts#teaOf
├── 2. heat the water → to the tea's heat, never boiling a green → src/kettle.ts#heat
└── 3. steep → a timer for the tea's time, then the cup is ready → src/timer.ts#steep
      a cup left past its time turns bitter: the timer never runs over
\`\`\`

## steep

The timer counts down from the tea's time and calls back once, when the cup is ready.
`,
  "docs/notify.md": `# Telling you it's ready

\`\`\`tree
Telling you it's ready: a chime and a note on the screen (src/notify.ts#notify)
├── a chime → src/notify.ts#chime
└── a note on the screen → src/notify.ts#banner
\`\`\`
`,
};

const CODE = {
  "README.md":
    "# tea-timer\n\nBrews a cup on time. A made-up repo, the sample treefy's tour runs on.\n",
  "src/teas.ts": `export interface Tea {
  name: string;
  /** Seconds to steep. */
  steep: number;
  /** The water's heat, in °C. */
  heat: number;
}

const TEAS: Tea[] = [
  { name: "green", steep: 120, heat: 80 },
  { name: "black", steep: 240, heat: 95 },
  { name: "rooibos", steep: 360, heat: 100 },
];

export function teaOf(name: string): Tea {
  const tea = TEAS.find((t) => t.name === name);
  if (!tea) {
    throw new Error(\`no tea named \${name}\`);
  }
  return tea;
}
`,
  "src/kettle.ts": `export async function heat(to: number) {
  // A kettle that boils stops at the heat asked for
  return Math.min(to, 100);
}
`,
  "src/timer.ts": `export function steep(seconds: number, ready: () => void) {
  return setTimeout(ready, seconds * 1000);
}
`,
  "src/notify.ts": `export function chime() {
  return "ding";
}

export function banner(text: string) {
  return \`☕ \${text}\`;
}

export function notify(tea: string) {
  return [chime(), banner(\`Your \${tea} is ready\`)];
}
`,
  "src/brew.ts": `import { heat } from "./kettle";
import { notify } from "./notify";
import { teaOf } from "./teas";
import { steep } from "./timer";

export async function brew(name: string) {
  const tea = teaOf(name);
  await heat(tea.heat);
  steep(tea.steep, () => notify(tea.name));
}
`,
};

// The branch: a reminder a minute before the cup is ready, with its node; and a log no node explains, which the review flags
const BRANCH = {
  "src/timer.ts": `/** Seconds before the end that the reminder comes. */
export const SOON = 60;

export function steep(seconds: number, ready: () => void, soon?: () => void) {
  if (soon && seconds > SOON) {
    setTimeout(soon, (seconds - SOON) * 1000);
  }
  return setTimeout(ready, seconds * 1000);
}
`,
  "src/notify.ts": `export function chime() {
  return "ding";
}

export function banner(text: string) {
  return \`☕ \${text}\`;
}

export function notify(tea: string) {
  return [chime(), banner(\`Your \${tea} is ready\`)];
}

export function remind(tea: string) {
  return banner(\`Your \${tea} is ready in a minute\`);
}
`,
  "src/brew.ts": `import { heat } from "./kettle";
import { log } from "./log";
import { notify, remind } from "./notify";
import { teaOf } from "./teas";
import { steep } from "./timer";

export async function brew(name: string) {
  const tea = teaOf(name);
  log(\`brewing \${tea.name}\`);
  await heat(tea.heat);
  steep(
    tea.steep,
    () => notify(tea.name),
    () => remind(tea.name)
  );
}
`,
  "src/log.ts": `export const log = (line: string) => console.log(\`[tea] \${line}\`);
`,
  "docs/brew.md": TREES["docs/brew.md"].replace(
    "      a cup left past its time turns bitter: the timer never runs over\n",
    "      a cup left past its time turns bitter: the timer never runs over\n      a minute before, a reminder (src/timer.ts#SOON, src/notify.ts#remind)\n"
  ),
};

/** Writes the made-up repo in a folder, and gives the sample's JSON; given `keep`, the repo is made in that folder and kept. */
export async function sample(keep?: string) {
  const top = join(
    keep ?? mkdtempSync(join(tmpdir(), "treefy-sample-")),
    "tea-timer"
  );
  // Made the same way on any machine: its config, author and dates fixed; in its own folder, whatever git folder and index a git
  // hook's environment names (a push from a linked worktree), which would take its commits
  const env = {
    ...process.env,
    GIT_DIR: undefined,
    GIT_INDEX_FILE: undefined,
    GIT_WORK_TREE: undefined,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Robin Ash",
    GIT_AUTHOR_EMAIL: "robin@example.com",
    GIT_COMMITTER_NAME: "Robin Ash",
    GIT_COMMITTER_EMAIL: "robin@example.com",
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", top, ...args], { env, stdio: "pipe" });
  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(top, path)), { recursive: true });
      writeFileSync(join(top, path), text);
    }
  };
  let day = 0;
  const commit = (files: Record<string, string>, message: string) => {
    write(files);
    git("add", "-A");
    const at = `2026-11-${String(20 + day++).padStart(2, "0")}T10:00:00Z`;
    execFileSync("git", ["-C", top, "commit", "-qm", message], {
      env: { ...env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
      stdio: "pipe",
    });
  };
  // The core's git calls too, whatever this machine's own config says
  const keys = [
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_NOSYSTEM",
    "GIT_DIR",
    "GIT_INDEX_FILE",
    "GIT_WORK_TREE",
  ] as const;
  const was = keys.map((k) => [k, process.env[k]] as const);
  for (const k of keys) {
    delete process.env[k];
  }
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  });
  try {
    mkdirSync(top, { recursive: true });
    git("init", "-q", "-b", "main");
    commit(CODE, "feat: brew a cup of tea on time");
    commit(TREES, "docs: the flows as tree docs");
    git("switch", "-q", "-c", "wt/steep-alarm");
    commit(BRANCH, "feat: a reminder a minute before the cup is ready");
    git("switch", "-q", "main");
    const { store } = await home(io, top);
    saveTour(store, {
      entry: "branch:wt/steep-alarm",
      title: "A reminder before the cup is ready",
      intro: "Read the timer first, then where the reminder is shown.",
      steps: [
        {
          title: "The timer calls back a minute early",
          at: { file: "src/timer.ts", lines: [1, 9] },
          text: "`steep` takes a second callback and calls it `SOON` seconds before the end. Check a short steep gets no reminder.",
        },
        {
          title: "The reminder's words",
          at: { file: "src/notify.ts", lines: [13, 15] },
          text: "`remind` reuses the banner. Is a minute the right lead for every tea?",
        },
        {
          title: "Its node in the flow",
          at: { doc: "docs/brew.md", node: "steep" },
          text: "The steep node names the reminder now.",
        },
      ],
      written: "2026-11-22T11:00:00.000Z",
    });
    // A fresh agent's calls on it, so the tour can show them beside your checks
    savePrereview(store, {
      entry: "branch:wt/steep-alarm",
      title: "A fresh look at the reminder",
      steps: [
        {
          title: "The steep node names the reminder",
          at: { doc: "docs/brew.md", node: "steep" },
          text: "Its line says what the timer does now.",
          call: "✓",
        },
        {
          title: "A steep shorter than the lead",
          at: { file: "src/timer.ts", lines: [1, 9] },
          text: "A green's two minutes get the reminder at one; a steep shorter than a minute would get it at once.",
          call: "?",
        },
      ],
      written: "2026-11-22T11:05:00.000Z",
    });
    return await snapshotData(io, [top], { commits: 4 });
  } finally {
    if (!keep) {
      rmSync(dirname(top), { recursive: true, force: true });
    }
    for (const [k, v] of was) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

// bun apps/local/sample.ts: writes app/sample.json
if (import.meta.main) {
  writeFileSync(
    join(import.meta.dirname, "app", "sample.json"),
    await sample()
  );
}

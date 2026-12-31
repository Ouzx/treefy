import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

import { fresh } from "../build";
import { saveTaskLine, savePrereview, saveTour } from "../shared/notes";
import { bakehouse } from "./bakehouse";

const local = join(import.meta.dirname, "..");

/** A picture that can be drawn: grey, `wide` by `high` px. */
function png(wide: number, high: number) {
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [long, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    long.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([long, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(wide);
  head.writeUInt32BE(high, 4);
  // 8 bits a pixel, grey; each row after a byte that says it's written plain
  head[8] = 8;
  const rows = Array.from({ length: high }, () =>
    Buffer.concat([Buffer.alloc(1), Buffer.alloc(wide, 160)])
  );
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    part("IHDR", head),
    part("IDAT", deflateSync(Buffer.concat(rows))),
    part("IEND", Buffer.alloc(0)),
  ]);
}

/** Before the checks: the app built when its build is old, once for every worker. */
export default function build() {
  if (!fresh()) {
    execFileSync("node", ["build.ts"], { cwd: local, stdio: "inherit" });
  }
}

/** The made repos' stores, and where a copy of each is kept as it came. */
const stores = () => {
  const { env } = process;
  return [
    join(env.TREEFY_E2E_HOME!, "tea-timer"),
    ...["API", "BAKEHOUSE", "FERRY", "QUAY", "ROOT", "TEAPOT", "WEB"].map(
      (x) => env[`TREEFY_E2E_${x}`]!
    ),
  ].map((repo, i) => ({
    came: join(env.TREEFY_E2E_HOME!, "came", String(i)),
    store: join(repo, ".git/treefy"),
  }));
};
/** Puts back what the stores held at first, notes, marks, lines and titles; what's only a copy of git's stays. */
export function restore() {
  for (const { came, store } of stores()) {
    for (const kept of existsSync(store) ? readdirSync(store) : []) {
      if (kept !== "cache") {
        rmSync(join(store, kept), { force: true, recursive: true });
      }
    }
    if (existsSync(came)) {
      cpSync(came, store, { recursive: true });
    }
  }
}

/**
 * The sample a worker's checks run on: the app's tour sample (sample.ts) in a folder of its own, with a branch that adds a long file
 * under the steep node, as a migration's snapshot would; then a server on it, its link handed to the tests. What it returns stops the
 * server and removes the folder.
 */
export async function serve() {
  const dir = mkdtempSync(join(tmpdir(), "treefy-e2e-"));
  execFileSync(
    "bun",
    [
      "-e",
      `import { sample } from "./sample.ts"; await sample(${JSON.stringify(dir)});`,
    ],
    { cwd: local }
  );
  const repo = join(dir, "tea-timer");
  // Each commit on a fixed day, a minute after the one before: Overview says how long ago each was, by the tests' own fixed clock
  let minute = 0;
  const git = (...args: string[]) => {
    const at = `2026-11-28T10:${String(minute).padStart(2, "0")}:00Z`;
    minute += args[0] === "commit" ? 1 : 0;
    return execFileSync(
      "git",
      [
        "-C",
        repo,
        "-c",
        "user.name=Sample",
        "-c",
        "user.email=sample@example.com",
        ...args,
      ],
      { env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } }
    );
  };
  git("checkout", "-q", "-b", "wt/big", "wt/steep-alarm");
  const rows = ["{", ' "tables": {'];
  for (let i = 0; i < 1450; i++) {
    rows.push(
      `  "public.t${i}": {`,
      `   "name": "t${i}",`,
      '   "schema": "public",',
      '   "values": ["a", "b"]',
      i === 1449 ? "  }" : "  },"
    );
  }
  rows.push(" }", "}");
  execFileSync("mkdir", ["-p", join(repo, "src/meta")]);
  writeFileSync(join(repo, "src/meta/snapshot.json"), `${rows.join("\n")}\n`);
  const brew = join(repo, "docs/brew.md");
  writeFileSync(
    brew,
    readFileSync(brew, "utf-8").replace(
      "      a minute before, a reminder (src/timer.ts#SOON, src/notify.ts#remind)\n",
      "      a minute before, a reminder (src/timer.ts#SOON, src/notify.ts#remind)\n      its record kept → src/meta/snapshot.json\n"
    )
  );
  git("add", "-A");
  git("commit", "-qm", "feat: a big record");
  // A long file changed in its middle, commits on no branch so no list shows them: reviewed one at a time, commit:<rev>
  git("checkout", "-q", "--detach", "main");
  const steps = Array.from(
    { length: 400 },
    (_, i) => `export const step${i + 1} = (n: number) => n + ${i + 1};`
  );
  writeFileSync(join(repo, "src/steps.ts"), `${steps.join("\n")}\n`);
  git("add", "-A");
  git("commit", "-qm", "feat: the brew's steps");
  steps[199] = "export const step200 = (n: number) => n * 2;";
  writeFileSync(join(repo, "src/steps.ts"), `${steps.join("\n")}\n`);
  git("commit", "-qam", "feat: step 200 doubles");
  process.env.TREEFY_E2E_LONG = String(git("rev-parse", "HEAD")).trim();
  // Then two changes far apart in it, one card of two parts read whole
  steps[29] = "export const step30 = (n: number) => n * 3;";
  steps[369] = "export const step370 = (n: number) => n * 4;";
  writeFileSync(join(repo, "src/steps.ts"), `${steps.join("\n")}\n`);
  git("commit", "-qam", "feat: steps 30 and 370 multiply");
  process.env.TREEFY_E2E_TWO = String(git("rev-parse", "HEAD")).trim();
  // And one line near its end, whose mark sits at the foot of the card's minimap
  steps[394] = "export const step395 = (n: number) => n * 5;";
  writeFileSync(join(repo, "src/steps.ts"), `${steps.join("\n")}\n`);
  git("commit", "-qam", "feat: step 395 multiplies");
  process.env.TREEFY_E2E_END = String(git("rev-parse", "HEAD")).trim();
  // A guide of long lines and a class, each then changed in its middle: a card's code scrolls sideways as one, and a method's lines
  // take their colors from its class (ADR-123)
  const guide = Array.from(
    { length: 30 },
    (_, i) =>
      `Step ${i + 1}: ${"pour slowly over the leaves, keep the water at the tea's heat, and let the timer call the cup ready; ".repeat(2)}`
  );
  const steeper = [
    'import type { Tea } from "./teas";',
    "",
    "/** Steeps a cup: the timer, then the chime. */",
    "export class Steeper {",
    "  private left = 0;",
    "",
    "  constructor(private readonly clock: { now(): number }) {}",
    "",
    "  protected async steep(tea: Tea): Promise<void> {",
    "    const start = await this.wait(0);",
    "    this.left = tea.steep;",
    "    await this.wait(start + tea.steep);",
    "  }",
    "",
    "  private async wait(until: number): Promise<number> {",
    "    return Math.max(until, this.clock.now());",
    "  }",
    "}",
  ];
  const write = () => {
    writeFileSync(join(repo, "docs/guide.md"), `${guide.join("\n")}\n`);
    writeFileSync(join(repo, "src/steeper.ts"), `${steeper.join("\n")}\n`);
  };
  write();
  git("add", "-A");
  git("commit", "-qm", "docs: a guide to the pour, and the steeper");
  guide[14] = `Step 15: ${"pour in two parts, half and then the rest, so the leaves open before the water covers them; ".repeat(2)}`;
  steeper[10] = "    this.left = Math.min(tea.steep, 600);";
  steeper[11] = "    await this.wait({ until: start + this.left, step: 1 });";
  write();
  git("commit", "-qam", "feat: pour in two parts, steep at most ten minutes");
  process.env.TREEFY_E2E_WIDE = String(git("rev-parse", "HEAD")).trim();
  // A 20,000-line file of 400 classes, then a line changed in 60 of them: one card of 60 changes, each side read whole
  const shelf = (i: number, step: number) => [
    `/** Shelf ${i}: keeps a row of jars in order, oldest first. */`,
    `export class Shelf${i} {`,
    "  private readonly jars: string[] = [];",
    "  private count = 0;",
    "",
    "  constructor(private readonly label: string) {}",
    "",
    "  /** Puts a jar at the end, and says how many there are. */",
    "  public put(jar: string): number {",
    `    this.count += ${step};`,
    '    this.jars.push(this.label + ":" + jar);',
    "    return this.count;",
    "  }",
    ...Array.from({ length: 35 }, (_, k) =>
      k % 4 === 3 ? "" : `  protected step${k}(n: number) { return n + ${k}; }`
    ),
    "}",
    "",
  ];
  const changed = new Set(
    Array.from({ length: 60 }, (_, k) => Math.round(3 + k * 6.6))
  );
  const shelves = (many: boolean) =>
    Array.from({ length: 400 }, (_, i) =>
      shelf(i, many && changed.has(i) ? 2 : 1)
    ).flat();
  writeFileSync(join(repo, "src/shelves.ts"), `${shelves(false).join("\n")}\n`);
  git("add", "-A");
  git("commit", "-qm", "feat: the shelves");
  writeFileSync(join(repo, "src/shelves.ts"), `${shelves(true).join("\n")}\n`);
  git("commit", "-qam", "feat: count two at a time on 60 shelves");
  process.env.TREEFY_E2E_SHELVES = String(git("rev-parse", "HEAD")).trim();
  // A big PR's spread: 150 files of 120 lines, each then changed in one line, so each card, read whole, is long and has its minimap
  const many = Array.from({ length: 150 }, (_, f) =>
    Array.from({ length: 120 }, (_, i) => `export const cup${f}x${i} = ${i};`)
  );
  const pour = () => {
    for (const [f, lines] of many.entries()) {
      writeFileSync(join(repo, `src/cups/cup${f}.ts`), `${lines.join("\n")}\n`);
    }
  };
  execFileSync("mkdir", ["-p", join(repo, "src/cups")]);
  pour();
  git("add", "-A");
  git("commit", "-qm", "feat: a hundred and fifty cups");
  for (const lines of many) {
    lines[60] = lines[60]!.replace(" = 60;", " = 61;");
  }
  pour();
  git("commit", "-qam", "fix: each cup's sixty-first");
  process.env.TREEFY_E2E_MANY = String(git("rev-parse", "HEAD")).trim();
  // Files nested deep, some with long names and a big count: the changed files' panel
  for (const at of [
    "src/rooms/tea/modules/steep/timer/components/controls/buttons",
    "src/rooms/tea/modules/steep/timer/hooks",
    "src/rooms/tea/shared/format",
    "src/rooms",
  ]) {
    execFileSync("mkdir", ["-p", join(repo, at)]);
    for (let i = 1; i <= 7; i++) {
      writeFileSync(
        join(repo, at, `${i % 2 ? "SteepPauseButton" : "pour"}${i}.test.tsx`),
        `${Array.from({ length: i === 3 ? 1200 : 9 }, (_, k) => `export const a${k} = ${k};`).join("\n")}\n`
      );
    }
    // A file in each folder on the way, so none folds into one row with the next
    at.split("/").forEach((_, k, parts) => {
      writeFileSync(
        join(repo, ...parts.slice(0, k + 1), "leaf.ts"),
        `export const leaf = ${k};\n`
      );
    });
  }
  git("add", "-A");
  git("commit", "-qm", "feat: a room for tea");
  process.env.TREEFY_E2E_DEEP = String(git("rev-parse", "HEAD")).trim();
  // Files with no hunk at all beside one with its own: docs moved as they are, a script made executable, a picture
  execFileSync("mkdir", ["-p", join(repo, "archive/docs")]);
  git("mv", "docs/guide.md", "archive/docs/guide.md");
  git("mv", "src/rooms/tea/leaf.ts", "archive/docs/leaf.ts");
  chmodSync(join(repo, "src/steps.ts"), 0o755);
  writeFileSync(join(repo, "archive/cup.png"), Buffer.from([137, 80, 0, 1]));
  writeFileSync(join(repo, "src/leaf.ts"), "export const leaf = 7;\n");
  git("add", "-A");
  git("commit", "-qm", "chore: the old docs to the archive");
  process.env.TREEFY_E2E_MOVED = String(git("rev-parse", "HEAD")).trim();
  // A big change whose first nodes name what has little or nothing to draw: docs moved as they are, pictures, an empty file, a script
  // made executable, files of one line; then long ones, 220 files in all
  const attic = (at: string) => join(repo, "attic", at);
  const jars = Array.from({ length: 20 }, (_, d) =>
    Array.from({ length: 10 }, (_, f) => `jars${d}/jar${f}.ts`)
  );
  const jar = (at: string, long: number, step = 1) =>
    writeFileSync(
      attic(at),
      `${Array.from({ length: long }, (_, i) => `export const jar${i} = ${i * step};`).join("\n")}\n`
    );
  for (const [d] of jars.entries()) {
    execFileSync("mkdir", ["-p", attic(`jars${d}`)]);
  }
  for (let i = 0; i < 6; i++) {
    jar(`moved${i}.ts`, 30, i + 2);
  }
  writeFileSync(attic("run.sh"), "#!/bin/sh\necho steep\n");
  // As it was before, so a change shows a picture's two sides
  writeFileSync(attic("shelf.png"), png(640, 400));
  git("add", "-A");
  git("commit", "-qm", "feat: what goes to the attic");
  execFileSync("mkdir", ["-p", attic("old")]);
  for (let i = 0; i < 6; i++) {
    git("mv", `attic/moved${i}.ts`, `attic/old/moved${i}.ts`);
    writeFileSync(attic(`line${i}.ts`), `export const line${i} = ${i};\n`);
  }
  for (const [name, wide, high] of [
    ["shelf", 640, 900],
    ["cup", 24, 24],
  ] as const) {
    writeFileSync(attic(`${name}.png`), png(wide, high));
  }
  writeFileSync(attic("tea.bin"), Buffer.from([0, 1, 2, 0, 255]));
  writeFileSync(attic("empty.txt"), "");
  chmodSync(attic("run.sh"), 0o755);
  for (const [d, files] of jars.entries()) {
    for (const [f, at] of files.entries()) {
      jar(at, f === 0 ? 260 : 6 + d);
    }
  }
  const named = (name: string, files: string[]) =>
    `├── ${name} → ${files.map((x) => `attic/${x}`).join(", ")}`;
  const six = [0, 1, 2, 3, 4, 5];
  writeFileSync(
    join(repo, "docs/attic.md"),
    `${[
      "# The attic",
      "",
      "```tree",
      "The attic: what is kept, and where",
      named(
        "Moved as they are",
        six.map((i) => `old/moved${i}.ts`)
      ),
      named("Pictures of it", ["shelf.png", "cup.png", "tea.bin"]),
      named("Nothing in it yet", ["empty.txt"]),
      named("Its script", ["run.sh"]),
      named(
        "One line each",
        six.map((i) => `line${i}.ts`)
      ),
      ...jars.map((files, d) => named(`Shelf ${d}`, files)),
      "└── And that is all",
      "```",
    ].join("\n")}\n`
  );
  git("add", "-A");
  git("commit", "-qm", "feat: the attic");
  process.env.TREEFY_E2E_ATTIC = String(git("rev-parse", "HEAD")).trim();
  // A must-read node, its code changed: what the Wizard marks with its step, and a check of many leaves
  git("checkout", "-q", "--detach", "main");
  writeFileSync(
    brew,
    readFileSync(brew, "utf-8")
      .replace("```tree\n", "```tree\nLegend: ① must read\n")
      .replace("3. steep", "3. ① steep")
      .replace(
        "src/timer.ts#steep\n",
        "src/timer.ts#steep, src/notify.ts#notify\n"
      )
  );
  git("commit", "-qam", "docs: steeping is a must-read");
  for (const [file, was, is] of [
    ["src/timer.ts", "seconds * 1000", "seconds * 999"],
    ["src/notify.ts", "is ready`)", "is ready!`)"],
    ["src/teas.ts", "const TEAS", "const POTS = 2;\nconst TEAS"],
  ] as const) {
    const at = join(repo, file);
    writeFileSync(at, readFileSync(at, "utf-8").replace(was, is));
  }
  git("commit", "-qam", "fix: the timer a touch early");
  process.env.TREEFY_E2E_MUST = String(git("rev-parse", "HEAD")).trim();
  git("checkout", "-q", "wt/big");
  // A workspace for Overview and the project switcher: harbor-root with its submodules harbor-api, a repo with a history (three
  // people's commits on fixed days, made from an upstream that is no GitHub's, so gh reaches nothing) and harbor-web; and teapot
  // beside them, to link to harbor-api
  const run = (at: string, env: Record<string, string>, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-C",
        at,
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "protocol.file.allow=always",
        ...args,
      ],
      {
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
          ...env,
        },
      }
    );
  const by = (name: string, day: number) => {
    const at = `2026-11-${String(day).padStart(2, "0")}T10:00:00Z`;
    const email = `${name.split(" ")[0]!.toLowerCase()}@example.com`;
    return {
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: name,
      GIT_COMMITTER_EMAIL: email,
      GIT_AUTHOR_DATE: at,
      GIT_COMMITTER_DATE: at,
    };
  };
  const root = join(dir, "harbor-root");
  const api = join(root, "harbor-api");
  const web = join(root, "harbor-web");
  const teapot = join(dir, "teapot");
  execFileSync("mkdir", ["-p", join(api, "src"), web, teapot]);
  run(api, {}, "init", "-q", "-b", "main");
  const subjects = [
    "feat: book a berth for a ship",
    "docs: the booking flow as a tree doc",
    "feat: tide windows for each berth",
    "fix: a tide window's last minute",
    "feat: cancel a booking",
    "test: cancelling twice",
    "feat: a pilot for ships over 200 m",
    "fix: the pilot's time zone",
    "refactor: one place for berth sizes",
    "feat: fees by length",
    "feat: a storm hold on every berth",
    "fix: the hold's first hour",
    "docs: the storm hold in the booking flow",
    "feat: a reminder a day before docking",
    "fix: reminders across restarts",
    "feat: the berth board shows the tide",
    "perf: read the tide table less often",
    "chore: berth names in one list",
  ];
  const people = ["Robin Ash", "Sam Lee", "Robin Ash", "Kit Moss", "Sam Lee"];
  subjects.forEach((subject, i) => {
    const berth = `export const BERTH_${i + 1} = ${40 + i};\n`;
    writeFileSync(
      join(api, "src/berths.ts"),
      i ? readFileSync(join(api, "src/berths.ts"), "utf-8") + berth : berth
    );
    if (i === 1) {
      execFileSync("mkdir", ["-p", join(api, "docs")]);
      writeFileSync(
        join(api, "docs/index.md"),
        "# harbor-api\n\n```tree\nharbor-api: books berths for ships at the right tide\n└── booking → src/berths.ts\n```\n"
      );
    }
    run(api, {}, "add", "-A");
    run(api, by(people[i % people.length]!, i + 1), "commit", "-qm", subject);
  });
  run(
    api,
    {},
    "remote",
    "add",
    "upstream",
    "https://git.example.com/harbor-base.git"
  );
  for (const [at, text] of [
    [web, "# harbor-web\n"],
    [root, "# harbor-root\n"],
    [teapot, "# teapot\n"],
  ] as const) {
    run(at, {}, "init", "-q", "-b", "main");
    writeFileSync(join(at, "README.md"), text);
    run(at, {}, "add", "README.md");
    run(at, by("Kit Moss", 1), "commit", "-qm", "chore: a start");
  }
  for (const sub of ["harbor-api", "harbor-web"]) {
    run(root, by("Robin Ash", 1), "submodule", "add", "-q", `./${sub}`, sub);
  }
  run(root, by("Robin Ash", 19), "commit", "-qm", "chore: its two submodules");
  run(teapot, {}, "checkout", "-q", "-b", "wt/handle");
  // ferry, a clone of a bare origin, for the change switcher's places (ADR-121): a branch here alone, one on both a commit ahead
  // and one behind, and one a second clone pushed, which ferry has only once the app syncs it; and a submodule with a long name,
  // for the project switcher's width
  const ferryOrigin = join(dir, "ferry-origin.git");
  const ferry = join(dir, "ferry");
  const crew = join(dir, "ferry-crew");
  const sched = join(dir, "ferry-tide-window-scheduler");
  execFileSync("mkdir", ["-p", sched]);
  run(sched, {}, "init", "-q", "-b", "main");
  writeFileSync(join(sched, "README.md"), "# ferry-tide-window-scheduler\n");
  run(sched, {}, "add", "README.md");
  run(sched, by("Kit Moss", 2), "commit", "-qm", "chore: a start");
  const seed = join(dir, "ferry-seed");
  execFileSync("mkdir", ["-p", join(seed, "src")]);
  run(seed, {}, "init", "-q", "-b", "main");
  writeFileSync(join(seed, "src/crossing.ts"), "export const MINUTES = 40;\n");
  run(seed, {}, "add", "-A");
  run(seed, by("Sam Lee", 2), "commit", "-qm", "feat: a crossing's length");
  run(seed, {}, "clone", "-q", "--bare", seed, ferryOrigin);
  for (const at of [ferry, crew]) {
    run(seed, {}, "clone", "-q", ferryOrigin, at);
  }
  const change = (at: string, file: string, text: string, subject: string) => {
    writeFileSync(join(at, file), text);
    run(at, {}, "add", "-A");
    run(at, by("Sam Lee", 3), "commit", "-qm", subject);
  };
  run(ferry, {}, "checkout", "-q", "-b", "wt/shared");
  change(
    ferry,
    "src/shared.ts",
    "export const DECKS = 2;\n",
    "feat: two decks"
  );
  run(ferry, {}, "push", "-q", "-u", "origin", "wt/shared");
  change(
    ferry,
    "src/shared.ts",
    "export const DECKS = 3;\n",
    "feat: three decks"
  );
  run(ferry, {}, "checkout", "-q", "-b", "wt/local-only", "main");
  change(ferry, "src/local.ts", "export const CAFE = true;\n", "feat: a cafe");
  run(ferry, {}, "checkout", "-q", "main");
  run(crew, {}, "fetch", "-q", "origin");
  run(crew, {}, "checkout", "-q", "-b", "wt/shared", "origin/wt/shared");
  change(crew, "src/crew.ts", "export const CREW = 6;\n", "feat: the crew");
  run(crew, {}, "push", "-q", "origin", "wt/shared");
  run(crew, {}, "checkout", "-q", "-b", "wt/from-origin", "origin/main");
  change(
    crew,
    "src/night.ts",
    "export const NIGHT = 23;\n",
    "feat: a night crossing"
  );
  run(crew, {}, "push", "-q", "origin", "wt/from-origin");
  run(ferry, {}, "fetch", "-q", "origin", "wt/shared");
  run(
    ferry,
    {},
    "submodule",
    "add",
    "-q",
    sched,
    "ferry-tide-window-scheduler"
  );
  run(ferry, by("Kit Moss", 3), "commit", "-qm", "chore: its scheduler");
  Object.assign(process.env, {
    TREEFY_E2E_FERRY: ferry,
    TREEFY_E2E_SCHED: join(ferry, "ferry-tide-window-scheduler"),
  });
  // quay, a workspace whose work is in the repos inside it: one piece in two of them, one in one, and one with nothing written for
  // its reviewer yet
  const quay = join(dir, "quay");
  const parts = { "quay-api": ["bells", "berths"], "quay-web": ["bells"] };
  const bell = (part: string, more = "") =>
    `/** The ${part}, by its id. */\nexport function ${part}(id: string) {\n  return rows.get(id)${more};\n}\n`;
  for (const [name, has] of Object.entries(parts)) {
    const at = join(dir, `${name}-seed`);
    execFileSync("mkdir", ["-p", join(at, "src"), join(at, "docs")]);
    run(at, {}, "init", "-q", "-b", "main");
    for (const part of has) {
      writeFileSync(join(at, `src/${part}.ts`), bell(part));
    }
    writeFileSync(
      join(at, "docs/index.md"),
      `# ${name}\n\n\`\`\`tree\n${name}: what it reads\n${has.map((part, i) => `${i === has.length - 1 ? "└──" : "├──"} The ${part} → src/${part}.ts`).join("\n")}\n\`\`\`\n`
    );
    run(at, {}, "add", "-A");
    run(at, by("Kit Moss", 4), "commit", "-qm", "chore: a start");
  }
  execFileSync("mkdir", ["-p", quay]);
  run(quay, {}, "init", "-q", "-b", "main");
  for (const name of Object.keys(parts)) {
    run(quay, {}, "submodule", "add", "-q", join(dir, `${name}-seed`), name);
  }
  run(quay, by("Kit Moss", 4), "commit", "-qm", "chore: its two submodules");
  const store = join(quay, ".git/treefy");
  const written = "2026-11-30T10:00:00Z";
  for (const { id, title, does, at } of [
    {
      at: { "quay-api": "bells", "quay-web": "bells" },
      does: "The quay's bells rest between ten and six, but for a storm.",
      id: "wt/quiet-bells",
      title: "No bell between ten and six",
    },
    {
      at: { "quay-api": "berths" },
      does: "A berth with no ship says so, in place of nothing.",
      id: "wt/empty-berth",
      title: "An empty berth says it is empty",
    },
    {
      at: { "quay-web": "bells" },
      does: "",
      id: "wt/bell-names",
      title: "",
    },
  ]) {
    for (const [name, part] of Object.entries(at)) {
      const repo = join(quay, name);
      run(repo, {}, "checkout", "-q", "-b", id, "main");
      // Where nothing is written for its reviewer, no node names its file either
      writeFileSync(
        join(repo, `src/${title ? part : "names"}.ts`),
        bell(part, ` ?? "${id.slice(3)}"`)
      );
      run(repo, {}, "add", "-A");
      run(repo, by("Sam Lee", 5), "commit", "-qm", `feat: ${id.slice(3)}`);
      run(repo, {}, "checkout", "-q", "main");
    }
    if (!title) {
      continue;
    }
    const entry = `branch:${id}`;
    const steps = Object.entries(at).map(([name, part]) => ({
      at: { doc: `${name}/docs/index.md`, node: `The ${part}` },
      text: "What it reads now, and when there is nothing.",
      title: `The ${part} in ${name}`,
    }));
    saveTaskLine(store, { after: [], entry, repos: [], says: does, written });
    saveTour(store, { entry, intro: does, steps, title, written });
    savePrereview(store, {
      entry,
      steps: steps.map((s) => ({
        ...s,
        call: s.title.endsWith("quay-web") ? ("?" as const) : ("✓" as const),
      })),
      title: "Pre-review",
      written,
    });
  }
  process.env.TREEFY_E2E_HOME = dir;
  process.env.TREEFY_E2E_QUAY = quay;
  Object.assign(process.env, {
    TREEFY_E2E_ROOT: root,
    TREEFY_E2E_API: api,
    TREEFY_E2E_WEB: web,
    TREEFY_E2E_TEAPOT: teapot,
    TREEFY_E2E_BAKEHOUSE: bakehouse(dir),
  });
  for (const { came, store } of stores()) {
    if (existsSync(store)) {
      cpSync(store, came, { recursive: true });
    }
  }
  const server = spawn(
    "bun",
    // A free port: other workers' servers, and another worktree's, run at once
    [join(local, "server.ts"), "--port", "0", "--repo", repo],
    {
      // Its config and its data here too, never yours: what a test records goes to the second
      env: {
        ...process.env,
        XDG_CONFIG_HOME: join(dir, "cfg"),
        XDG_DATA_HOME: join(dir, "data"),
      },
    }
  );
  process.env.TREEFY_E2E_URL = await new Promise<string>((ok, no) => {
    const t = setTimeout(
      () => no(new Error("the server printed no link")),
      30_000
    );
    server.stdout.on("data", (d: Buffer) => {
      const m = /http:\/\/127\.0\.0\.1:\d+\/\?key=\S+/.exec(String(d));
      if (m) {
        clearTimeout(t);
        ok(m[0]);
      }
    });
  });
  return async () => {
    if (server.exitCode === null && server.signalCode === null) {
      await new Promise((done) => server.once("exit", done).kill());
    }
    rmSync(dir, { force: true, recursive: true });
  };
}

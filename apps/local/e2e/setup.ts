import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fresh } from "../build";

const local = join(import.meta.dirname, "..");

/**
 * The sample the checks run on: the app's tour sample (sample.ts) in a folder of its own, with a branch that adds a long file under the
 * steep node, as a migration's snapshot would; then a server on it, its link handed to the tests. Built first when its build is old;
 * the folder removed once they're done.
 */
export default async function setup() {
  if (!fresh()) {
    execFileSync("node", ["build.ts"], { cwd: local, stdio: "inherit" });
  }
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
  const git = (...args: string[]) =>
    execFileSync("git", [
      "-C",
      repo,
      "-c",
      "user.name=Sample",
      "-c",
      "user.email=sample@example.com",
      ...args,
    ]);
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
  git("checkout", "-q", "wt/big");
  // A repo with a history, for Overview's pages of commits: kettle, a submodule of the workspace harbor, made from an upstream that
  // is no GitHub's, so gh reaches nothing; three people's commits on fixed days; and teapot beside them, to link to it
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
  const harbor = join(dir, "harbor");
  const kettle = join(harbor, "kettle");
  const teapot = join(dir, "teapot");
  execFileSync("mkdir", ["-p", join(kettle, "src"), teapot]);
  run(kettle, {}, "init", "-q", "-b", "main");
  const subjects = [
    "feat: boil to the heat a tea wants",
    "docs: the heating flow as a tree doc",
    "feat: a lid sensor that stops the boil",
    "fix: the lid sensor's bounce",
    "feat: keep warm for ten minutes",
    "test: the keep-warm timer",
    "feat: a chime when the heat is reached",
    "fix: the chime's volume at night",
    "refactor: one place for the heats",
    "feat: green tea's 80 degrees",
    "feat: a dry-boil guard",
    "fix: the guard's first second",
    "docs: the guard in the heating flow",
    "feat: descale reminder after 30 boils",
    "fix: count boils across restarts",
    "feat: the base's light shows the heat",
    "perf: read the sensor less often",
    "chore: the heats' names in one list",
  ];
  const people = ["Robin Ash", "Sam Lee", "Robin Ash", "Kit Moss", "Sam Lee"];
  subjects.forEach((subject, i) => {
    const heat = `export const STEP_${i + 1} = ${80 + i};\n`;
    writeFileSync(
      join(kettle, "src/heat.ts"),
      i ? readFileSync(join(kettle, "src/heat.ts"), "utf-8") + heat : heat
    );
    if (i === 1) {
      execFileSync("mkdir", ["-p", join(kettle, "docs")]);
      writeFileSync(
        join(kettle, "docs/index.md"),
        "# kettle\n\n```tree\nkettle: boils water to the heat a tea wants\n└── heating → src/heat.ts\n```\n"
      );
    }
    run(kettle, {}, "add", "-A");
    run(
      kettle,
      by(people[i % people.length]!, i + 1),
      "commit",
      "-qm",
      subject
    );
  });
  run(
    kettle,
    {},
    "remote",
    "add",
    "upstream",
    "https://git.example.com/kettle-base.git"
  );
  execFileSync("mkdir", ["-p", harbor]);
  run(harbor, {}, "init", "-q", "-b", "main");
  writeFileSync(join(harbor, "README.md"), "# harbor\n");
  run(harbor, {}, "add", "README.md");
  run(harbor, by("Robin Ash", 1), "commit", "-qm", "chore: the workspace");
  run(
    harbor,
    by("Robin Ash", 1),
    "submodule",
    "add",
    "-q",
    "./kettle",
    "kettle"
  );
  run(harbor, by("Robin Ash", 19), "commit", "-qm", "chore: kettle");
  run(teapot, {}, "init", "-q", "-b", "main");
  writeFileSync(join(teapot, "README.md"), "# teapot\n");
  run(teapot, {}, "add", "README.md");
  run(teapot, by("Kit Moss", 2), "commit", "-qm", "chore: a teapot");
  run(teapot, {}, "checkout", "-q", "-b", "wt/handle");
  Object.assign(process.env, {
    TREEFY_E2E_KETTLE: kettle,
    TREEFY_E2E_HARBOR: harbor,
    TREEFY_E2E_TEAPOT: teapot,
  });
  const server = spawn(
    "bun",
    // Another port by TREEFY_E2E_PORT, for a second worktree's checks running at once
    [
      join(local, "server.ts"),
      "--port",
      process.env.TREEFY_E2E_PORT ?? "8790",
      "--repo",
      repo,
    ],
    {
      env: { ...process.env, XDG_CONFIG_HOME: join(dir, "cfg") },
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

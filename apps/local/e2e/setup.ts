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
  const server = spawn(
    "bun",
    [join(local, "server.ts"), "--port", "8790", "--repo", repo],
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

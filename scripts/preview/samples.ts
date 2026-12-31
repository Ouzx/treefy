// bun scripts/preview/samples.ts <folder>: makes <folder>/treefy-samples, the public samples as the preview's /try page holds them
// (scripts/preview/publish.sh --try): a fresh clone of the workspace and its four repos, each open PR's branch here, as a page holds
// no branch that only origin has, and what treefy knows of them, their tours, pre-reviews, notes and merge order, from the clone's
// own store/ into its git folder. The samples' ./demo puts it there too, with dates and PRs of its own; here both are GitHub's.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import path from "node:path";

const out = path.join(path.resolve(process.argv[2] ?? ""), "treefy-samples");
if (!process.argv[2] || existsSync(out)) {
  console.error(
    "usage: bun scripts/preview/samples.ts <folder>, which holds no treefy-samples yet"
  );
  process.exit(2);
}
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8" }).trim();

git(
  "clone",
  "--quiet",
  "--recurse-submodules",
  "https://github.com/Ouzx/treefy-samples",
  out
);
const repos = git(
  "-C",
  out,
  "config",
  "--file",
  ".gitmodules",
  "--get-regexp",
  "path"
)
  .split("\n")
  .map((line) => path.join(out, line.split(" ")[1] ?? ""));
for (const repo of repos) {
  git("-C", repo, "checkout", "--quiet", "main");
  const theirs = git(
    "-C",
    repo,
    "for-each-ref",
    "--format=%(refname:lstrip=3)",
    "refs/remotes/origin/wt"
  );
  for (const branch of theirs.split("\n").filter(Boolean)) {
    git("-C", repo, "branch", "--quiet", "--track", branch, `origin/${branch}`);
  }
}
cpSync(path.join(out, "store"), path.join(out, ".git/treefy"), {
  recursive: true,
});
console.log(out);

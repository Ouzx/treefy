import { execFileSync } from "node:child_process";
import { basename, join } from "node:path";

import { idOf, integration, placeText, review } from "@treefy/core";
import type { Tour } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { notes, prereview, sessions, tour } from "@treefy/local/shared/notes";

import { flows, quiet, unanswered } from "../shared/body";
import { changeAt, git } from "../shared/repo";

/** A branch's open PR, as gh reads it from GitHub: the branch it merges into, and its body; none without gh, GitHub or an open PR. */
function prOf(top: string, branch: string) {
  try {
    const pr = JSON.parse(
      execFileSync(
        "gh",
        ["pr", "view", branch, "--json", "baseRefName,body,state"],
        { cwd: top, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }
      )
    ) as { baseRefName: string; body: string; state: string };
    return pr.state === "OPEN"
      ? { base: pr.baseRefName, body: pr.body.replaceAll("\r\n", "\n") }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What is left before a word's change is ready to merge, as the treefy skill's steps leave it, each with what to do. The whole change,
 * as the core reviews it from the home's top: a branch in every repo that has it. In each repo, the flags its own open PR's body
 * doesn't answer (a stacked PR's read since its base) and that body's flows once out of date; one tour and one pre-review for all of
 * it, when missing, older than its last commit or with no step in one of its repos; the places a current pre-review calls ✗; the notes
 * open on it. Its entry, and nothing left once it's ready.
 */
export async function readyOf(dir: string, word?: string) {
  const { root, store, target } = await changeAt(dir, word);
  const entry = idOf(target);
  const linked = linkedRepos(store);
  const whole = await review(io, root, target, linked);
  const name = target.kind === "branch" ? target.name : undefined;
  const repos = name ? whole.repos : [{ path: "" }];
  const count = (n: number, what: string) =>
    `${n} ${what}${n === 1 ? "" : "s"}`;
  const list = (head: string, items: string[]) =>
    items.length ? [`- ${head}`, ...items.map((x) => `  - ${x}`)] : [];
  // Each repo's part, as treefy review --body and treefy check read it there; the home's own is the whole change
  const parts = await Promise.all(
    repos.map(async ({ path }) => {
      const at = join(root, path);
      const pr = name ? prOf(at, name) : undefined;
      // A PR stacked on another branch is read since that branch, as treefy check reads its body: origin's, which GitHub compares
      // against, else the local one
      const from =
        pr &&
        !(await integration(io, at)).some((x) => x.endsWith(`/${pr.base}`)) &&
        ((
          await io.git([
            "-C",
            at,
            "rev-parse",
            "-q",
            "--verify",
            `refs/remotes/origin/${pr.base}`,
          ])
        ).trim()
          ? `origin/${pr.base}`
          : pr.base);
      const r =
        name && from
          ? await review(io, at, { kind: "commit", from, rev: name }, linked)
          : path
            ? await review(io, at, target, linked)
            : whole;
      const where = repos.length > 1 ? ` in ${path || basename(root)}` : "";
      const open = pr ? unanswered(r, pr.body) : r.flags;
      return [
        ...list(
          `${count(open.length, "open flag")}${where}: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"`,
          open.map((f) => quiet(f.text))
        ),
        ...(pr &&
        r.docs.length &&
        !pr.body.includes(flows(r, "###", quiet).join("\n").trimEnd())
          ? [
              `- The PR body's flows${where} are out of date: write it again with treefy review --body${from ? ` ${idOf({ kind: "commit", from, rev: name as string })}` : ""}, keep the answers that still hold, then gh pr edit`,
            ]
          : []),
      ];
    })
  );
  // The change's last commit, in ms; none for uncommitted changes
  const last = Math.max(
    0,
    ...whole.repos
      .filter((x) => x.head)
      .map(
        (x) =>
          Number(
            git("-C", join(root, x.path), "log", "-1", "--format=%ct", x.head)
          ) * 1000
      )
  );
  const old = (x: Tour) => Date.parse(x.written) < last;
  // One tour and one pre-review cover the whole change: each of its repos needs a step there, as another repo's agent may write over
  // its part. A place is in a submodule by its path; in the home's own repo, outside them all
  const inRepo = (p: string, path: string) =>
    path
      ? p.startsWith(`${path}/`)
      : !whole.repos.some((o) => o.path && p.startsWith(`${o.path}/`));
  const missed = (x?: Tour) =>
    x && !old(x) && whole.repos.some((o) => o.path)
      ? whole.repos
          .filter(
            ({ path }) =>
              !x.steps.some((s) =>
                [s.at.doc, s.at.file].some(
                  (p) => p !== undefined && inRepo(p, path)
                )
              )
          )
          .map((o) => o.path || basename(root))
      : [];
  const walk = tour(store, entry);
  const pre = prereview(store, entry);
  const [unwalked, unjudged] = [missed(walk), missed(pre)];
  const wrong = pre && !old(pre) ? pre.steps.filter((s) => s.call === "✗") : [];
  const notesOn = sessions(store)
    .flatMap((s) => notes(store, s.id))
    .filter((n) => n.entry === entry && !n.resolved);
  const left = [
    ...parts.flat(),
    ...(walk
      ? old(walk)
        ? [
            "- The tour is older than the change's last commit: check it still holds, then write it again with treefy tour --write <tour.md>",
          ]
        : []
      : ["- No tour: write one with treefy tour --write <tour.md>"]),
    ...(unwalked.length
      ? [
          `- The tour has no step in ${unwalked.join(", ")}: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again`,
        ]
      : []),
    ...(pre
      ? old(pre)
        ? [
            "- The pre-review is older than the change's last commit: have a fresh agent pre-review it again",
          ]
        : []
      : [
          "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
        ]),
    ...(unjudged.length
      ? [
          `- The pre-review has no step in ${unjudged.join(", ")}: one covers the whole change, so have a fresh agent add its calls there`,
        ]
      : []),
    ...list(
      `${count(wrong.length, "place")} the pre-review calls ✗: fix each and pre-review again, or say why in the PR body`,
      wrong.map(
        (s) => `${s.title}${placeText(s.at) ? ` (${placeText(s.at)})` : ""}`
      )
    ),
    ...list(
      `${count(notesOn.length, "open note")} on it: act on each, then treefy notes --resolve <id> --reply "<what you did>"`,
      notesOn.map((n) => `${n.id}: ${n.text.split("\n")[0]}`)
    ),
  ];
  return { entry, left };
}

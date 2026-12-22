import { basename, join } from "node:path";

import {
  carries,
  excused,
  idOf,
  integration,
  placeText,
  plural,
  quiet,
  review,
  unanswered,
} from "@treefy/core";
import type { Bodies, NeedlessKind, Review, Tour } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { notes, prereview, sessions, tour } from "@treefy/local/shared/notes";

import { changeAt, elsewhereOf, git, prsOf } from "../shared/repo";

/** What each kind of code that needs no node is, counted. */
const KIND: Record<NeedlessKind, string> = {
  tests: "test",
  docs: "plain doc",
  submodules: "submodule",
  styles: "stylesheet",
  generated: "generated file",
  versions: "version bump",
  imports: "import change",
};

/** The code no node explains nor needs to, apart from what's left: how many files a rule spares, by kind, and each one the agent excused in a PR body, with its reason. */
export function spared(whole: Review, bodies: Bodies) {
  const rule = whole.needless ?? [];
  const said = excused(whole, bodies);
  const kinds = [...Map.groupBy(rule, (n) => n.why)].map(([why, all]) =>
    plural(all.length, KIND[why])
  );
  return rule.length || said.length
    ? [
        `Needs no node: ${[
          ...(kinds.length ? [`${kinds.join(", ")}, by rule`] : []),
          ...(said.length
            ? [`${plural(said.length, "file")} excused by its agent:`]
            : []),
        ].join("; ")}`,
        ...said.map((x) => `  - ${x.file} → ${x.why}`),
      ]
    : [];
}

/**
 * What is left before a word's change is ready to merge, as the treefy skill's steps leave it, each with what to do. The whole change,
 * as the core reviews it from the home's top: a branch in every repo that has it. In each repo, the flags its own open PR's body
 * doesn't answer (a stacked PR's read since its base) and its flows once that PR doesn't show them all as they are now, in its body
 * or the comments they continue in (ADR-128), the home's own leaving a repo's to that repo's open PR; one tour and one pre-review for all of
 * it, when missing, older than its last commit or with no step in one of its repos; the places a current pre-review calls ✗; the notes
 * open on it. Its entry, nothing left once it's ready, the whole change's review, and the code that needs no node (`spared`).
 */
export async function readyOf(dir: string, word?: string) {
  const { root, store, target } = await changeAt(dir, word);
  const entry = idOf(target);
  const linked = linkedRepos(store);
  const whole = await review(io, root, target, linked);
  const name = target.kind === "branch" ? target.name : undefined;
  const repos = name ? whole.repos : [{ path: "" }];
  const list = (head: string, items: string[]) =>
    items.length ? [`- ${head}`, ...items.map((x) => `  - ${x}`)] : [];
  const prs = prsOf(root, repos, name);
  // Each repo's part, as treefy review --body and treefy check read it there; the home's own is the whole change, but for the flows
  // another of its PRs shows
  const elsewhere = Object.keys(elsewhereOf(prs));
  const parts = await Promise.all(
    repos.map(async ({ path }) => {
      const at = join(root, path);
      const pr = prs.get(path);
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
      const word = from
        ? ` ${idOf({ kind: "commit", from, rev: name as string })}`
        : "";
      const open = pr ? unanswered(r, pr.body) : r.flags;
      return [
        ...list(
          `${plural(open.length, "open flag")}${where}: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"`,
          open.map((f) => quiet(f.text))
        ),
        ...(pr &&
        r.docs.some(
          (d) =>
            !(path ? [] : elsewhere).some((p) => d.path.startsWith(`${p}/`)) &&
            !carries(pr.texts, d)
        )
          ? [
              `- The PR's flows${where} are out of date: write its body again with treefy review --body${word}, keep the answers that still hold, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>${word}`,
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
      `${plural(wrong.length, "place")} the pre-review calls ✗: fix each and pre-review again, or say why in the PR body`,
      wrong.map(
        (s) => `${s.title}${placeText(s.at) ? ` (${placeText(s.at)})` : ""}`
      )
    ),
    ...list(
      `${plural(notesOn.length, "open note")} on it: act on each, then treefy notes --resolve <id> --reply "<what you did>"`,
      notesOn.map((n) => `${n.id}: ${n.text.split("\n")[0]}`)
    ),
  ];
  const bodies = Object.fromEntries(
    [...prs].flatMap(([p, x]) => (x ? [[p, x.body]] : []))
  );
  return { entry, left, whole, spare: spared(whole, bodies) };
}

import { basename, join } from "node:path";

import {
  carries,
  excused,
  idOf,
  integration,
  leftLines,
  openFlags,
  plural,
  quiet,
  review,
  unanswered,
} from "@treefy/core";
import type { Bodies, NeedlessKind, Review } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { checked, flagsLeft } from "@treefy/local/shared/ready";

import { changeAt, elsewhereOf, prsOf } from "../shared/repo";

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
 * doesn't answer (a stacked PR's read since its base; in the home's own, those no PR of the change answers) and its flows once that PR doesn't show them all as they are now, in its body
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
  const prs = prsOf(root, repos, name);
  // Each repo's part, as treefy review --body and treefy check read it there; the home's own is the whole change, but for the flows
  // another of its PRs shows
  const elsewhere = Object.keys(elsewhereOf(prs));
  const bodies = Object.fromEntries(
    [...prs].flatMap(([p, x]) => (x ? [[p, x.body]] : []))
  );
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
      const open =
        r === whole
          ? openFlags(whole, bodies)
          : pr
            ? unanswered(r, pr.body)
            : r.flags;
      return [
        ...flagsLeft(
          open.map((f) => quiet(f.text)),
          where
        ),
        ...(pr &&
        r.docs.some(
          (d) =>
            !(path ? [] : elsewhere).some((p) => d.path.startsWith(`${p}/`)) &&
            !carries(pr.texts, d)
        )
          ? [
              {
                text: `The PR's flows${where} are out of date`,
                how: `write its body again with treefy review --body${word}, keep the answers that still hold, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>${word}`,
              },
            ]
          : []),
      ];
    })
  );
  const own = await checked(io, store, root, whole);
  const left = leftLines([...parts.flat(), ...own.left]);
  return { entry, left, whole, spare: spared(whole, bodies) };
}

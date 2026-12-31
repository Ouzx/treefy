import { basename, join } from "node:path";

import {
  carries,
  changeHere,
  chipsIn,
  doubtsIn,
  excused,
  firstLine,
  flagIds,
  idOf,
  integration,
  keptAnswers,
  laterIn,
  leftLines,
  lineOf,
  mustNodes,
  mustReads,
  once,
  openFlags,
  placeText,
  plural,
  quiet,
  repoIn,
  review,
  taskOf,
  unanswered,
  unplaced,
  waitsFor,
  waitsOf,
  workOf,
  worktrees,
} from "@treefy/core";
import type {
  Bodies,
  Doubt,
  Io,
  Later,
  Left,
  NeedlessKind,
  Review,
  ReviewNote,
  Tour,
} from "@treefy/core";
import { io as disk } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import {
  answers,
  doubts,
  notes,
  prereview,
  sessions,
  tour,
} from "@treefy/local/shared/notes";
import { tasksSaid } from "@treefy/local/shared/tasks";

import { read, show } from "../shared/command";
import type { Command } from "../shared/command";
import {
  branchAt,
  changeAt,
  elsewhereOf,
  git,
  notRead,
  notYet,
  prsOf,
} from "../shared/repo";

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

/** What asks nothing of anyone, apart from what's left: the code no node explains nor needs to, how many files a rule spares, by kind, and each one the agent excused in a PR body, with its reason; and the nodes whose chips alone changed, one check. */
export function spared(whole: Review, bodies: Bodies) {
  const rule = whole.needless ?? [];
  const said = excused(whole, bodies);
  const kinds = [...Map.groupBy(rule, (n) => n.why)].map(([why, all]) =>
    plural(all.length, KIND[why])
  );
  const chips = chipsIn(whole);
  const alone = chips
    ? [
        `Only chips changed in ${plural(chips.nodes.length, "node")}: one check for its reviewer`,
      ]
    : [];
  return rule.length || said.length
    ? [
        `Needs no node: ${[
          ...(kinds.length ? [`${kinds.join(", ")}, by rule`] : []),
          ...(said.length
            ? [`${plural(said.length, "file")} excused by its agent:`]
            : []),
        ].join("; ")}`,
        ...said.map((x) => `  - ${x.file} → ${x.why}`),
        ...alone,
      ]
    : alone;
}

/** Whether an open note waits on the person: its agent replied, and they haven't changed it since. */
export const waits = (n: ReviewNote) => !!n.reply && !n.edited;

const list = (text: string, how: string, items: string[]): Left[] =>
  items.length ? [{ text, how, items }] : [];
const one = (on: unknown, text: string, how: string): Left[] =>
  on ? [{ text, how }] : [];

/** A branch by the shortest name git reads as it: its own, or with heads/ before it where a tag has that; "" for one not here. */
const shortest = async (io: Io, at: string, ref: string) =>
  (
    await io.git(["-C", at, "for-each-ref", "--format=%(refname:short)", ref])
  ).trim();

/** The repos a change changes: one its part is merged in already, its branch still here, has nothing left to say or to walk through. */
const changedRepos = ({ repos }: Pick<Review, "repos">) =>
  repos.filter((x) => x.base !== x.head);

/** Why a change has nothing to review, no flow to walk through and no work to place: none of it changed, or its submodules' pointers alone, which need no node. */
function nothingIn({ docs, files, needless = [] }: Review): string | undefined {
  const moved = needless.filter((n) => n.why === "submodules").length;
  return docs.some((d) => d.status !== "unchanged") || files.length > moved
    ? undefined
    : moved
      ? `only ${plural(moved, "submodule")} moved`
      : "nothing changed there";
}

/** Lines of code no flow explains that ask for none yet: a fix this small may stand on its answers alone. */
const FEW = 20;

/**
 * The repos of a change whose trees would be empty: code there wants a node, and no node of any flow explains any of it. Answering each
 * flag leaves the person a review with nothing to read it by, so it wants the flow it's part of, but for a few lines (ADR-144).
 */
function bareLeft(whole: Review, root: string): Left[] {
  const inner = whole.repos.flatMap((x) => (x.path ? [x.path] : []));
  const repoOf = (file: string) => repoIn(inner, file) ?? "";
  const lit = new Set(whole.links.map((l) => repoOf(l.file)));
  const loose = new Map<string, number>();
  for (const f of whole.flags) {
    const file =
      f.kind === "unexplained" && whole.files.find((x) => x.path === f.file);
    if (file && f.kind === "unexplained") {
      const lines = file.hunks
        .filter((_, i) => !f.hunks.length || f.hunks.includes(i))
        .flatMap((h) => h.lines)
        .filter((l) => /^[+-]/.test(l)).length;
      loose.set(repoOf(f.file), (loose.get(repoOf(f.file)) ?? 0) + lines);
    }
  }
  return [...loose].flatMap(([repo, lines]) =>
    one(
      lines > FEW && !lit.has(repo),
      `No flow explains any of its code${inner.length ? ` in ${repo || basename(root)}` : ""}, so its trees are empty`,
      "draw the flow it's part of, naming this code: treefy docs lists the docs there are, treefy doc edit or treefy doc add writes it, treefy init starts a repo that has none; answering the flags doesn't stand in for it"
    )
  );
}

/**
 * What's left of a change's place in the merge order (ADR-139), a branch's alone: the sentence the person's list shows; with a PR in
 * several repos, which merges first, the workspace's own, which points at the others, always last; its place among the others, once
 * its PR is open; and nothing it waits for that waits for it.
 */
function placeLeft(store: string, whole: Review, open: boolean): Left[] {
  if (whole.target.kind !== "branch") {
    return [];
  }
  const { name } = whole.target;
  const said = tasksSaid(store);
  const line = lineOf(said, name);
  const inner = changedRepos(whole).flatMap((x) =>
    x.path ? [basename(x.path)] : []
  );
  const apart = inner.length > 1 && !inner.some((r) => line?.repos.includes(r));
  const id = (b: string) => taskOf(said.links, b);
  // Through what others wait for too: three in a ring are each other's as two are
  const works = said.lines.map((l) => {
    const b = l.entry.slice("branch:".length);
    return { id: id(b), after: waitsOf(said, b).map(id) };
  });
  const both = waitsOf(said, name).filter((b) =>
    waitsFor(works, id(b), id(name))
  );
  return [
    ...one(
      !line,
      "No line in the merge order",
      `say it in one sentence with treefy task set --says "<what it does>"${apart ? ` --repos ${inner.join(",")} (the repo whose PR merges first, first)` : ""}, and --after <branch> for each branch that has to merge before it`
    ),
    ...one(
      line && apart,
      `It changes ${inner.join(" and ")}, and nothing says which of its PRs merges first`,
      `treefy task set --repos ${inner.join(",")}, the first to merge first`
    ),
    ...one(
      open &&
        !said.order?.some(
          (b) => taskOf(said.links, b) === taskOf(said.links, name)
        ),
      "Nobody gave it a place in the merge order",
      "treefy order lists every open PR's work; arrange it with treefy order set <branch> <branch> …, all of them, the first to merge first"
    ),
    ...list(
      "It waits for work that waits for it",
      "one of them merges first: treefy task set --after <branch>, or --after none",
      both
    ),
  ];
}

/** What a PR's branch has here that GitHub lacks, or the other way: a verdict given in the app is of the commits here, and GitHub refuses it on any other. */
function pushLeft(at: string, here = "", there = "", where = ""): Left[] {
  if (!here || !there || here === there) {
    return [];
  }
  const count = (...revs: string[]) => {
    try {
      return Number(git("-C", at, "rev-list", "--count", ...revs));
    } catch {
      return undefined;
    }
  };
  const ours = count(here, `^${there}`);
  return [
    ours === undefined || count(there, `^${here}`)
      ? {
          text: `GitHub has the PR${where} at another commit than the branch here`,
          how: "git fetch, then bring the two together: a verdict on this one is refused there",
        }
      : {
          text: `${plural(ours, "commit")}${where} not pushed to the PR`,
          how: "git push, or tell the person they wait here: a verdict on them is refused until then",
        },
  ];
}

/**
 * The doubts said on a change that it has no place for any more, nor what isn't committed yet where its branch is checked out: their
 * lines were edited since, so its reviewer never reads them, and their agent has to hear of it (ADR-168). Of uncommitted changes, the
 * ones said since the last commit, as those before went with it.
 */
async function lostIn(root: string, whole: Review, all: readonly Doubt[]) {
  const { target, files, repos } = whole;
  if (target.kind === "commit") {
    return [];
  }
  const own = target.kind === "branch" ? undefined : target.path;
  const branch = own ? await branchAt(own) : (target as { name: string }).name;
  const since = own
    ? Number(
        await disk
          .git(["-C", own, "log", "-1", "--no-show-signature", "--format=%ct"])
          .catch(() => "")
      ) * 1000
    : 0;
  const less = (left: readonly Doubt[], by: Review["files"]) => {
    const held = new Set(doubtsIn(by, left).map((d) => d.doubt.id));
    return left.filter((d) => !held.has(d.id));
  };
  let left = less(
    all.filter(
      (d) => branch && d.branch === branch && Date.parse(d.created) >= since
    ),
    files
  );
  for (const { path } of own ? [] : repos) {
    const at =
      left.length &&
      (await worktrees(disk, join(root, path))).find((w) => w.branch === branch)
        ?.path;
    if (at) {
      left = less(left, await changeHere(disk, at).catch(() => []));
    }
  }
  return left;
}

/**
 * What makes a change easier to read and holds nothing back: the cases it writes that don't say which lines of their function are theirs,
 * a line a function (ADR-163).
 */
const eased = (whole: Review): Left[] =>
  unplaced(whole).map(({ doc, node, code, cases }) => ({
    text: `${plural(cases.length, "case")} of ${doc}#${node} ${cases.length > 1 ? "don't" : "doesn't"} say where in ${code.join(" or ")}`,
    how: `end the line of each that has one place there with # and the first words of its code in backticks: treefy node set '${doc}#<case>' '<its line> #\`<words>\`'`,
    items: cases,
  }));

/** A change of fewer lines than this, with nothing must-read in it, needs no walk through it (ADR-175). */
const SMALL = 150;
const small = (whole: Review) =>
  !mustReads(whole).size &&
  !mustNodes(whole).length &&
  whole.files.reduce(
    (n, f) =>
      n +
      f.hunks.reduce(
        (k, h) => k + h.lines.filter((l) => /^[-+]/.test(l)).length,
        0
      ),
    0
  ) < SMALL;

const WHY = {
  comments: "comments",
  merge: "merges",
  repos: "the commits of repos inside it",
  tests: "tests",
} as const;
/** The commits a pre-review still stands over, which it never read: said, as it may not be known. */
const calmly = ({ calm, old }: { calm: Later[]; old: boolean }) =>
  calm.length && !old
    ? [
        `Not read by the pre-review, as ${calm.length > 1 ? "they change" : "it changes"} nothing it says: ${named(calm)}`,
      ]
    : [];
const named = (calm: readonly Later[]) =>
  calm
    .map((c) => `${c.rev.slice(0, 8)} ${c.title} (${WHY[c.why!]} alone)`)
    .join(", ");

/**
 * What is left before a word's change is ready to merge, as the treefy skill's steps leave it, each with what to do. The whole change,
 * as the core reviews it from the home's top: a branch in every repo that has it. A flow for its code, where none explains any. In each repo, the flags its own open PR's body
 * doesn't answer (a stacked PR's read since its base; in the home's own, those no PR of the change answers), a PR gh couldn't read, the ones an answer is kept
 * to (`treefy flag set`) only once the PR is open and its body lacks them, and its flows once that PR doesn't show them all as they are now, in its body
 * or the comments they continue in (ADR-128), the home's own leaving a repo's to that repo's open PR; the links it broke in repos it isn't in; one tour and one pre-review for all of
 * it, when missing (no tour for a small one), older than a commit that changes more than tests, comments or what a clean merge brings (core's laterIn), or with no step in one of its repos; the places a current pre-review calls ✗; its place
 * in the merge order; the doubts that lost their lines; the notes open on it. With nothing to review (`nothingIn`), no tour, no pre-review and no place are asked for.
 * Its entry, nothing left once it's ready, why there's nothing to review, the whole change's review, the files here it doesn't hold yet, and
 * the code that needs no node (`spared`).
 */
export async function readyOf(dir: string, word?: string) {
  const { root, store, top, target } = await changeAt(dir, word);
  // The whole change and each repo's part ask git much the same
  const io = once(disk);
  const entry = idOf(target);
  const linked = linkedRepos(store);
  const [whole, unseen] = await Promise.all([
    review(io, root, target, linked),
    notRead(top, target, word),
  ]);
  const name = target.kind === "branch" ? target.name : undefined;
  const repos = name ? whole.repos : [{ path: "" }];
  const unread = new Map<string, string>();
  const prs = await prsOf(root, repos, name, unread);
  // Each repo's part, as treefy review --body and treefy check read it there; the home's own is the whole change, but for the flows
  // another of its PRs shows
  const elsewhere = Object.keys(elsewhereOf(prs));
  const bodies = Object.fromEntries(
    [...prs].flatMap(([p, x]) => (x ? [[p, x.body]] : []))
  );
  const [all, of] = [answers(store), await workOf(io, top, target)];
  const parts = await Promise.all(
    repos.map(async ({ path }) => {
      const at = join(root, path);
      const pr = prs.get(path);
      // A PR stacked on another branch is read since that branch, as treefy check reads its body: origin's, which GitHub compares
      // against, else the local one
      const from =
        pr &&
        !(await integration(io, at)).some((x) => x.endsWith(`/${pr.base}`)) &&
        ((await shortest(io, at, `refs/remotes/origin/${pr.base}`)) ||
          (await shortest(io, at, `refs/heads/${pr.base}`)) ||
          pr.base);
      // The branch here, else origin's copy, as the review reads it
      const rev =
        from &&
        name &&
        ((await shortest(io, at, `refs/heads/${name}`)) ||
          (await shortest(io, at, `refs/remotes/origin/${name}`)));
      const r =
        from && rev
          ? await review(io, at, { kind: "commit", from, rev }, linked)
          : path
            ? await review(io, at, target, linked)
            : whole;
      const where = repos.length > 1 ? ` in ${path || basename(root)}` : "";
      const here = repos.length > 1 ? ", from its folder" : "";
      const word = from && rev ? ` ${idOf({ kind: "commit", from, rev })}` : "";
      // A repo inside it has a part of its own
      const inner = r.repos.flatMap((x) => (x.path ? [x.path] : []));
      const own = (file: string) =>
        r === whole || repoIn(inner, file) === undefined;
      const left =
        r === whole
          ? openFlags(whole, bodies)
          : (pr ? unanswered(r, pr.body) : r.flags).filter((f) =>
              own(f.kind === "unexplained" ? f.file : f.doc)
            );
      const kept = keptAnswers(r, all, of, r === whole ? "" : path);
      const ids = flagIds(r, r === whole ? "" : path);
      const open = left.filter((f) => !kept[f.text]);
      const unsaid = pr ? left.length - open.length : 0;
      return [
        ...one(
          unread.has(path),
          `Its PR${where} couldn't be read from GitHub, so what its body lacks isn't known`,
          `gh said "${unread.get(path)}": run treefy ready again once it answers`
        ),
        ...list(
          `${plural(open.length, "open flag")}${where}`,
          `fix what each points at, or keep an answer to it with treefy flag set <id> "<why>"${word && ` --of${word}`}, for the PR body: why the code needs no node, not that no doc covers it yet`,
          open.map((f) => `${ids.get(f.text)} ${quiet(f.text)}`)
        ),
        ...pushLeft(
          at,
          whole.repos.find((x) => x.path === path)?.head,
          pr?.head,
          where
        ),
        ...one(
          unsaid,
          `${plural(unsaid, "answer")} you keep${where} ${unsaid > 1 ? "aren't" : "isn't"} in the PR's body`,
          `write its text again with treefy pr write${here}`
        ),
        ...(pr &&
        r.docs.some(
          (d) =>
            own(d.path) &&
            !(path ? [] : elsewhere).some((p) => d.path.startsWith(`${p}/`)) &&
            !carries(pr.texts, d)
        )
          ? [
              {
                text: `The PR's flows${where} are out of date`,
                how: `write its text again with treefy pr write${here}`,
              },
            ]
          : []),
      ];
    })
  );
  // Links it broke in repos it isn't in: no PR of it gives an answer to one, so one kept is all it takes
  const beyond = openFlags(whole, bodies, keptAnswers(whole, all, of)).filter(
    (f) =>
      !repos.some(
        ({ path }) =>
          !path ||
          (f.kind === "unexplained" ? f.file : f.doc).startsWith(`${path}/`)
      )
  );
  /** What came after a tour or a pre-review: what's to read again, and what isn't, tests, comments and merges alone (ADR-175). */
  const since = async (x?: Tour) => {
    const all = x
      ? (
          await Promise.all(
            whole.repos.map((r) =>
              laterIn(
                io,
                join(root, r.path),
                r,
                Date.parse(x.written),
                Object.fromEntries(
                  whole.repos.flatMap((q) =>
                    q !== r &&
                    q.head &&
                    q.path.startsWith(r.path && `${r.path}/`)
                      ? [[q.path.slice(r.path ? r.path.length + 1 : 0), q.head]]
                      : []
                  )
                )
              )
            )
          )
        ).flat()
      : [];
    return { calm: all.filter((c) => c.why), old: all.some((c) => !c.why) };
  };
  const walk = tour(store, entry);
  const pre = prereview(store, entry);
  const [walkSince, preSince] = await Promise.all([since(walk), since(pre)]);
  // One tour and one pre-review cover the whole change: each of its repos needs a step there, as another repo's agent may write over
  // its part. A place is in a submodule by its path; in the home's own repo, outside them all
  const inRepo = (p: string, path: string) =>
    (repoIn(
      whole.repos.map((o) => o.path),
      p
    ) ?? "") === path;
  const missed = (x: Tour | undefined, { old }: { old: boolean }) =>
    x && !old && whole.repos.some((o) => o.path)
      ? changedRepos(whole)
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
  const [unwalked, unjudged] = [missed(walk, walkSince), missed(pre, preSince)];
  const wrong =
    pre && !preSince.old ? pre.steps.filter((s) => s.call === "✗") : [];
  const notesOn = sessions(store)
    .flatMap((s) => notes(store, s.id))
    .filter((n) => n.entry === entry && !n.resolved);
  const nothing = nothingIn(whole);
  const lost = nothing ? [] : await lostIn(root, whole, doubts(store));
  const left: Left[] = [
    ...bareLeft(whole, root),
    ...parts.flat(),
    ...list(
      `${plural(beyond.length, "open flag")} in repos the change isn't in`,
      'fix each link there, or keep an answer to it with treefy flag set <id> "<why>"',
      beyond.map((f) => `${flagIds(whole).get(f.text)} ${quiet(f.text)}`)
    ),
    ...list(
      `${plural(lost.length, "doubt")} lost ${lost.length > 1 ? "their places: their" : "its place: its"} lines were edited, or others read the same now`,
      `say ${lost.length > 1 ? "each" : "it"} again where it stands with treefy doubt set <id> --at <file>:<first>[-<last>], or drop it with treefy doubt delete <id>`,
      lost.map((d) => `${d.id} at ${d.file}:${d.line}: ${d.why}`)
    ),
    ...(nothing
      ? []
      : [
          ...one(
            !walk && !small(whole),
            "No tour",
            "write one with treefy tour set, the tour on stdin"
          ),
          ...one(
            walk && walkSince.old,
            "The tour is older than the change's last commit",
            "set right the steps it made wrong with treefy tour set <step>; where it still holds, say so with treefy tour get | treefy tour set"
          ),
          ...one(
            unwalked.length,
            `The tour has no step in ${unwalked.join(", ")}`,
            "one tour covers the whole change: add a step there with treefy tour add"
          ),
          ...one(
            !pre,
            "No pre-review",
            "have a fresh agent write one with treefy prereview set, on stdin"
          ),
          ...one(
            pre && preSince.old,
            "The pre-review is older than the change's last commit",
            "have a fresh agent pre-review it again"
          ),
          ...one(
            unjudged.length,
            `The pre-review has no step in ${unjudged.join(", ")}`,
            "one covers the whole change: have a fresh agent add its calls there with treefy prereview add"
          ),
          ...placeLeft(store, whole, [...prs.values()].some(Boolean)),
          ...list(
            `${plural(wrong.length, "place")} the pre-review calls ✗`,
            "fix each and pre-review again, or say why in the PR body",
            wrong.map(
              (s) =>
                `${s.title}${placeText(s.at) ? ` (${placeText(s.at)})` : ""}`
            )
          ),
        ]),
    ...list(
      `${plural(notesOn.length, "open note")} on it`,
      'act on each, then treefy note set <id> --resolve --reply "<what you did>"',
      notesOn.map(
        (n) =>
          `${n.id}: ${firstLine(n)}${waits(n) ? " (you replied, so it waits on the person)" : ""}`
      )
    ),
  ];
  return {
    entry,
    left,
    nothing,
    store,
    top,
    whole,
    unseen,
    also: eased(whole),
    spare: [...spared(whole, bodies), ...calmly(preSince)],
  };
}

export const ready: Command = {
  name: "ready",
  does: "what's left before a change is its reviewer's, each with its command; exit 1 until nothing is",
  use: ["ready [<change>] [--json]"],
  more: "Open flags, the PR's body and flows, the tour and the pre-review, the places called ✗, its place in the merge order, the doubts that lost their lines, the open notes on it. In a workspace, a branch is one change across its repos.\n--json: entry (the change), left, each with text, how and items, nothing (why there is nothing to review), also (what would make it easier to read, and never holds it back), and spare (the code that needs no node, and how many nodes only got or lost chips).",
  async run(words, ctx) {
    const { values, rest } = read(words, {});
    const { also, entry, left, nothing, spare, unseen } = await readyOf(
      ctx.dir,
      rest[0]
    );
    return {
      code: left.length ? 1 : 0,
      text: show(
        values.json,
        { entry, left, ...(nothing && { nothing }), also, spare },
        () =>
          `${[
            ...(left.length
              ? [`Left in ${entry}:`, ...leftLines(left)]
              : [
                  nothing
                    ? `Nothing to review in ${entry}: ${nothing}.`
                    : `Nothing left in ${entry}: no open flag, its tour and pre-review current, its place in the merge order said, no open note.`,
                ]),
            ...spare,
            ...(also.length
              ? [
                  "Easier to read with, and nothing waits on it:",
                  ...leftLines(also),
                ]
              : []),
          ].join("\n")}\n${notYet(unseen, "ready")}`
      ),
    };
  },
};

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";

import {
  docsNaming,
  doubtsIn,
  idOf,
  integration,
  placeText,
  review,
  targetOf,
} from "@treefy/core";
import type { Review, Target, Tour } from "@treefy/core";
import { whereTo } from "@treefy/local/app/modules/settings/linked";
import { io } from "@treefy/local/shared/io";
import {
  dismissedRepos,
  linkedRepos,
  linkRepo,
  unlinkRepo,
} from "@treefy/local/shared/links";
import {
  active,
  doubts,
  dropDoubt,
  home,
  listing,
  named,
  notes,
  prereview,
  resolveNote,
  saveDoubt,
  savePrereview,
  saveTour,
  sessions,
  tour,
  tourFor,
  tourText,
} from "@treefy/local/shared/notes";

import { docsMarkdown, flows, quiet, reviewMarkdown, unanswered } from "./body";
import { TOOLS } from "./tools";
import type { ToolInput } from "./tools";

// The verbs every surface runs on a repo through Node: the CLI's commands, treefy mcp's tools, VS Code's tools

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8", maxBuffer: Infinity });

/** The repo's top folder around a folder. */
export const topOf = (dir: string) =>
  git("-C", dir, "rev-parse", "--show-toplevel").trim();

/** The tree docs in a repo, each with its title; given files (from its top), only the docs whose nodes name one, each with those nodes and the references that name them. */
export async function docs(top: string, paths: string[]) {
  return docsMarkdown(await docsNaming(io, top, paths));
}

/** A word for what to review: a path to a worktree starts with . or /; any other word is a name. */
export const folder = (word?: string, from = ".") =>
  word && /^[./]/.test(word) ? resolve(from, word).replaceAll("\\", "/") : word;

/** A word for notes and tours: a path to a worktree (it starts with . or /), any submodule's included, else a name. */
export const entryWord = (word: string, from = ".") =>
  /^[./]/.test(word) ? `worktree:${resolve(from, word)}` : word;

/** A worktree a word names by its path or folder, read as treefy run in it reads it: its branch once it has commits of its own. worktree:<path> keeps its uncommitted changes. */
const asRun = async (t: Target, word?: string) =>
  t.kind === "worktree" && word && !word.startsWith("worktree:")
    ? targetOf(io, t.path)
    : t;

/** What a word names in the repo at `top`, a path from the folder `from`: a worktree as treefy run in it reads it. */
export const targetIn = async (top: string, word?: string, from = ".") =>
  asRun(await targetOf(io, top, folder(word, from)), word);

/**
 * The repos a review's links lead into that aren't linked to the project, each with the docs those links are in: a link that names
 * nothing (a stale flag naming no tree doc) whose first folder is no folder at the top of the doc's own repo, no repo linked, nor a name the repo goes by; never one
 * dismissed in the app, as a repo you don't have.
 */
function unlinkedOf(
  r: Review,
  root: string,
  repos: Record<string, string>,
  dismissed: readonly string[]
) {
  const main = git("-C", root, "worktree", "list", "--porcelain")
    .split("\n")[0]!
    .replace(/^worktree /, "");
  const out = new Map<string, string[]>();
  for (const f of r.flags) {
    // Only a link to no tree doc at all; one to a doc here that lacks the node is no repo to link
    if (f.kind !== "stale" || !/\]\]: no tree doc /.test(f.text)) {
      continue;
    }
    const link = /^\[\[([^#|\]]+)/.exec(f.ref)?.[1];
    if (!link) {
      continue;
    }
    // Folders are those at the top of the doc's own repo: the submodule's in a workspace
    const at = r.repos
      .map((x) => x.path)
      .filter((x) => !x || f.doc.startsWith(`${x}/`))
      .sort((x, y) => y.length - x.length)[0];
    const top = join(root, at ?? "");
    const folders = readdirSync(top, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== ".git")
      .map((e) => e.name);
    const to = whereTo(link.trim(), [], { repos, folders }, [
      basename(top),
      basename(main),
    ]);
    if (to?.kind === "unlinked" && !dismissed.includes(to.repo)) {
      out.set(to.repo, [...new Set([...(out.get(to.repo) ?? []), f.doc])]);
    }
  }
  return out;
}

/** A review of what a word names in the repo around a folder, as Markdown; the repos its links lead into that aren't linked, named. */
export async function reviewText(dir: string, word?: string) {
  const root = topOf(dir);
  const { store } = await home(io, root);
  const linked = linkedRepos(store);
  const r = await review(io, root, await targetIn(root, word, dir), linked);
  return reviewMarkdown(
    r,
    git("-C", root, "rev-parse", "--short", r.repos[0]!.base).trim(),
    unlinkedOf(r, root, linked, dismissedRepos(store))
  );
}

/** The open notes of the session the app shows, or the one named, or every one's, as Markdown; `how` says how to resolve one. */
export async function notesText(
  dir: string,
  o: { session?: string; all?: boolean },
  how?: string
) {
  const { store } = await home(io, dir);
  const id = o.session ?? active(store);
  const list = sessions(store).filter((x) => o.all || x.id === id);
  return list.length
    ? listing(store, list, how)
    : "No review session yet: leave notes in the treefy app.\n";
}

/** The home around a folder, its store, and the change a word names for its notes and tours; with none, the one treefy review reads. */
async function changeAt(dir: string, word?: string) {
  const { root, store } = await home(io, dir);
  const target = word
    ? await asRun(await named(io, root, entryWord(word, dir)), word)
    : await targetOf(io, topOf(dir));
  return { root, store, target };
}

/** The tour a word's change has, or its pre-review (`pre`), as Markdown; given Markdown, that one checked and saved instead. */
export async function tourOf(
  dir: string,
  word?: string,
  md?: string,
  pre = false
) {
  const { root, store, target } = await changeAt(dir, word);
  const [what, verb] = pre ? ["pre-review", "prereview"] : ["tour", "tour"];
  if (md !== undefined) {
    (pre ? savePrereview : saveTour)(
      store,
      await tourFor(io, root, target, md, pre)
    );
    return `Saved the ${what} for ${idOf(target)}.`;
  }
  const saved = (pre ? prereview : tour)(store, idOf(target));
  if (!saved) {
    throw new Error(
      `no ${what} for ${idOf(target)}: write one with treefy ${verb} --write <${verb}.md>`
    );
  }
  return tourText(saved);
}

/**
 * The doubts the change here holds, as Markdown; given a place, `<file>:<first>[-<last>]` from this folder, and why, a doubt on
 * those lines saved instead, as the file reads now, and whether the change adds them yet.
 */
export async function doubtOf(dir: string, place?: string, why?: string) {
  const { root, store } = await home(io, dir);
  const target = await targetOf(io, topOf(dir));
  const files = async () => (await review(io, root, target)).files;
  if (place === undefined && why === undefined) {
    const list = doubtsIn(await files(), doubts(store));
    const at = ([a, b]: [number, number]) => (b > a ? `${a}-${b}` : `${a}`);
    return list.length
      ? `${[`Doubts in ${idOf(target)}:`, ...list.map((x) => `- ${x.doubt.id} ${x.file}:${at(x.lines)}: ${x.doubt.why}`)].join("\n")}\n`
      : `No doubts in ${idOf(target)}.\n`;
  }
  const [, path = "", a = "", b = a] =
    /^(.+?):(\d+)(?:-(\d+))?$/.exec(place ?? "") ?? [];
  if (!path || !why?.trim()) {
    throw new Error(
      "say where and why: treefy doubt <file>:<first>[-<last>] <why>"
    );
  }
  const top = topOf(dir);
  const file = relative(top, resolve(top, path)).replaceAll("\\", "/");
  if (file.startsWith("../") || isAbsolute(file)) {
    throw new Error(`${path} is outside the repo`);
  }
  let text: string;
  try {
    text = readFileSync(join(top, file), "utf-8");
  } catch {
    throw new Error(`no file ${path}`);
  }
  const lines = text.split("\n");
  if (lines.at(-1) === "") {
    lines.pop();
  }
  const [first, last] = [Number(a), Number(b)];
  if (!(first >= 1 && last >= first && last <= lines.length)) {
    throw new Error(
      `${path} has ${lines.length} lines: lines run first-last from 1, not ${first}-${last}`
    );
  }
  const d = {
    id: randomUUID().slice(0, 8),
    file,
    line: first,
    lines: lines.slice(first - 1, last),
    why: why.trim(),
    created: new Date().toISOString(),
  };
  saveDoubt(store, d);
  const shown = doubtsIn(await files(), [d]).length > 0;
  return `Saved the doubt ${d.id}.${shown ? "" : " The change doesn't add those lines, so its review shows it once it does."}\n`;
}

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

/** The repos linked to the project around a folder, by name: a link whose first folder is one's name resolves there. */
export const linkedAt = async (dir: string) =>
  linkedRepos((await home(io, dir)).store);

/**
 * The repos linked to the project around a folder, a line each; given a name and a path (from the folder, or absolute), that repo
 * linked under the name first; given `remove`, a name, that one unlinked instead.
 */
export async function linkOf(
  dir: string,
  name?: string,
  path?: string,
  remove?: string
) {
  const { store } = await home(io, dir);
  if (remove !== undefined) {
    if (!unlinkRepo(store, remove)) {
      throw new Error(`no repo linked as ${remove}`);
    }
    return `Unlinked ${remove}.\n`;
  }
  if ((name === undefined) !== (path === undefined)) {
    throw new Error(
      "link one with a name and a path: treefy link <name> <path>"
    );
  }
  if (name !== undefined && path !== undefined) {
    const top = (await linkRepo(store, name, resolve(dir, path)))[name];
    return `Linked ${name} → ${top}: a link whose first folder is ${name} opens a tree doc there.\n`;
  }
  const all = Object.entries(linkedRepos(store));
  return all.length
    ? `${all.map(([n, p]) => `${n} → ${p}`).join("\n")}\n`
    : "No repos linked to this project: link one with treefy link <name> <path>.\n";
}

/** Removes a doubt the agent has since settled. */
export async function dropOf(dir: string, id: string) {
  dropDoubt((await home(io, dir)).store, id);
  return `Dropped the doubt ${id}.\n`;
}

/** A tool's answer, as treefy mcp gives it: each verb on the repo it names. */
export async function tool(
  name: string,
  a: Partial<ToolInput>
): Promise<string> {
  if (!TOOLS.some((t) => t.name === name)) {
    throw new Error(`no tool ${name}`);
  }
  if (typeof a.repo !== "string" || !isAbsolute(a.repo)) {
    throw new Error("repo: the absolute path of a folder in a repo");
  }
  const dir = a.repo;
  if (name === "notes") {
    return notesText(
      dir,
      a,
      "treefy's resolve tool, with the note's id and what you did"
    );
  }
  if (name === "resolve") {
    resolveNote((await home(io, dir)).store, a.id ?? "", a.reply);
    return `Resolved ${a.id}.`;
  }
  if (name === "tour" || name === "prereview") {
    return tourOf(dir, a.target, a.markdown, name === "prereview");
  }
  if (name === "doubt") {
    return a.drop ? dropOf(dir, a.drop) : doubtOf(dir, a.place, a.why);
  }
  if (name === "review") {
    return reviewText(dir, a.target);
  }
  if (name === "link") {
    return linkOf(dir, a.name, a.path, a.remove);
  }
  const top = topOf(dir);
  return docs(
    top,
    (a.paths ?? []).map((p) =>
      relative(top, resolve(top, p)).replaceAll("\\", "/")
    )
  );
}

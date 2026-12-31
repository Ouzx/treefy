import { basename } from "node:path";

import type { Pr, PrLink } from "@treefy/local/app/types";
import { gh } from "@treefy/local/modules/prs/prs";
import type { Gh } from "@treefy/local/modules/prs/prs";
import {
  deleteLink,
  links as linksIn,
  saveLink,
} from "@treefy/local/shared/notes";

import { changes, misused, read, show, verbIn } from "../shared/command";
import type { Command } from "../shared/command";
import { nameOf, prsHere } from "../shared/prs";
import { wordsAt, writePr } from "./pr.write";

/** A PR as an agent reads it: what GitHub and the repo say of it, by its name, and the links drawn from and to it. */
type PrRead = Pr & {
  name: string;
  /** The one it's stacked on, by its name. */
  on?: string;
  links: { to: string; note?: string }[];
};

/** Every PR of the repos here, and each branch with none. */
export async function readPrs(dir: string, run: Gh = gh) {
  const { root, store, prs, silent } = await prsHere(dir, run);
  const byId = new Map(prs.map((p) => [p.id, nameOf(p, root)]));
  const drawn = linksIn(store);
  const all = prs.map((p): PrRead => {
    const on = p.parent && byId.get(p.parent);
    return {
      ...p,
      name: byId.get(p.id)!,
      ...(on && { on }),
      links: drawn.flatMap(({ from, to, note }) => {
        const other = from === p.id ? to : to === p.id ? from : undefined;
        return other
          ? [{ to: byId.get(other) ?? other, ...(note && { note }) }]
          : [];
      }),
    };
  });
  return { root, store, all, silent };
}

/** The PR a word names: its number, `app#12`, `pr#12@<branch>` or its branch; an open one before the others of its branch. */
export function prNamed(all: readonly PrRead[], word: string, root: string) {
  const [, repo, n] =
    /^(?:pr#|(.+)#|#)?(\d+)(?:@.+)?$/.exec(word.replace(/^pr:/, "#")) ?? [];
  const hits = all.filter((p) =>
    n
      ? p.number === Number(n) &&
        (!repo || [p.repo, basename(p.repo ?? root)].includes(repo))
      : p.id === word || p.head === word.replace(/^branch:/, "")
  );
  const live = hits.filter((p) => p.state !== "merged" && p.state !== "closed");
  const [one, ...more] = live.length ? live : hits;
  if (!one) {
    throw new Error(`no PR ${word} here: treefy prs --all lists them`);
  }
  if (more.length && (n || live.length)) {
    throw new Error(
      `${word} names several, so say which: ${[one, ...more].map((p) => p.name).join(", ")}`
    );
  }
  return one;
}

const CHECKS = {
  pass: "checks passing",
  fail: "checks failing",
  pending: "checks running",
} as const;
const REVIEW = {
  approved: "approved on GitHub",
  changes: "changes asked for on GitHub",
  required: "a review required on GitHub",
} as const;
const MERGE = {
  conflicts: "conflicts with its base",
  behind: "behind its base",
  blocked: "blocked from merging",
  ready: "can merge",
} as const;

const inWords = (p: PrRead) =>
  `${[
    `${p.name} ${p.head} → ${p.base}: ${p.title}`,
    `  ${[
      p.state === "local" ? "no PR yet" : p.state,
      ...(p.checks ? [CHECKS[p.checks.state]] : []),
      ...(p.review ? [REVIEW[p.review]] : []),
      ...(p.merge ? [MERGE[p.merge]] : []),
      `+${p.additions} −${p.deletions}`,
      ...(p.url ? [p.url] : []),
    ].join(" · ")}`,
    ...(p.on
      ? [
          `  stacked on ${p.on}${p.restack ? ", which moved on: rebase it" : ""}`,
        ]
      : []),
    ...(p.checks?.failing ?? []).map(
      (c) => `  failing: ${c.name}${c.url ? ` ${c.url}` : ""}`
    ),
    ...(p.conflicts ?? []).map(
      (c) => `  conflicts with ${c.with} in ${c.files.join(", ")}`
    ),
    ...p.links.map((l) => `  linked to ${l.to}${l.note ? `: ${l.note}` : ""}`),
  ].join("\n")}\n`;

export const prs: Command = {
  name: "prs",
  does: "the open PRs of every repo here: state, checks, stack, conflicts and links",
  use: ["prs [--all] [--json]"],
  more: "--all adds the merged and closed ones, and each branch with no PR. Read from GitHub through gh; a repo it doesn't answer for is named.\n--json: name (as treefy pr takes it), number, title, state, base, head, on (the one it's stacked on), checks (state, pass, fail, pending, failing), review, merge, conflicts, links, commits, additions, deletions, files, url.",
  async run(words, ctx) {
    const { values } = read(words, { all: { type: "boolean" } }, 0);
    const { all, silent } = await readPrs(ctx.dir);
    const list = values.all
      ? all
      : all.filter((p) => p.state === "open" || p.state === "draft");
    return show(
      values.json,
      list,
      () =>
        `${list.map(inWords).join("") || "No PR is open here.\n"}${silent.length ? `GitHub didn't answer for ${silent.join(", ")}, or it isn't on GitHub: its PRs aren't here.\n` : ""}`
    );
  },
};

export const pr: Command = {
  name: "pr",
  does: "one PR: read it, open it or write its text, link it to another",
  use: [
    "pr get <pr> [--json]",
    "pr set <pr> --link <pr> [--note <why>]",
    "pr set <pr> --unlink <pr>",
    "pr write [--words <file | ->] [--title <title>] [--base <branch>] [--draft]",
  ],
  more: "write opens the PR of the branch checked out here, or writes the open one's text again: your words, those it has with no --words, then its flows, flags, doubts and changed files. What stands under a last line --- in your words closes the body. Nothing is sent while a flag is unanswered or the branch isn't pushed.\nA PR goes by its number, 12, in a workspace with its repo's folder, app#12, or by its branch. A link is treefy's own, a word between agents on two PRs that belong together: neither the app nor GitHub shows it.",
  writes: changes,
  async run(words, ctx) {
    const [verb, after] = verbIn(words, ["get", "set", "write"]);
    const { values: v, rest } = read(after, {
      base: { type: "string" },
      draft: { type: "boolean" },
      title: { type: "string" },
      words: { type: "string" },
      link: { type: "string" },
      unlink: { type: "string" },
      note: { type: "string" },
    });
    if (verb === "write" && !rest.length) {
      return writePr(
        ctx.dir,
        {
          base: v.base,
          draft: v.draft,
          title: v.title,
          words: await wordsAt(ctx.dir, v.words, ctx.stdin),
        },
        gh
      );
    }
    if (!verb || verb === "write" || !rest[0]) {
      return misused();
    }
    const { root, store, all } = await readPrs(ctx.dir);
    const one = prNamed(all, rest[0], root);
    if (verb === "get") {
      return show(v.json, one, () => inWords(one));
    }
    const word = v.link ?? v.unlink;
    if (
      word === undefined ||
      (v.link !== undefined && v.unlink !== undefined)
    ) {
      return misused();
    }
    const other = prNamed(all, word, root);
    if (v.link === undefined) {
      if (
        !deleteLink(store, one.id, other.id) &&
        !deleteLink(store, other.id, one.id)
      ) {
        throw new Error(`no link between ${one.name} and ${other.name}`);
      }
      return `Took away the link between ${one.name} and ${other.name}.\n`;
    }
    if (one === other) {
      throw new Error("a PR links to another, not to itself");
    }
    const link: PrLink = {
      from: one.id,
      to: other.id,
      ...(v.note && { note: v.note }),
    };
    saveLink(store, link);
    return show(v.json, link, () => `Linked ${one.name} to ${other.name}.\n`);
  },
};

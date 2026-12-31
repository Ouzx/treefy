import { isUtf8 } from "node:buffer";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
  addedNode,
  changedNode,
  deletedDoc,
  deletedNode,
  movedDoc,
  movedNode,
  newDoc,
  nodeIn,
  own,
  parse,
  plural,
  readNode,
  readNodes,
  review,
  sectionIn,
  sectionLabel,
  setLegend,
  setSection,
  setTitle,
  setTree,
  treeDoc,
} from "@treefy/core";
import type { Files, Flag, Spot } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { hold, home, inTurn } from "@treefy/local/shared/notes";

import {
  changes,
  misused,
  read,
  show,
  verbIn,
  wordsOf,
} from "../shared/command";
import type { Command } from "../shared/command";
import {
  pathAt,
  fromTop,
  git,
  inRepo,
  newAt,
  nodeAt,
  pathIn,
  there,
  topOf,
} from "../shared/repo";
import { mergeHere, metSaid } from "./doc.merge";

/** The flags the doc verbs report, each with its fix; none refuses a write, as a flow can be written before its code. */
const FIX = {
  stale: "point it at what exists, or drop it",
  orphan: "rename it to a node's label, or remove it",
  unreachable: "link it from a node of a doc the root reaches",
} as const;
type Fixable = Extract<Flag, { kind: keyof typeof FIX }>;
/** A part's words (`#` and code in backticks) that start no one place: other words mend it, never another name. */
const fixOf = (f: Fixable) =>
  f.kind === "stale" && f.ref.startsWith("#`")
    ? "copy the words its one place starts with, a few more where two start so, or drop it"
    : FIX[f.kind];

/** What a change to the docs did: the files it wrote and deleted, from the repo's top, what the review flags in them, and what it was about. */
interface Wrote {
  wrote: string[];
  deleted: string[];
  /** The nodes it was about, by their names now. */
  nodes?: string[];
  /** The sections that went with a node, by their headings. */
  sections?: string[];
  /** What was there and isn't now, none of it asked for: markers and notes a new line leaves out, a legend a new tree does, must-read by a node above. */
  lost?: string[];
  flags: { text: string; fix: string }[];
}
/** What a change asks for: the files, by path from their repo's top, and what it's about. */
type Change = { files: Files } & Pick<Wrote, "nodes" | "sections" | "lost">;

const bare = (path: string) => path.replace(/\.md$/i, "");
const lastOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** Whether a flag says a link names one of these docs, or a node of one, that isn't there. */
const linksInto = (f: Flag, docs: readonly string[]) => {
  const link =
    f.kind === "stale" && /^\[\[([^#|\]\\]+)/.exec(f.ref)?.[1]!.trim();
  return !!link && docs.some((d) => lastOf(bare(d)) === lastOf(bare(link)));
};

/**
 * Writes a change's files whole or none of them: each beside its place first, then all put there, and only then what goes is deleted,
 * so a doc that can't be written where it moves stays where it was. A link the repo holds stays one, the file it leads to written.
 * Nothing once its turn, by the lock of this path, has passed to another, nor over a file that isn't UTF-8, whose other words were
 * read as signs that stand for none.
 */
function save(top: string, files: Files, turn: string) {
  for (const file of files.keys()) {
    const path = join(top, file);
    if (existsSync(path) && !isUtf8(readFileSync(path))) {
      throw new Error(
        `${file} is not UTF-8, so writing it would lose words: save it as UTF-8 first`
      );
    }
  }
  const ready: [string, string][] = [];
  try {
    for (const [file, text] of files) {
      if (text === undefined) {
        continue;
      }
      const path = join(top, file);
      mkdirSync(dirname(path), { recursive: true });
      const at = existsSync(path) ? realpathSync(path) : path;
      const temp = `${at}.${process.pid}.tmp`;
      ready.push([temp, at]);
      writeFileSync(temp, text, { mode: modeOf(at) });
    }
    inTurn(turn);
    for (const [temp, at] of ready) {
      renameSync(temp, at);
    }
  } finally {
    for (const [temp] of ready) {
      rmSync(temp, { force: true });
    }
  }
  for (const [file, text] of files) {
    if (text === undefined) {
      rmSync(join(top, file));
    }
  }
}
const modeOf = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.mode;

/**
 * Changes tree docs in the repo that holds the one at `path`, as `make` has it from that repo's top and the doc's path there; a problem
 * refuses, writing nothing. Two agents changing docs of one folder take turns, so neither writes over what the other did. Then the flags
 * the review raises on them, and on the links into them, each with its fix: as the uncommitted change of the repo or worktree that holds
 * them, in its workspace, whose other repos may link into them.
 */
async function write(
  dir: string,
  path: string,
  make: (top: string, at: string) => Change | Promise<Change>
): Promise<Wrote> {
  const root = topOf(dir);
  let top: string;
  let done: Change;
  let free = () => {};
  try {
    if (!inRepo(root, path)) {
      throw new Error(`outside the repo at ${root}`);
    }
    top = topOf(there(dirname(path)));
    // In the folder's own git folder, so nothing shows in the repo
    const turn = join(
      git("-C", top, "rev-parse", "--absolute-git-dir").trim(),
      "treefy-docs"
    );
    free = hold(turn);
    done = await make(top, fromTop(top, path));
    for (const file of done.files.keys()) {
      if (!inRepo(top, join(top, file))) {
        throw new Error(`${file} is outside the repo at ${top}`);
      }
    }
    save(top, done.files, turn);
  } catch (e) {
    throw new Error(
      `${fromTop(root, path)}: ${e instanceof Error ? e.message : e}`,
      { cause: e }
    );
  } finally {
    free();
  }
  const about = [...done.files.keys()];
  const wrote = about.filter((f) => done.files.get(f) !== undefined);
  const said = (file: string) => fromTop(root, join(top, file));
  const around = await home(io, top);
  const inner = await pathIn(around.root, top);
  const r = await review(
    io,
    around.root,
    { kind: "worktree", path: top },
    linkedRepos(around.store)
  );
  /** Whether a doc is one of this repo's, not another's in the workspace. */
  const mine = (doc: string) => !inner || doc.startsWith(`${inner}/`);
  return {
    ...(done.sections && { sections: done.sections }),
    ...(done.lost?.length && { lost: done.lost }),
    ...(done.nodes && {
      nodes: done.nodes.map((n) => {
        const at = nodeIn(n);
        return `${said(at.doc)}#${at.node}`;
      }),
    }),
    wrote: wrote.map(said),
    deleted: about.filter((f) => !wrote.includes(f)).map(said),
    flags: r.flags
      .filter(
        (f): f is Fixable =>
          f.kind in FIX &&
          "doc" in f &&
          ((mine(f.doc) && wrote.includes(own(f.doc, inner))) ||
            linksInto(f, about))
      )
      .map((f) =>
        mine(f.doc)
          ? { text: own(f.text, inner), fix: fixOf(f) }
          : {
              text: f.text,
              fix: `${fixOf(f)}${root === around.root ? "" : `, run in ${around.root}`}`,
            }
      ),
  };
}

/** What a change did, in words: the files, then each flag with its fix, and last the nodes it was about, a line each, by the names they have now. */
const inWords = ({
  wrote,
  deleted,
  nodes = [],
  sections,
  lost,
  flags,
}: Wrote) => {
  const did = [
    ...(deleted.length ? [`deleted ${deleted.join(", ")}`] : []),
    ...(wrote.length ? [`wrote ${wrote.join(", ")}`] : []),
    ...(sections?.length
      ? [
          `${plural(sections.length, "section")} gone with it: ${sections.join(", ")}`,
        ]
      : []),
    ...(lost ? [`gone with that: ${lost.join(", ")}`] : []),
    ...(flags.length
      ? [
          `the review flags ${wrote.length > 1 ? "them" : "it"}, each with its fix`,
        ]
      : []),
  ].join("; ");
  return `${[
    `${did[0]!.toUpperCase()}${did.slice(1)}${flags.length ? ":" : "."}`,
    ...flags.map((f) => `- ${f.text} → ${f.fix}`),
    ...nodes,
  ].join("\n")}\n`;
};

/** The doc at a path from a repo's top, refused when there is none. */
const existing = (top: string, at: string) => {
  const path = join(top, at);
  if (!existsSync(path)) {
    throw new Error("no such file: treefy doc add writes a new doc");
  }
  return readFileSync(path, "utf-8");
};
const legendOf = (md: string) => parse(treeDoc(md)?.tree ?? "").legend;
/** A change to one doc's own text. */
const one =
  (make: (md: string) => string) =>
  (top: string, at: string): Change => ({
    files: new Map([[at, make(existing(top, at))]]),
  });

/** What treefy doc set changes of a doc, each left as it is when it isn't given. */
interface DocParts {
  tree?: string;
  title?: string;
  legend?: string;
}
/**
 * treefy doc add (`add`), with a title: a new doc. treefy doc set, or edit: a doc's tree, title or legend, those given. A tree is given
 * fenced or plain and written as Tidy draws it.
 */
export const docOf = (
  dir: string,
  path: string,
  { tree = "", title, legend }: DocParts,
  add = false
) =>
  write(dir, path, (top, at) => {
    if (add) {
      if (existsSync(path)) {
        throw new Error("already there: treefy doc set rewrites its tree");
      }
      if (!path.endsWith(".md")) {
        throw new Error("a tree doc's file ends in .md");
      }
      return { files: new Map([[at, newDoc(title ?? "", tree)]]) };
    }
    const md = existing(top, at);
    const alone = title !== undefined || legend !== undefined;
    const drawn = alone && !tree.trim() ? md : setTree(md, tree);
    const titled = title === undefined ? drawn : setTitle(drawn, title);
    const names = Object.entries(legendOf(md));
    const now = legendOf(drawn);
    return {
      files: new Map([
        [at, legend === undefined ? titled : setLegend(titled, legend)],
      ]),
      lost:
        legend === undefined
          ? names.flatMap(([m, name]) =>
              now[m] ? [] : [`the legend's ${m} ${name}`]
            )
          : [],
    };
  });

/** treefy section set: a node's section, by the node's name, set to the words given, or with no name the root's words; no words remove them. */
export const sectionOf = (
  dir: string,
  path: string,
  label: string,
  words: string
) =>
  write(
    dir,
    path,
    one((md) => setSection(md, sectionLabel(md, label), words))
  );

/** A doc's text and how it's named from the repo's top. */
async function docHere(dir: string, word: string) {
  const path = await pathAt(dir, word);
  const at = fromTop(topOf(dir), path);
  if (!existsSync(path)) {
    throw new Error(`${at}: no such file: treefy docs lists the tree docs`);
  }
  const md = readFileSync(path, "utf-8");
  const doc = treeDoc(md);
  if (!doc) {
    throw new Error(`${at}: not a tree doc: treefy docs lists them`);
  }
  return { path, at, md, doc };
}

const DOC = ["get", "add", "set", "edit", "move", "delete", "merge"] as const;
export const doc: Command = {
  name: "doc",
  does: "one tree doc: read, add, set its tree, title or legend, move or delete it; the links to it follow",
  use: [
    "doc get <path> [--json]",
    "doc add <path> <title> [<tree> | -]",
    "doc set <path> [<tree> | -] [--title <title>] [--legend <names>]",
    "doc move <path> <new path>",
    "doc delete <path>",
    "doc merge [<path>]",
  ],
  more: `get prints the tree, which set takes back. Its --json: path, title, tree, words (the root's), and nodes, as treefy nodes gives them.
The tree comes on stdin, fenced or plain, and is written as Tidy draws it; the words and sections stay. For a title or a legend alone, give nothing on stdin (</dev/null).
--legend "① must read" names the markers; "" takes the legend away.
move and delete change every [[link]] to the doc in this repo's docs. doc edit is doc set.
merge settles the tree docs a merge or a rebase left in conflict, by their nodes and not their lines, and stages them; exit 1 with what both sides changed, left for you.`,
  writes: changes,
  async run(words, ctx) {
    const [verb, after] = verbIn(words, DOC);
    const {
      values: v,
      rest: [at, more, extra],
    } = read(
      after,
      { title: { type: "string" }, legend: { type: "string" } },
      verb === "add" ? 3 : 2
    );
    if (verb === "merge" && !more) {
      const met = await mergeHere(ctx.dir, at);
      const left = met.some((m) => m.why ?? m.both[0]);
      return {
        code: left ? 1 : 0,
        text: v.json ? `${JSON.stringify(met, undefined, 2)}\n` : metSaid(met),
      };
    }
    if (!at || !verb || verb === "merge") {
      return misused();
    }
    if (verb === "get") {
      const d = await docHere(ctx.dir, at);
      const root = d.doc.sections.find((s) => !s.heading)?.body;
      return show(
        v.json,
        {
          path: d.at,
          title: d.doc.title,
          tree: d.doc.tree,
          ...(root && { words: root }),
          nodes: readNodes(d.at, d.md),
        },
        () => `${d.doc.tree}\n`
      );
    }
    if ((verb === "add" || verb === "move") && !more) {
      return misused();
    }
    if (verb === "delete" && more) {
      return misused();
    }
    const path =
      verb === "add" ? await newAt(ctx.dir, at) : await pathAt(ctx.dir, at);
    const to =
      verb === "move" && (await newAt(ctx.dir, more!, { word: at, path }));
    const done =
      verb === "add"
        ? await docOf(
            ctx.dir,
            path,
            { title: more, tree: await wordsOf(ctx, extra) },
            true
          )
        : to
          ? await write(ctx.dir, path, async (top, from) => ({
              files: await movedDoc(io, top, from, fromTop(top, to)),
            }))
          : verb === "delete"
            ? await write(ctx.dir, path, async (top, from) => ({
                files: await deletedDoc(io, top, from),
              }))
            : await docOf(ctx.dir, path, {
                title: v.title,
                legend: v.legend,
                // Typed in a terminal, with nothing piped in, a title or a legend alone doesn't wait for a tree
                tree:
                  ctx.terminal &&
                  more === undefined &&
                  (v.title ?? v.legend) !== undefined
                    ? ""
                    : await wordsOf(ctx, more),
              });
    return show(v.json, done, () => inWords(done));
  },
};

/** Where --before, --after or a node to go under says, in the doc it's in. */
async function spotAt(
  dir: string,
  v: { before?: string; after?: string },
  under?: string
): Promise<{ path: string; spot: (doc: string) => Spot }> {
  const given = [v.before, v.after, under].filter((x) => x !== undefined);
  if (given.length !== 1) {
    return misused(
      "say one place: the node to go under, --before <node> or --after <node>"
    );
  }
  const { path, node } = await nodeAt(dir, given[0]!);
  return {
    path,
    spot: (doc) => {
      const at = `${doc}#${node}`;
      return v.before === undefined
        ? v.after === undefined
          ? { under: at }
          : { after: at }
        : { before: at };
    },
  };
}

const NODE = ["get", "add", "set", "move", "delete"] as const;
const PLACE = {
  before: { type: "string" },
  after: { type: "string" },
} as const;
export const node: Command = {
  name: "node",
  does: "one node: read, add, change, rename, move or delete it; its section and the links to it follow",
  use: [
    "node get <doc>#<label> [--json]",
    "node add <doc>#<label of the node above> [<node> | -]",
    "node add (--before | --after) <doc>#<label> [<node> | -]",
    "node set <doc>#<label> [<node> | -]",
    "node set <doc>#<label> --label <new label>",
    "node move <doc>#<label> (<doc>#<label of the node above> | --before <node> | --after <node>)",
    "node delete <doc>#<label>",
  ],
  more: `A node goes by its label, its words before any arrow, dots or parentheses, without its number, what follows a colon still in it; treefy nodes <doc> lists them. Where two have the same, the ones above tell them apart: "docs/upload.md#Retry › Send it". No label, "docs/upload.md#", is the root.
get prints the node with what's under it as a tree, which set and add take back. A node is its line, its notes indented under it, and the branches under it:
  Try again → once a minute
  │     three times at most
  └── Give up → alert
set replaces the line and the notes, and what's under it only when given some; a number stays when the line gives none. --label renames it and keeps the rest.
add and move put it last under the node named, or right before or after one; add takes several, a line each. move and delete take what's under a node and their sections along; move goes to another doc too.
add, set and move end with the node's name as it is now, a line of its own.
get --json: at (its name), label, line, notes, section, code (what its line and section name), attach (the docs it opens), under, kids, tree, and must, true when it's must-read, else left out.`,
  writes: changes,
  async run(words, ctx) {
    const [verb, after] = verbIn(words, NODE);
    const { values: v, rest } = read(
      after,
      { ...PLACE, label: { type: "string" } },
      2
    );
    if (!verb) {
      return misused();
    }
    if (verb === "add") {
      const beside = (v.before ?? v.after) !== undefined;
      const [under, text] = beside ? [undefined, rest[0]] : rest;
      const { path, spot } = await spotAt(ctx.dir, v, under);
      const given = await wordsOf(ctx, text);
      const done = await write(ctx.dir, path, async (top, at) => {
        existing(top, at);
        const { files, names } = await addedNode(io, top, spot(at), given);
        return { files, nodes: names };
      });
      return show(v.json, done, () => inWords(done));
    }
    const [name, more] = rest;
    if (!name || !/#| › /.test(name)) {
      return misused("name a node: <doc>#<label>");
    }
    const { path, node: label } = await nodeAt(ctx.dir, name);
    if (verb === "get") {
      const d = await docHere(ctx.dir, nodeIn(name).doc);
      const one = readNode(d.at, d.md, label);
      return show(v.json, one, () => one.tree);
    }
    const named = (at: string) => `${at}#${label}`;
    if (verb === "set") {
      const text =
        v.label === undefined || more !== undefined
          ? await wordsOf(ctx, more)
          : undefined;
      const done = await write(ctx.dir, path, async (top, at) => {
        const {
          files,
          at: now,
          lost,
        } = await changedNode(io, top, named(at), { text, label: v.label });
        return { files, nodes: [now], lost };
      });
      return show(v.json, done, () => inWords(done));
    }
    if (verb === "move") {
      const to = await spotAt(ctx.dir, v, more);
      const done = await write(ctx.dir, path, async (top, at) => {
        const {
          files,
          at: now,
          lost,
        } = await movedNode(io, top, named(at), to.spot(fromTop(top, to.path)));
        return { files, nodes: [now], lost };
      });
      return show(v.json, done, () => inWords(done));
    }
    if (more) {
      return misused();
    }
    const done = await write(ctx.dir, path, (top, at) =>
      deletedNode(io, top, named(at))
    );
    return show(v.json, done, () => inWords(done));
  },
};

export const nodes: Command = {
  name: "nodes",
  does: "every node of a tree doc by its name, a line each, as the other commands take it",
  use: ["nodes <doc> [--json]"],
  more: "--json gives each as treefy node get does: at (its name), label, line, notes, section, code, attach, under, kids, and must, true when it's must-read, else left out.",
  async run(words, ctx) {
    const { values, rest } = read(words, {});
    if (!rest[0]) {
      return misused();
    }
    const d = await docHere(ctx.dir, rest[0]);
    const all = readNodes(d.at, d.md);
    return show(values.json, all, () => all.map((n) => `${n.at}\n`).join(""));
  },
};

const SECTION = ["get", "set", "delete"] as const;
export const section: Command = {
  name: "section",
  does: "a node's section, the words that go with it: read, set or delete it",
  use: [
    "section get <doc>#<label> [--json]",
    "section set <doc>#<label> [<words> | -]",
    "section delete <doc>#<label>",
  ],
  more: `With no label, "docs/upload.md#", the root's words, between the tree and the first section.
set takes Markdown, writes "## <label>" over it where the tree's order puts it, and with nothing on stdin (</dev/null) removes the section, one whose node is gone too.`,
  writes: changes,
  async run(words, ctx) {
    const [verb, after] = verbIn(words, SECTION);
    const {
      values: v,
      rest: [name, more],
    } = read(after, {}, 2);
    if (!verb || !name || !/^[^#]+(?:#| › )/.test(name)) {
      return misused();
    }
    const { path, node: label } = await nodeAt(ctx.dir, name);
    if (verb === "get") {
      const d = await docHere(ctx.dir, nodeIn(name).doc);
      const said = sectionIn(d.md, label);
      return show(v.json, { at: `${d.at}#${label}`, words: said }, () =>
        said ? `${said}\n` : ""
      );
    }
    if (verb === "delete" && more) {
      return misused();
    }
    const done = await sectionOf(
      ctx.dir,
      path,
      label,
      verb === "set" ? await wordsOf(ctx, more) : ""
    );
    return show(v.json, done, () => inWords(done));
  },
};

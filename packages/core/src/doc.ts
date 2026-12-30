import { drawSteps, merge, treeSteps } from "./diff";
import type { Step } from "./diff";
import { blocks } from "./fences";
import { movesOf, pairsOf } from "./pairs";
import { isTree, parse } from "./parse";
import type { Diff, Node, Tree } from "./parse";
import { bare, spans, textOf } from "./spans";
import type { Span } from "./spans";
import { rows } from "./tidy";
import { nodes } from "./view";

/** A Markdown file whose first block after its title is a tree; a section under it for each node that needs more words. */
export interface TreeDoc {
  /** The title's words, without the `#`. */
  title: string;
  /** The tree's fenced block, fence lines included. */
  tree: string;
  sections: Section[];
}

/** The words under a `## ` heading, up to the next one; the heading names a node by its label. Words between the tree and the first heading have the heading '' and belong to the root. */
export interface Section {
  heading: string;
  body: string;
}

/** A section in a doc diff: its node's id in the diff tree, whether it was added, removed or changed, and its lines, each led by ' ', '+' or '-'. */
export interface SectionChange {
  heading: string;
  node?: string;
  change?: Diff | "~";
  lines: string[];
}

/** A tree doc's change: its tree as a diff tree, and its sections. */
export interface DocDiff {
  tree: string;
  sections: SectionChange[];
  /** Each removed node that is an added one too, renamed, reworded or moved, with that one, by their ids in the diff tree (`pairsOf`); left out when none is. */
  pairs?: [was: string, now: string][];
  /** Those of them that aren't where they were, by their ids now: under another node, past one beside them (`movesOf`), or with a section that wasn't theirs; left out when none is. */
  moved?: string[];
}

const TITLE = /^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
/** A section's heading line: `## ` and the heading. */
export const HEADING = /^ {0,3}##[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;

/** The lines of a text, without the blank lines at either end. */
const trim = (lines: string[]) =>
  lines
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();

/** A Markdown text as a tree doc, or undefined when its first block after its title is not a tree. */
export function treeDoc(md: string): TreeDoc | undefined {
  const [head, tree, ...rest] = blocks(md);
  const lines =
    head?.code === undefined
      ? (head?.source.split("\n").filter((l) => l.trim()) ?? [])
      : [];
  const title = lines.length === 1 ? TITLE.exec(lines[0]!) : null;
  if (!title || tree?.code === undefined || !isTree(tree.code)) {
    return undefined;
  }
  const sections: Section[] = [];
  let heading = "";
  let body: string[] = [];
  const close = () => {
    if (heading || trim(body)) {
      sections.push({ heading, body: trim(body) });
    }
  };
  for (const block of rest) {
    if (block.code !== undefined) {
      body.push(block.source);
      continue;
    }
    for (const line of block.source.split("\n")) {
      const h = HEADING.exec(line);
      if (h) {
        close();
        heading = h[1]!;
        body = [];
      } else {
        body.push(line);
      }
    }
  }
  close();
  return { title: title[1]!, tree: tree.code, sections };
}

/** A node's name, which its section's heading gives: its words before its leader dots, an arrow or a cross-link, without its step number, markers, asides or the code of its part; each stretch of it `as` it's written. */
export function label(n: Node, as = (s: Span) => textOf([s])): string {
  const cut = n.spans.findIndex(
    (s) => s.kind === "leader" || s.kind === "arrow" || s.kind === "xref"
  );
  const words = (list: Span[]): string =>
    list
      .map((s) =>
        s.kind === "aside" ||
        s.kind === "step" ||
        s.kind === "option" ||
        s.kind === "marker" ||
        s.kind === "part"
          ? ""
          : "spans" in s
            ? words(s.spans)
            : as(s)
      )
      .join("");
  return words(cut === -1 ? n.spans : n.spans.slice(0, cut))
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** A changed legend's line in a diff tree. */
const LEGEND = /^[-+]Legend: [①-⑳]/;
/** A section's lines, without the title and the legend `docDiff` puts before the root's words: they're read with those, and are none of a flow's. */
export const wordsIn = ({ heading, lines }: SectionChange) =>
  heading ? lines : lines.filter((l) => !/^[-+]# /.test(l) && !LEGEND.test(l));

/** Markdown's lines by their words alone (`bare`); in a fenced block each as written, where a backtick or a `#` is the code's own. */
export const bareLines = (
  lines: readonly string[],
  words = (l: string) => bare(spans(l))
): string[] =>
  (lines.length ? blocks(lines.join("\n")) : []).flatMap((b) =>
    b.source.split("\n").map((l) => (b.code === undefined ? words(l) : l))
  );

const spaced = (heading: string) => heading.replaceAll(/\s+/g, " ");

/** The node each heading names in a version of a doc, the first of its nodes by that label, as its id in the diff tree (`at`): there, what stays under a node that got another name comes after all that went from it, so its order isn't the version's. */
function byHeading(
  version: readonly [string, Node][],
  at: ReadonlyMap<Node, string>
) {
  const out = new Map<string, string>();
  for (const [, n] of version) {
    const [name, id] = [label(n), at.get(n)];
    if (name && id !== undefined && !out.has(name)) {
      out.set(name, id);
    }
  }
  return out;
}

/**
 * Sections in steps, one that only stands elsewhere in its doc as one, where it is now: its words are compared, not its place, which says
 * nothing of its node. Of two under one heading none is told from the other, and they stay as they are.
 */
function settled(
  steps: readonly Step<Section>[],
  was: (s: Section) => string,
  is: (s: Section) => string,
  /** Whether both are one node's. */
  same: (a: Section, b: Section) => boolean
): Step<Section>[] {
  const gone = new Map<string, Section[]>();
  const come = new Map<string, Section[]>();
  for (const s of steps) {
    if (s.op === "-") {
      gone.set(was(s.a), [...(gone.get(was(s.a)) ?? []), s.a]);
    } else if (s.op === "+") {
      come.set(is(s.b), [...(come.get(is(s.b)) ?? []), s.b]);
    }
  }
  const one = (key: string) => {
    const [a, b] = [gone.get(key) ?? [], come.get(key) ?? []];
    return a.length === 1 && b.length === 1 && same(a[0]!, b[0]!);
  };
  return steps.flatMap((s): Step<Section>[] =>
    s.op === "-" && one(was(s.a))
      ? []
      : s.op === "+" && one(is(s.b))
        ? [{ op: " ", a: gone.get(is(s.b))![0]!, b: s.b }]
        : [s]
  );
}

/** A tree doc against itself, as `docDiff` has two that say the same, its tree read once; none where that tree is itself a diff's, whose marks go. */
function unchanged(doc: TreeDoc, drawn: Tree[]): DocDiff | undefined {
  const now = parse(doc.tree);
  const all = nodes(now);
  if (all.some(([, n]) => n.diff || n.notes.some((x) => x.diff))) {
    return undefined;
  }
  drawn.push(now);
  const at = doc.sections.length
    ? byHeading(all, new Map(all.map(([id, n]) => [n, id])))
    : new Map<string, string>();
  const root = all[0]?.[0];
  return {
    tree: drawSteps(rows(now).map((r) => ({ op: " ", a: r, b: r }))),
    sections: doc.sections.map(({ heading, body }) => {
      const node = heading ? at.get(spaced(heading)) : root;
      return {
        heading,
        ...(node !== undefined && { node }),
        lines: body.split("\n").map((l) => ` ${l}`),
      };
    }),
  };
}

/**
 * Two versions of a tree doc (undefined where there is none): the tree as Diff draws it; which of its removed nodes are added ones too
 * (`pairsOf`); and each section, added, removed, changed or the same, with its node in the diff tree. Sections pair by heading, and one
 * whose node got another name goes on under that one; one that is another node's now, the first of its name, went from the one and came to
 * the other. One of the version after finds its node among the lines not removed, a removed one among the lines not added.
 * A new title, or other names for the markers, no node's line says: they go before the root's words, so a reader is shown them, and
 * that must-read went. `drawn` is given the diff tree as read.
 */
export function docDiff(
  before: TreeDoc | undefined,
  after: TreeDoc | undefined,
  drawn: Tree[] = []
): DocDiff {
  const same = before && before === after && unchanged(before, drawn);
  if (same) {
    return same;
  }
  const [old, now] = [parse(before?.tree ?? ""), parse(after?.tree ?? "")];
  const lines = treeSteps(old, now);
  const {
    steps,
    pairs: paired,
    moved: elsewhere,
  } = before && after && lines.some((s) => s.op !== " ")
    ? movesOf(
        lines,
        pairsOf(lines, { tree: old, doc: before }, { tree: now, doc: after }),
        old,
        now
      )
    : { steps: lines, pairs: [], moved: new Set<Node>() };
  const tree = drawSteps(steps);
  const made: Node[] = [];
  const read = parse(tree, made);
  drawn.push(read);
  const all = nodes(read);
  const byId = new Map(all);
  const idOf = new Map(all.map(([id, n]) => [n, id]));
  // Each line of a node is one of the diff tree's, in the same order. A tree whose first line is a branch has a root with none of its own
  const at = new Map(
    steps
      .filter((s) => (s.b ?? s.a).node)
      .flatMap(({ a, b }, i) =>
        [a, b].flatMap((r): [Node, string][] =>
          r?.node ? [[r.node, idOf.get(made[i]!)!]] : []
        )
      )
  );
  const pairs: [string, string][] = [];
  const moved = new Set<string>();
  for (const [w, n] of paired) {
    const [was, is] = [at.get(w), at.get(n)];
    if (was !== undefined && is !== undefined) {
      pairs.push([was, is]);
      if (elsewhere.has(n)) {
        moved.add(is);
      }
    }
  }

  const head =
    before && after
      ? [
          ...(before.title === after.title
            ? []
            : [`-# ${before.title}`, `+# ${after.title}`]),
          ...tree.split("\n").filter((l) => LEGEND.test(l)),
        ]
      : [];
  const some = head.length || before?.sections.length || after?.sections.length;
  const [there, here] = (
    [
      [old, "+"],
      [now, "-"],
    ] as const
  ).map(([version, other]) => {
    const out = byHeading(some ? nodes(version) : [], at);
    const root = all.find(([id, n]) => n.diff !== other && !id.includes("."));
    return root ? out.set("", root[0]) : out;
  }) as [Map<string, string>, Map<string, string>];
  const to = new Map(pairs);
  const heads = new Set(after?.sections.map((s) => spaced(s.heading)));
  /** What a heading before the change is after it: its node's new name, where the doc has a section by that. */
  const headings = new Map(
    before?.sections.map(({ heading }) => {
      const id = to.get(there.get(spaced(heading)) ?? "");
      const name = heading && id !== undefined ? label(byId.get(id)!) : "";
      return [
        heading,
        heads.has(name) && here.get(name) === id ? name : spaced(heading),
      ];
    })
  );
  // Each heading tidied once: every comparison reads it
  const tidy = new Map(after?.sections.map((s) => [s, spaced(s.heading)]));
  const kept = settled(
    merge(
      before?.sections ?? [],
      after?.sections ?? [],
      (x, y) => headings.get(x.heading) === tidy.get(y)
    ),
    (x) => headings.get(x.heading)!,
    (y) => tidy.get(y)!,
    (x, y) => {
      const had = there.get(spaced(x.heading));
      return (had && (to.get(had) ?? had)) === here.get(tidy.get(y)!);
    }
  ).flatMap((s): Step<Section>[] => {
    const had = s.a?.heading && there.get(spaced(s.a.heading));
    const has = s.b?.heading && here.get(spaced(s.b.heading));
    if (s.op !== " " || (had && (to.get(had) ?? had)) === has) {
      return [s];
    }
    if (had && has) {
      return [
        { op: "-", a: s.a },
        { op: "+", b: s.b },
      ];
    }
    // A heading that names no node, before the change or after it: the one it does name isn't as it was
    for (const [was, now] of pairs) {
      if (was === had || now === has) {
        moved.add(now);
      }
    }
    return [s];
  });
  const sections: SectionChange[] = kept.map((s) => {
    const lines = merge(
      s.a?.body.split("\n") ?? [],
      s.b?.body.split("\n") ?? [],
      (x, y) => x === y
    ).map((l) => `${l.op}${l.b ?? l.a}`);
    const node = (s.op === "-" ? there : here).get(
      spaced((s.b ?? s.a).heading)
    );
    const change =
      s.op === " " ? (lines.some((l) => l[0] !== " ") ? "~" : undefined) : s.op;
    return {
      heading: (s.b ?? s.a).heading,
      ...(node && { node }),
      ...(change && { change }),
      lines,
    };
  });
  if (head.length) {
    const own = sections[0]?.heading === "" ? sections.shift()!.lines : [];
    const node = here.get("");
    sections.unshift({
      heading: "",
      ...(node && { node }),
      change: "~",
      lines: [...head, ...(own.length ? [" ", ...own] : [])],
    });
  }
  return {
    tree,
    sections,
    ...(pairs.length > 0 && { pairs }),
    ...(moved.size > 0 && { moved: [...moved] }),
  };
}

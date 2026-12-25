import { label, namesOf, nodes, treeDoc } from "@treefy/core";
import type { Span } from "@treefy/core";
import { useMemo, useState } from "preact/hooks";

import { Spans } from "../../shared/bits";
import { FlowTree } from "../../shared/FlowTree";
import { Book, PathIcon } from "../../shared/icons";
import { render as md } from "../../shared/md";
import { codeOf, openDoc, openRef, openRefAt, peek } from "../../shared/named";
import { model, parts, rootOf, titled } from "../../shared/tree";
import type { TreeModel } from "../../shared/tree";
import { splitPath, toggle } from "../../shared/util";
import { NotHere } from "../settings/LinkedRepos";
import { noted, Step, useNow } from "./Step";
import type { Doc, Frame } from "./Step";

/**
 * A node of a tree by the name a link or another node gives it: its label, or as much of its path as tells it apart; with none given,
 * the tree's root, which a tree of several has none of.
 */
function nodeBy(m: TreeModel, want: string | undefined) {
  if (!want) {
    return rootOf(m.order);
  }
  const names = [...namesOf(m.tree)];
  return (
    [...m.names].find(([, n]) => n === want) ??
    names.find(([, n]) => n === want || n.endsWith(` › ${want}`))
  )?.[0];
}

/** A line's or a note's words without the code it names, which reads apart under them. */
const words = (spans: Span[]): Span[] => {
  const { name: head, desc } = parts(spans);
  return head.length && desc.length
    ? [...head, { kind: "text", text: ": " }, ...desc]
    : [...head, ...desc];
};

/**
 * A tree doc, at a node: what the node says, its section's words, the code it names, then what's under it as a tree folded to its
 * first level; with no node, the doc's own words and its whole tree. A node pressed in it, a doc or a file goes a step on.
 */
export function InDoc({ s, ...frame }: Frame & { s: Doc }) {
  const text = useNow(s.doc, s.at);
  const doc = useMemo(() => (text ? treeDoc(text) : undefined), [text]);
  const m = useMemo(() => model(doc?.tree ?? ""), [doc]);
  const id = nodeBy(m, s.node);
  const n = id === undefined ? undefined : m.byId.get(id);
  // What's under it, as the branches of a root that says nothing, as the words above say it; a tree of several roots, whole
  const tree = useMemo(
    () =>
      n
        ? { ...m.tree, roots: [{ ...n, spans: [], notes: [] }] }
        : { ...m.tree, roots: s.node ? [] : m.tree.roots },
    [m, n]
  );
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // Its ids in that tree: from it down
  const own = (x: string) => (n ? id + x.slice(1) : x);
  const closed = new Set(
    nodes(tree).flatMap(([x, y]) =>
      y.children.length && x.includes(".") && !open.has(x) ? [x] : []
    )
  );
  const title = (
    <span class="pk-f">
      <Book size={14} />
      <b>{doc?.title ?? splitPath(s.doc).name}</b>
    </span>
  );
  if (text === null) {
    return (
      <Step title={title} {...frame}>
        <div class="pk-wait" />
      </Step>
    );
  }
  if (!doc || (s.node && !n)) {
    return (
      <Step title={title} {...frame}>
        {text === undefined ? (
          <NotHere path={s.doc} />
        ) : (
          <p class="pk-none">
            {doc ? `No node is named ${s.node} in it now.` : "It has no tree."}
          </p>
        )}
      </Step>
    );
  }
  // The root's own words are the ones under the tree, before the first section; its name, the doc's title, is said already
  const root = !n || id === rootOf(m.order);
  const heading = root ? "" : label(n);
  const section = doc.sections.find((x) => x.heading === heading)?.body.trim();
  const said = parts(n?.spans ?? []);
  const [head, desc] = root
    ? [[], said.desc.length ? said.desc : (titled(said.name)?.[1] ?? [])]
    : [said.name, said.desc];
  const refs = [
    ...new Map(
      (n ? codeOf(s.doc, n) : []).map((pl) => [
        `${pl.path}#${pl.symbol ?? pl.line ?? ""}`,
        pl,
      ])
    ).values(),
  ];
  const on = s.at;
  const links = {
    onRef: (pl: { path: string; line?: number; symbol?: string }) =>
      void openRef(s.doc, pl, on),
    onWiki: (l: { doc: string; node?: string }) => openDoc(l, on),
  };
  return (
    <Step title={title} {...frame}>
      <div
        class="pk-doc"
        data-at={JSON.stringify(noted({ doc: s.doc, node: n && label(n) }))}
        onClick={(e) => openRefAt(s.doc, e, on)}
      >
        {head.length > 0 && (
          <h3>
            <Spans spans={head} {...links} />
          </h3>
        )}
        {desc.length > 0 && (
          <p>
            <Spans spans={desc} {...links} />
          </p>
        )}
        {n?.notes.map((x, i) => (
          <p key={i}>
            <Spans spans={words(x.spans)} {...links} />
          </p>
        ))}
        {section && (
          <div
            class="prose"
            dangerouslySetInnerHTML={{ __html: md(section) }}
          />
        )}
        {refs.length > 0 && (
          <div class="pk-code-of">
            {refs.map((pl) => (
              <button
                type="button"
                key={`${pl.path}#${pl.symbol ?? pl.line ?? ""}`}
                class="s-coderef"
                title={pl.path}
                onClick={(e) => {
                  e.stopPropagation();
                  peek({
                    path: pl.path,
                    line: pl.line,
                    symbol: pl.symbol,
                    at: on,
                  });
                }}
              >
                <PathIcon path={pl.path} size={13} />
                {splitPath(pl.path).name}
                {pl.symbol && <span>{pl.symbol}</span>}
              </button>
            ))}
          </div>
        )}
        {tree.roots.some((x) => x.children.length) && (
          <FlowTree
            tree={tree}
            doc={s.doc}
            dense
            closed={closed}
            onPress={(x) =>
              peek({
                doc: s.doc,
                node: namesOf(m.tree).get(own(x)),
                at: on,
              })
            }
            onFold={(x) => setOpen((o) => toggle(o, x))}
            {...links}
          />
        )}
      </div>
    </Step>
  );
}

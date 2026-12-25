import { docDiff, namesOf, nodes, treeDoc } from "@treefy/core";
import type { Review, TreeDoc } from "@treefy/core";
import { useMemo, useState } from "preact/hooks";

import { Words } from "../../shared/bits";
import { docView } from "../../shared/derive";
import { FlowTree } from "../../shared/FlowTree";
import { Book } from "../../shared/icons";
import {
  fileNamed,
  openDoc,
  openRef,
  openRefAt,
  peek,
  resolveDoc,
} from "../../shared/named";
import { rootOf } from "../../shared/tree";
import type { TreeModel } from "../../shared/tree";
import { splitPath, toggle } from "../../shared/util";
import { project } from "../../store";
import { linesOf, nameOf, prose, refsOf, short } from "../review/prose";
import { NotHere } from "../settings/LinkedRepos";
import { noted, Step, useNow } from "./Step";
import type { Doc, Frame } from "./Step";

/** A tree doc read by itself, as a review reads the ones its change leaves alone. */
export const viewOf = (path: string, doc: TreeDoc) =>
  docView({ links: [] } as unknown as Review, {
    path,
    title: doc.title,
    status: "unchanged",
    attach: [],
    ...docDiff(doc, doc),
  });

/** The doc a link names, for its words where the link gives none (modules/review/prose.ts). */
export const docOf = (link: string) => {
  const cat = project.value!.catalog;
  const path = resolveDoc(cat, link);
  return cat.flows.find((f) => f.path === path);
};

/** What's under a node, as the branches of a root that says nothing, where its words are said above it; with no node, the whole tree. */
export const branchesOf = ({ tree, byId }: TreeModel, id?: string) =>
  id === undefined
    ? tree
    : { ...tree, roots: [{ ...byId.get(id)!, spans: [], notes: [] }] };

/**
 * A node of a tree by the name a link or another node gives it: its label, or as much of its path as tells it apart; with none given,
 * the tree's root, which a tree of several has none of.
 */
function nodeBy(m: TreeModel, want: string | undefined) {
  if (!want) {
    return rootOf(m.order);
  }
  return (
    [...m.names].find(([, n]) => n === want) ??
    [...namesOf(m.tree)].find(([, n]) => n === want || n.endsWith(` › ${want}`))
  )?.[0];
}

/**
 * A tree doc, at a node: what it says, as Review says it, the code it names, then what's under it as a tree folded to its first level;
 * with no node, the doc's own words and its whole tree. A node pressed in it, a doc or a file goes a step on.
 */
export function InDoc({ s, ...frame }: Frame & { s: Doc }) {
  const text = useNow(s.doc, s.at);
  const v = useMemo(() => {
    const doc = text ? treeDoc(text) : undefined;
    return doc && viewOf(s.doc, doc);
  }, [text]);
  const id = v && nodeBy(v.m, s.node);
  const n = id === undefined ? undefined : v!.m.byId.get(id);
  const said = useMemo(() => {
    if (!v || id === undefined) {
      return undefined;
    }
    const now = { v, id };
    const one = { kind: "" as const, pairs: [{ now }] };
    return {
      name: id === rootOf(v.m.order) ? "" : nameOf(now),
      text: prose(linesOf(one), docOf),
      refs: refsOf(one),
    };
  }, [v, id]);
  const tree = useMemo(() => v && branchesOf(v.m, id), [v, id]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const title = (
    <span class="pk-f">
      <Book size={14} />
      <b>{v?.doc.title ?? splitPath(s.doc).name}</b>
    </span>
  );
  if (!v || !tree || (s.node && !n)) {
    return (
      <Step title={title} {...frame}>
        {text === null ? (
          <div class="pk-wait" />
        ) : text === undefined ? (
          <NotHere path={s.doc} />
        ) : (
          <p class="pk-none">
            {v ? `No node is named ${s.node} in it now.` : "It has no tree."}
          </p>
        )}
      </Step>
    );
  }
  const on = s.at;
  return (
    <Step title={title} {...frame}>
      <div
        class="pk-doc"
        data-at={JSON.stringify(noted(s))}
        onClick={(e) => openRefAt(s.doc, e, on)}
      >
        {said?.name && (
          <h3>
            <Words text={said.name} />
          </h3>
        )}
        {said && (said.text.length > 0 || said.refs.length > 0) && (
          <div class="says prose">
            {said.text.map(({ html, more }, i) =>
              more ? (
                <details key={i}>
                  <summary>{more} more lines</summary>
                  <div dangerouslySetInnerHTML={{ __html: html }} />
                </details>
              ) : (
                <div key={i} dangerouslySetInnerHTML={{ __html: html }} />
              )
            )}
            {said.refs.length > 0 && (
              <p class="saysof">
                Its code:{" "}
                {said.refs.map((r, i) => (
                  <span key={`${r.path}#${r.symbol ?? r.line ?? ""}`}>
                    {i > 0 && ", "}
                    <button
                      type="button"
                      class="hereref"
                      title={fileNamed(s.doc, r.path)}
                      data-path={r.path}
                      data-line={r.line}
                      data-symbol={r.symbol}
                    >
                      {short(r)}
                    </button>
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
        {tree.roots.some((x) => x.children.length) && (
          <FlowTree
            tree={tree}
            doc={s.doc}
            dense
            sel={undefined}
            closed={
              new Set(
                nodes(tree).flatMap(([x, y]) =>
                  y.children.length && x.includes(".") && !open.has(x)
                    ? [x]
                    : []
                )
              )
            }
            onPress={(x) =>
              peek({
                doc: s.doc,
                // Its id in the doc: from the node shown down
                node: namesOf(v.m.tree).get(n ? id + x.slice(1) : x),
                at: on,
              })
            }
            onFold={(x) => setOpen((o) => toggle(o, x))}
            onRef={(pl) => void openRef(s.doc, pl, on)}
            onWiki={(l) => openDoc(l, on)}
          />
        )}
      </div>
    </Step>
  );
}

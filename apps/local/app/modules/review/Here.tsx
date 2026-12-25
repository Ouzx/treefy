import { resolveLink } from "@treefy/core";
import type { Catalog } from "@treefy/core";
import { render } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";

import { docView } from "../../shared/derive";
import { FlowTree } from "../../shared/FlowTree";
import { pushLayer } from "../../shared/Modal";
import { fileNamed } from "../../shared/named";
import { ancestors } from "../../shared/tree";
import { active, project, reviews } from "../../store";
import { NamedCode, NodeWords, saysOf, useWhole } from "./NodeCard";

// What a reference in a node's words names, opened under the line it's in: from Review and the Wizard nothing leads to another page

/** The repo inside the workspace a doc is in, its path with a slash; "" for the workspace's own. */
const baseOf = (doc: string) =>
  Object.keys(project.value?.inner ?? {})
    .map((r) => `${r}/`)
    .filter((r) => doc.startsWith(r))
    .sort((a, b) => b.length - a.length)[0] ?? "";

/** The tree doc a link in another names, as its repo's docs write it. */
export const docNamed = (cat: Catalog, from: string, link: string) => {
  const path = resolveLink(
    cat.flows.map((f) => f.path),
    link,
    baseOf(from)
  );
  return cat.flows.find((f) => f.path === path);
};

/** What a word opens: the code it names, or a doc, whole or at one of its nodes. */
type Named =
  | { path: string; line?: number; symbol?: string }
  | { doc: string; node?: string };

/** Each word open, with what closes it. */
const opened = new WeakMap<Element, () => void>();

/**
 * Presses on the references in a node's words (`of` the node, `doc` its doc): what one names opens under its line, and another press on
 * the word, or Esc, closes it, the words around it where they were. Another node's words take it away.
 */
export function useHere(doc: string, of: string) {
  const ref = useRef<HTMLDivElement>(null);
  const shut = useRef(new Set<() => void>());
  useEffect(
    () => () => {
      for (const close of shut.current) {
        close();
      }
    },
    [of]
  );
  const onClick = (e: MouseEvent) => {
    const word = (e.target as Element).closest<HTMLElement>(
      "[data-path], [data-doc]"
    );
    if (!word || !ref.current?.contains(word)) {
      return;
    }
    e.stopPropagation();
    const was = opened.get(word);
    if (was) {
      return was();
    }
    const { path, line, symbol, doc: to, node } = word.dataset;
    const what: Named = path
      ? { path, line: line ? Number(line) : undefined, symbol }
      : { doc: to!, node };
    const box = document.createElement("div");
    box.className = "here";
    // Under its paragraph; in a list's item or a tree's row, at the end of it
    const block = word.closest(
      "li, .grp, p, pre, table, blockquote, h2, h3, h4"
    );
    if (block?.matches("li, .grp")) {
      block.append(box);
    } else {
      (block ?? word).after(box);
    }
    word.setAttribute("aria-expanded", "true");
    const close = () => {
      off();
      opened.delete(word);
      shut.current.delete(close);
      word.removeAttribute("aria-expanded");
      render(null, box);
      box.remove();
    };
    const off = pushLayer({ close });
    opened.set(word, close);
    shut.current.add(close);
    render(<Here what={what} from={doc} />, box);
  };
  return { ref, onClick };
}

function Here({ what, from }: { what: Named; from: string }) {
  const review = reviews.value.get(active.value ?? "");
  return "path" in what ? (
    <NamedCode place={{ ...what, path: fileNamed(from, what.path, review) }} />
  ) : (
    <HereDoc link={what} from={from} />
  );
}

/** A doc's node, its words and what hangs under it; or the whole doc, its tree. */
function HereDoc({
  link,
  from,
}: {
  link: { doc: string; node?: string };
  from: string;
}) {
  const review = reviews.value.get(active.value ?? "");
  const cat = project.value!.catalog;
  const flow = docNamed(cat, from, link.doc);
  const first = useMemo(() => {
    const mine = review?.docs.find((d) => d.path === flow?.path);
    return review && flow
      ? docView(review, mine ?? { ...flow, status: "unchanged", sections: [] })
      : undefined;
  }, [review, flow]);
  const v = useWhole(first, review);
  if (!v) {
    return <p class="faint">No tree doc named {link.doc} here.</p>;
  }
  // The node as the change leaves it, where its name is in the doc twice
  const id =
    link.node === undefined
      ? undefined
      : v.m.order.findLast((x) => v.m.names.get(x) === link.node);
  const under = v.m.order.filter(
    (x) => id === undefined || x.startsWith(`${id}.`)
  );
  const keep = new Set(
    id === undefined ? under : [...ancestors(id), id, ...under]
  );
  return (
    <div class="heredoc">
      <b>{link.node ?? v.doc.title}</b>
      {id !== undefined && <NodeWords says={saysOf(v, id)} has={false} />}
      {under.length > 0 && (
        <FlowTree tree={v.m.tree} keep={(x) => keep.has(x)} />
      )}
    </div>
  );
}

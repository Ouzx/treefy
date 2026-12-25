import { namesOf, nodes, treeDoc } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Empty, Loading, Words } from "../../shared/bits";
import { FlowTree } from "../../shared/FlowTree";
import { ArrowLeft, Book, FoldAll, UnfoldAll } from "../../shared/icons";
import { inField, stepTo, which } from "../../shared/keys";
import { openDoc, openRef, openRefAt, peek, peeking } from "../../shared/named";
import { reveal } from "../../shared/scroll";
import { useText } from "../../shared/text";
import { tip } from "../../shared/Tip";
import { ancestors, rootOf } from "../../shared/tree";
import { toggle } from "../../shared/util";
import { go, here, project, writeNote } from "../../store";
import { branchesOf, docOf, viewOf } from "../peek/InDoc";
import { linesOf, prose } from "../review/prose";
import type { Line } from "../review/prose";

/** A tree of more nodes than this opens with its first two levels alone. */
const LONG = 40;

/** A tree doc read whole, in the docs atlas's side: its words, its tree, then each node's section; read when it opens. */
export function DocPanel({
  path,
  node,
  onBack,
}: {
  path: string;
  node?: string;
  onBack: () => void;
}) {
  const text = useText(path);
  return (
    <div class="docpanel">
      {text === null ? (
        <Loading text="Reading the doc…" />
      ) : (
        <Doc key={path} path={path} text={text} node={node} onBack={onBack} />
      )}
    </div>
  );
}

function Doc({
  path,
  text,
  node,
  onBack,
}: {
  path: string;
  text: string | undefined;
  node?: string;
  onBack: () => void;
}) {
  const v = useMemo(() => {
    const doc = text ? treeDoc(text) : undefined;
    return doc && viewOf(path, doc);
  }, [text]);
  const up = useMemo(() => {
    const { flows } = project.value!.catalog;
    // The docs it hangs under, the root first; each doc once, as two may attach each other
    const up: { path: string; title: string }[] = [];
    for (let at = path; ;) {
      const f = flows.find((x) => x.attach.some((a) => a.doc === at));
      if (!f || f.path === path || up.some((x) => x.path === f.path)) {
        break;
      }
      up.unshift({ path: f.path, title: f.title });
      at = f.path;
    }
    return up;
  }, [path, project.value]);
  const root = v && rootOf(v.m.order);
  const tree = useMemo(() => v && branchesOf(v.m, root), [v]);
  const names = useMemo(() => v && namesOf(v.m.tree), [v]);
  const folds = useMemo(
    () =>
      tree
        ? nodes(tree).flatMap(([id, n]) =>
            id.includes(".") && n.children.length ? [id] : []
          )
        : [],
    [tree]
  );
  const [closed, setClosed] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        v && v.m.order.length > LONG
          ? folds.filter((id) => id.split(".").length > 2)
          : []
      )
  );
  const [hot, setHot] = useState<string | undefined>(node);
  const box = useRef<HTMLDivElement>(null);
  const row = (id: string) =>
    box.current?.querySelector(`[data-node="${CSS.escape(id)}"]`);
  // A node asked for, by the box or a link, is lit, what holds it unfolded, its section read, else its line
  useEffect(() => {
    if (!node) {
      return;
    }
    setHot(node);
    setClosed(
      (c) => new Set([...c].filter((x) => !ancestors(node).includes(x)))
    );
    requestAnimationFrame(() =>
      reveal(
        box.current?.querySelector(`[data-sec="${CSS.escape(node)}"]`) ??
          row(node),
        true
      )
    );
  }, [node]);
  const open = (id: string, on?: Element | null) => {
    setHot(id);
    peek({ doc: path, node: names?.get(id) }, on ?? undefined);
  };
  // W and S walk the nodes shown, D or Enter reads the one lit in place, F notes it; attached before the paint, as the atlas's keys are
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down", "in", "open"]);
      if (
        !k ||
        inField(e) ||
        document.querySelector(".scrim, :popover-open") ||
        (k === "open" &&
          (e.target as Element).closest?.("button, a, [role=button]"))
      ) {
        return;
      }
      if (k === "in" || k === "open") {
        if (hot && row(hot)) {
          e.preventDefault();
          open(hot, row(hot)!.querySelector(".gt"));
        }
        return;
      }
      const shown = [
        ...(box.current?.querySelectorAll<HTMLElement>("[data-node]") ?? []),
      ].map((x) => x.dataset.node!);
      const to =
        shown[stepTo(shown.length, shown.indexOf(hot!), k === "down") ?? -1];
      if (to) {
        e.preventDefault();
        setHot(to);
        reveal(row(to), false);
      }
    };
    document.addEventListener("keydown", keys);
    here.note =
      hot === undefined
        ? undefined
        : () => writeNote({ doc: path, node: v?.m.names.get(hot) });
    return () => {
      document.removeEventListener("keydown", keys);
      here.note = undefined;
    };
  });
  if (!v || !tree) {
    return (
      <Empty icon={<Book />} title="Not a tree doc">
        {path} has no tree after its title.
      </Empty>
    );
  }
  const says = (lines: readonly Line[]) =>
    prose(lines, docOf).map(({ html }, i) => (
      <div key={i} dangerouslySetInnerHTML={{ __html: html }} />
    ));
  const own = (lines: readonly string[]) =>
    lines.map((l): Line => ({ op: " ", text: l.slice(1) }));
  return (
    <>
      <div class="dph">
        <button
          type="button"
          class="btn small ghost"
          onClick={onBack}
          {...tip("Back to every doc", "out")}
        >
          <ArrowLeft size={13} /> All docs
        </button>
        <span class="spacer" />
        {folds.length > 0 && (
          <button
            type="button"
            class="iconbtn sm"
            aria-label={closed.size ? "Unfold the tree" : "Fold the tree"}
            {...tip(closed.size ? "Unfold the tree" : "Fold the tree")}
            onClick={() => setClosed(new Set(closed.size ? [] : folds))}
          >
            {closed.size ? <UnfoldAll size={14} /> : <FoldAll size={14} />}
          </button>
        )}
      </div>
      <div
        class="article"
        ref={box}
        data-at={JSON.stringify({ doc: path })}
        onClick={(e) => openRefAt(path, e)}
      >
        {up.length > 0 && (
          <div class="crumbs">
            {up.map((c) => (
              <span key={c.path}>
                <button
                  type="button"
                  onClick={() => go({ view: "docs", doc: c.path })}
                >
                  {c.title}
                </button>{" "}
                ›
              </span>
            ))}
          </div>
        )}
        <h1 title={path}>{v.doc.title}</h1>
        {root !== undefined && (
          <div class="says prose">
            {says(
              linesOf({
                kind: "",
                pairs: [{ now: { v, id: root } }],
              })
            )}
          </div>
        )}
        <FlowTree
          tree={tree}
          doc={path}
          dense
          closed={closed}
          sel={peeking.value ? undefined : hot}
          onPress={(id) => open(id)}
          onFold={(id) => setClosed((c) => toggle(c, id))}
          onRef={(pl) => void openRef(path, pl)}
          onWiki={openDoc}
        />
        {[
          ...v.m.order.flatMap((id) => {
            const s = id === root ? undefined : v.sections.get(id);
            return s ? [{ id, s }] : [];
          }),
          ...v.loose
            .filter((s) => s.heading)
            .map((s) => ({ id: s.heading, s })),
        ].map(({ id, s }) => (
          <section
            key={id}
            class="dsec"
            data-sec={id}
            data-at={JSON.stringify({ doc: path, node: v.m.names.get(id) })}
          >
            <h2>
              <Words text={s.heading} />
            </h2>
            <div class="says prose">{says(own(s.lines))}</div>
          </section>
        ))}
      </div>
    </>
  );
}

import { titleOf, treesIn } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Pill } from "../../shared/bits";
import { FlowTree } from "../../shared/FlowTree";
import { Logo } from "../../shared/icons";
import { filtered, model } from "../../shared/tree";
import { draw, drawing, go, route } from "../../store";

/** A paste that holds a tree draws it on a page of its own; any other is left to the page. */
export function pasted(e: ClipboardEvent) {
  const text = e.clipboardData?.getData("text/plain") ?? "";
  if (treesIn(text).length) {
    e.preventDefault();
    void draw(text).catch(() => {});
  }
}

/**
 * A text's trees on a page of their own: treefy's mark and the trees, nothing else. With none, or one the server no longer
 * keeps, a box to paste one in.
 */
export function Draw() {
  const { id } = route.value;
  // Undefined while it reads, null when there is none
  const [text, setText] = useState<string | null | undefined>(
    id ? undefined : null
  );
  useEffect(() => {
    if (!id) {
      setText(null);
      return;
    }
    let live = true;
    setText(undefined);
    drawing(id).then(
      (t) => live && setText(t ?? null),
      () => live && setText(null)
    );
    return () => {
      live = false;
    };
  }, [id]);
  const trees = text ? treesIn(text) : [];
  return (
    <div class="drawpage">
      <button
        type="button"
        class="brand drawbrand"
        onClick={() => go({ view: "overview" })}
        aria-label="treefy, overview"
      >
        <Logo class="brand-mark" />
        <span class="brand-word">treefy</span>
      </button>
      {text === undefined ? null : trees.length ? (
        trees.map((src, i) => <Drawn key={`${id}:${i}`} src={src} />)
      ) : (
        <textarea
          class="drawpaste"
          aria-label="A tree to draw"
          autoFocus
          placeholder={
            id
              ? "This tree is gone: treefy keeps one only while it runs. Paste a tree here to draw it."
              : "Paste a tree here to draw it."
          }
          onPaste={(e) => pasted(e as unknown as ClipboardEvent)}
        />
      )}
    </div>
  );
}

/** One tree, every node in full: a node's badge or dot folds it, a press highlights it; its legend's markers are its filters. */
function Drawn({ src }: { src: string }) {
  const m = useMemo(() => model(src), [src]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [sel, setSel] = useState<string>();
  const [marker, setMarker] = useState<string>();
  const title = titleOf(src);
  const { legend, shown } = filtered(m, marker);
  // A marker picked keeps its lines and the lines above them, which it opens; picked again, or All, the whole tree
  const pick = (mk?: string) => {
    const next = mk === marker ? undefined : mk;
    setMarker(next);
    const up = next ? filtered(m, next).shown! : new Set<string>();
    setClosed((c) => new Set([...c].filter((id) => !up.has(id))));
  };
  return (
    <section class="treecard drawcard" aria-label={title ?? "A tree"}>
      {title && <h1 class="drawtitle">{title}</h1>}
      {legend.length > 0 && (
        <div class="drawfilters" role="group" aria-label="Filter by marker">
          <button
            type="button"
            class="drawchip"
            aria-pressed={!marker}
            onClick={() => pick()}
          >
            All
          </button>
          {legend.map(([mk, name]) => (
            <button
              type="button"
              key={mk}
              class="drawchip"
              aria-pressed={marker === mk}
              onClick={() => pick(mk)}
            >
              <Pill mark={mk} on={marker === mk} />
              {name.charAt(0).toUpperCase() + name.slice(1)}
            </button>
          ))}
        </div>
      )}
      <FlowTree
        tree={m.tree}
        full
        closed={closed}
        keep={shown && ((id) => shown.has(id))}
        sel={sel}
        decor={(id) => ({
          hidden: closed.has(id)
            ? m.order.filter((x) => x.startsWith(`${id}.`)).length
            : 0,
        })}
        onPress={(id) => setSel((s) => (s === id ? undefined : id))}
        onFold={(id) =>
          setClosed((c) => {
            const n = new Set(c);
            if (!n.delete(id)) {
              n.add(id);
            }
            return n;
          })
        }
      />
    </section>
  );
}

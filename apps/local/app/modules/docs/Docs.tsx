import { label, resolveLink, treeDoc } from "@treefy/core";
import type { Catalog } from "@treefy/core";
import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { Badge, Empty, Loading } from "../../shared/bits";
import { CodeHistory } from "../../shared/FileSide";
import { DetailsToggle, FlowTree } from "../../shared/FlowTree";
import { Book, Code, History, Link } from "../../shared/icons";
import { inField, stepTo, which } from "../../shared/keys";
import { render as md } from "../../shared/md";
import { reveal, still } from "../../shared/scroll";
import { useText } from "../../shared/text";
import { tip } from "../../shared/Tip";
import { links as linksOf, model, places } from "../../shared/tree";
import { ago, plural } from "../../shared/util";
import { go, name, project, src, writeNote } from "../../store";
import type { Commit } from "../../types";

/** A wikilink's doc as a path in the catalog. */
export const resolveDoc = (cat: Catalog, link: string) =>
  resolveLink(
    cat.flows.map((f) => f.path),
    link
  );

/** A tree doc read whole, in the docs atlas's side: its tree, sections, links in, code and history; read when it opens. */
export function DocPanel({
  path,
  node,
  onBack,
}: {
  path: string;
  node?: string;
  onBack: () => void;
}) {
  const cat = project.value!.catalog;
  const text = useText(path);
  const [log, setLog] = useState<Commit[]>([]);
  useEffect(() => {
    let live = true;
    src.value.log(name.value, path).then(
      (l) => live && setLog(l),
      () => live && setLog([])
    );
    return () => {
      live = false;
    };
  }, [path]);
  return (
    <div class="docpanel">
      <div class="dph">
        <button
          type="button"
          class="btn small ghost"
          onClick={onBack}
          {...tip("Back to every doc", "out")}
        >
          ← All docs
        </button>
      </div>
      {text === null ? (
        <Loading text="Reading the doc…" />
      ) : (
        <Doc
          key={path}
          path={path}
          text={text}
          cat={cat}
          log={log}
          node={node}
        />
      )}
    </div>
  );
}

function Doc({
  path,
  text,
  cat,
  log,
  node,
}: {
  path: string;
  text: string | undefined;
  cat: Catalog;
  log: Commit[];
  node?: string;
}) {
  const p = project.value!;
  const doc = useMemo(() => (text ? treeDoc(text) : undefined), [text]);
  const flow = cat.flows.find((f) => f.path === path);
  const m = useMemo(() => model(doc?.tree ?? flow?.tree ?? ""), [doc, flow]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [hot, setHot] = useState<string | undefined>(node);
  const article = useRef<HTMLDivElement>(null);
  const ids = useMemo(() => {
    const byLabel = new Map<string, string>();
    for (const id of m.order) {
      const l = label(m.byId.get(id)!);
      if (l && !byLabel.has(l)) {
        byLabel.set(l, id);
      }
    }
    return byLabel;
  }, [m]);
  const sections = doc?.sections ?? [];
  const secOf = new Map(
    sections.flatMap((s) =>
      s.heading && ids.has(s.heading) ? [[ids.get(s.heading)!, s] as const] : []
    )
  );
  const crumbs = useMemo(() => {
    const parent = new Map<string, { doc: string; node: string }>();
    // From the tree shown first, then each repo's own root
    const seen = new Set(
      [cat.root, ...(cat.roots ?? [])].filter((r): r is string => !!r)
    );
    const queue = [...seen];
    while (queue.length) {
      const at = queue.shift()!;
      for (const a of cat.flows.find((f) => f.path === at)?.attach ?? []) {
        if (!seen.has(a.doc)) {
          seen.add(a.doc);
          parent.set(a.doc, { doc: at, node: a.node });
          queue.push(a.doc);
        }
      }
    }
    const out: { doc: string; title: string }[] = [];
    for (let at: string | undefined = path; at; at = parent.get(at)?.doc) {
      out.unshift({
        doc: at,
        title: cat.flows.find((f) => f.path === at)?.title ?? at,
      });
    }
    return out;
  }, [cat, path]);
  const backlinks = useMemo(() => {
    const out: { doc: string; title: string; how: "attaches" | "links" }[] = [];
    const docs = cat.flows.map((f) => f.path);
    for (const f of cat.flows) {
      if (f.path === path) {
        continue;
      }
      if (f.attach.some((a) => a.doc === path)) {
        out.push({ doc: f.path, title: f.title, how: "attaches" });
      } else if (
        [...model(f.tree).byId.values()].some((n) =>
          linksOf(n).some((l) => resolveLink(docs, l.doc) === path)
        )
      ) {
        out.push({ doc: f.path, title: f.title, how: "links" });
      }
    }
    return out;
  }, [cat, path]);
  const code = useMemo(() => {
    const seen = new Map<
      string,
      { path: string; symbol?: string; line?: number }
    >();
    for (const n of m.byId.values()) {
      for (const pl of places(n)) {
        seen.set(`${pl.path}#${pl.symbol ?? pl.line ?? ""}`, pl);
      }
    }
    return [...seen.values()];
  }, [m]);
  // The symbols and lines the node in view names: their commits are its history in the code
  const named = useMemo(() => {
    const n = hot === undefined ? undefined : m.byId.get(hot);
    const seen = new Map(
      (n ? places(n) : []).flatMap((pl) =>
        pl.symbol || pl.line
          ? [
              [
                `${pl.path}#${pl.symbol ?? pl.line}`,
                {
                  path: pl.path,
                  ...(pl.symbol
                    ? { symbol: pl.symbol }
                    : { lines: [pl.line!, pl.line!] as [number, number] }),
                },
              ] as const,
            ]
          : []
      )
    );
    return [...seen.values()];
  }, [hot, m]);
  // A node asked for within the doc open is picked too, as on opening it
  useEffect(() => {
    if (!node) {
      return;
    }
    setHot(node);
    requestAnimationFrame(() =>
      article.current
        ?.querySelector(`[data-sec="${CSS.escape(node)}"]`)
        ?.scrollIntoView({
          block: "start",
          behavior: still() ? "auto" : "smooth",
        })
    );
  }, [node]);
  // W and S walk its tree's nodes, each lit: its section brought to the top, else its line to the middle (the tree scrolls sideways,
  // so its own pane isn't the one to measure against)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down"]);
      if (!k || inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const to =
        m.order[
          stepTo(m.order.length, m.order.indexOf(hot!), k === "down") ?? -1
        ];
      if (to) {
        e.preventDefault();
        setHot(to);
        const sec = article.current?.querySelector(
          `[data-sec="${CSS.escape(to)}"]`
        );
        if (sec) {
          reveal(sec, true);
        } else {
          article.current
            ?.querySelector(`[data-node="${CSS.escape(to)}"]`)
            ?.scrollIntoView({ block: "center" });
        }
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  const onProse = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const wiki = t.closest<HTMLElement>("[data-doc]");
    if (wiki) {
      const to = resolveDoc(cat, wiki.dataset.doc!);
      if (to) {
        go({ view: "docs", doc: to });
      }
      return;
    }
    const ref = t.closest<HTMLElement>("[data-path]");
    if (ref) {
      go({
        view: "files",
        file: ref.dataset.path!,
        line: ref.dataset.line ? Number(ref.dataset.line) : undefined,
        symbol: ref.dataset.symbol,
      });
    }
  };
  if (!doc && !flow) {
    return (
      <Empty icon={<Book />} title="Not a tree doc">
        {path} has no tree after its title.
      </Empty>
    );
  }
  const intro = sections.find((s) => s.heading === "");
  const loose = sections.filter((s) => s.heading && !ids.has(s.heading));
  const showNode = (id: string) => {
    setHot(id);
    article.current
      ?.querySelector(`[data-sec="${CSS.escape(id)}"]`)
      ?.scrollIntoView({
        block: "start",
        behavior: still() ? "auto" : "smooth",
      });
  };
  const latest = log[0];
  return (
    <>
      <div class="scroll" style={{ minHeight: 0 }}>
        <div
          class="article"
          ref={article}
          onClick={onProse as unknown as (e: Event) => void}
        >
          <div class="crumbs">
            {crumbs.map((c, i) => (
              <Fragment key={c.doc}>
                {i > 0 && <span>›</span>}
                <button
                  type="button"
                  onClick={() => go({ view: "docs", doc: c.doc })}
                  style={
                    i === crumbs.length - 1 ? { color: "var(--fg)" } : undefined
                  }
                >
                  {c.title}
                </button>
              </Fragment>
            ))}
          </div>
          <h1>{doc?.title ?? flow?.title ?? path}</h1>
          <div class="meta">
            <span class="mono" style={{ fontSize: "var(--text-md)" }}>
              {path}
            </span>
            <Badge>{plural(m.order.length, "node")}</Badge>
            {code.length > 0 && (
              <Badge tone="blue">{plural(code.length, "code reference")}</Badge>
            )}
            {path === cat.root && <Badge tone="purple">root tree</Badge>}
            {latest && (
              <span class="faint">
                changed {ago(latest.date)} by {latest.author}
              </span>
            )}
          </div>
          <div class="treecard">
            <div class="tch">
              <span>Tree</span>
              <span class="spacer" />
              <DetailsToggle />
              <button
                type="button"
                class="btn small ghost"
                onClick={() =>
                  setClosed(
                    new Set(
                      m.order.filter(
                        (id) =>
                          id.includes(".") && m.byId.get(id)!.children.length
                      )
                    )
                  )
                }
              >
                Fold
              </button>
              <button
                type="button"
                class="btn small ghost"
                onClick={() => setClosed(new Set())}
              >
                Unfold
              </button>
            </div>
            <FlowTree
              tree={m.tree}
              doc={path}
              closed={closed}
              sel={hot}
              decor={(id) => ({
                section: secOf.has(id) ? { changed: false } : undefined,
                hidden: closed.has(id)
                  ? m.order.filter((x) => x.startsWith(`${id}.`)).length
                  : 0,
              })}
              onPress={showNode}
              onOpen={showNode}
              onFold={(id) => setClosed((c) => toggle(c, id))}
              onComment={(id) =>
                writeNote({ doc: path, node: m.names.get(id) ?? id })
              }
              onRef={(pl) =>
                go({
                  view: "files",
                  file: pl.path,
                  line: pl.line,
                  symbol: pl.symbol,
                })
              }
              onWiki={(l) => {
                const to = resolveDoc(cat, l.doc);
                if (to) {
                  go({ view: "docs", doc: to });
                }
              }}
            />
          </div>
          <div class="prose">
            {intro?.body.trim() && (
              <div
                class="psec"
                dangerouslySetInnerHTML={{ __html: md(intro.body) }}
              />
            )}
            {m.order
              .filter((id) => secOf.has(id))
              .map((id) => {
                const s = secOf.get(id)!;
                return (
                  <div
                    key={id}
                    data-sec={id}
                    data-at={JSON.stringify({
                      doc: path,
                      node: m.names.get(id) ?? id,
                    })}
                    class={`psec ${hot === id ? "hot" : ""}`}
                    onMouseEnter={() => setHot(id)}
                  >
                    <h2>
                      {s.heading}
                      <span class="chip">
                        {id.split(".").length > 1
                          ? `node ${id
                              .split(".")
                              .slice(1)
                              .map((n) => Number(n) + 1)
                              .join(".")}`
                          : "root"}
                      </span>
                    </h2>
                    <div dangerouslySetInnerHTML={{ __html: md(s.body) }} />
                  </div>
                );
              })}
            {loose.map((s) => (
              <div
                key={s.heading}
                class="psec"
                data-at={JSON.stringify({ doc: path })}
              >
                <h2>
                  {s.heading} <Badge tone="purple">no node</Badge>
                </h2>
                <div dangerouslySetInnerHTML={{ __html: md(s.body) }} />
              </div>
            ))}
            {!sections.some((s) => s.heading) && !intro?.body.trim() && (
              <p class="faint">
                This doc has no sections: its tree says it all.
              </p>
            )}
          </div>
        </div>
      </div>
      <aside class="side right scroll">
        <div class="rail">
          {secOf.size > 0 && (
            <div>
              <h4>On this page</h4>
              {m.order
                .filter((id) => secOf.has(id))
                .map((id) => (
                  <button
                    type="button"
                    key={id}
                    class="li"
                    onClick={() => showNode(id)}
                    style={hot === id ? { color: "var(--fg)" } : undefined}
                  >
                    {secOf.get(id)!.heading}
                  </button>
                ))}
            </div>
          )}
          <div>
            <h4>
              <Link size={12} /> Linked from
            </h4>
            {backlinks.length ? (
              backlinks.map((b) => (
                <button
                  type="button"
                  key={b.doc}
                  class="li"
                  onClick={() => go({ view: "docs", doc: b.doc })}
                >
                  <span style={{ minWidth: 0 }}>
                    {b.title} <span class="faint">· {b.how}</span>
                    <span class="m" style={{ display: "block" }}>
                      {b.doc}
                    </span>
                  </span>
                </button>
              ))
            ) : (
              <p class="faint" style={{ fontSize: "var(--text-md)" }}>
                {path === cat.root
                  ? "This is the root: the top of every flow."
                  : "No other doc links here."}
              </p>
            )}
          </div>
          {code.length > 0 && (
            <div>
              <h4>
                <Code size={12} /> Code it names
              </h4>
              {code.map((c) => (
                <button
                  type="button"
                  key={`${c.path}#${c.symbol ?? c.line ?? ""}`}
                  class="li"
                  onClick={() =>
                    go({
                      view: "files",
                      file: c.path,
                      line: c.line,
                      symbol: c.symbol,
                    })
                  }
                >
                  <span class="m">
                    {c.path}
                    {c.symbol ? `#${c.symbol}` : c.line ? `:${c.line}` : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
          {named.length > 0 && (
            <div>
              <h4>
                <History size={12} /> {m.names.get(hot!) ?? "This node"}, in the
                code
              </h4>
              <CodeHistory asks={named} />
            </div>
          )}
          <div>
            <h4>
              <History size={12} /> History
            </h4>
            {log.length ? (
              log.slice(0, 12).map((c) => {
                const e = p.entries.find(
                  (x) => x.target.kind === "commit" && x.target.rev === c.rev
                );
                return (
                  <button
                    type="button"
                    key={c.rev}
                    class="li"
                    onClick={() =>
                      e && go({ view: "review", entry: e.id, doc: path })
                    }
                    style={e ? undefined : { cursor: "default" }}
                    title={e ? "Review this commit" : c.subject}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span
                        style={{
                          display: "block",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {c.subject}
                      </span>
                      <span class="m">
                        {c.short} · {ago(c.date)}
                      </span>
                    </span>
                  </button>
                );
              })
            ) : (
              <p class="faint" style={{ fontSize: "var(--text-md)" }}>
                No commits yet.
              </p>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

const toggle = (set: ReadonlySet<string>, id: string) => {
  const s = new Set(set);
  if (s.has(id)) {
    s.delete(id);
  } else {
    s.add(id);
  }
  return s;
};

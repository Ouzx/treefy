import {
  changed,
  count,
  hits as spots,
  lines,
  markers,
  matches,
  parse,
  textOf,
} from "@treefy/core";
import type { Diff, Node, Span } from "@treefy/core";

/** Marker badges take the editor theme's chart colors, in turn. */
const COLORS = ["blue", "purple", "green", "orange", "red", "yellow"];

/** A node of the tree as the view walks it. */
type Item = {
  node: Node;
  id: number;
  depth: number;
  parent?: Item;
  kids: Item[];
};

/** An element with its class and, when given, its text: tree text only ever lands in textContent. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  text?: string
) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

/** Where a code reference opens: the workspace root unless written relative, at its line. */
const href = (s: { path: string; line?: number }) =>
  (/^[./]/.test(s.path) ? "" : "/") + s.path + (s.line ? `#L${s.line}` : "");

/** How wide a node's leader label is, so siblings' dots line up. */
const wide = (n: Node) => {
  const label = n.spans.find((s) => s.kind === "label");
  return label ? [...textOf([label])].length : 0;
};

/** Every line has a row but a bare root, the one over branches written with no root line. */
const hasRow = (it: Item) => it.depth > 0 || it.node.spans.length > 0;

/** The class of a line added or removed in a diff tree. */
const change = (diff?: Diff) =>
  diff ? (diff === "+" ? " tf-add" : " tf-del") : "";

/** Draws a tree block in place of its code block, from the source the markdown-it plugin left on it. */
export function mount(block: HTMLElement) {
  const src = block.dataset.treefy!;
  block.removeAttribute("data-treefy");
  const { legend, roots } = parse(src);
  const items: Item[] = [];
  const add = (node: Node, depth: number, parent?: Item): Item => {
    const it: Item = { node, id: items.length, depth, parent, kids: [] };
    items.push(it);
    it.kids = node.children.map((c) => add(c, depth + 1, it));
    return it;
  };
  const tops = roots.map((r) => add(r, 0));

  const closed = new Set<Item>();
  let selected: Item | undefined;
  const openTo = (level: number) => {
    closed.clear();
    for (const it of items) {
      if (it.kids.length && it.depth >= level) {
        closed.add(it);
      }
    }
  };
  // search and marker filter: the query and markers kept, the lines they find,
  // the lines lit (those and their parents), and the parents they open
  let query = "";
  const only = new Set<string>();
  let hits: Item[] = [];
  let hit = -1;
  const lit = new Set<Item>();
  const opened = new Set<Item>();
  const isOpen = (it: Item) => !closed.has(it) || opened.has(it);

  /** Appends text, each match of the query in a mark. */
  const put = (parent: Element, text: string, q: string) => {
    let at = 0;
    for (const [i, end] of spots(text, q)) {
      parent.append(text.slice(at, i), h("mark", "", text.slice(i, end)));
      at = end;
    }
    parent.append(text.slice(at));
  };

  /** Draws spans with their marks; raw keeps every character as written, for the text view. */
  const marks = (parent: Element, list: Span[], q: string, raw = false) => {
    for (const s of list) {
      if ("spans" in s) {
        marks(parent.appendChild(h("span", `tf-${s.kind}`)), s.spans, q, raw);
      } else if (s.kind === "text") {
        put(parent, s.text, q);
      } else if (s.kind === "marker") {
        const n = s.text.charCodeAt(0) - 0x24_5f;
        const badge = parent.appendChild(
          h("span", "tf-marker", raw ? s.text : String(n))
        );
        badge.title = legend[s.text] ?? "";
        badge.style.setProperty(
          "--tf-marker",
          `var(--vscode-charts-${COLORS[(n - 1) % COLORS.length]})`
        );
      } else {
        const el = h(s.kind === "code" ? "code" : "span", `tf-${s.kind}`);
        put(el, raw ? textOf([s]) : s.text, q);
        if ("path" in s && s.path) {
          const link = parent.appendChild(h("a", "tf-link"));
          link.setAttribute("href", href(s as { path: string; line?: number }));
          link.append(el);
        } else {
          parent.append(el);
        }
      }
    }
  };

  const build = (it: Item, width = 0): HTMLElement => {
    const { node, depth } = it;
    const open = isOpen(it);
    const q = hits.includes(it) ? query : "";
    const dim = (query || only.size) && !lit.has(it) ? " tf-dim" : "";
    const el = h(
      "div",
      `tf-node tf-d${Math.min(depth, 3)}${node.gap ? " tf-gap" : ""}`
    );
    if (hasRow(it)) {
      const row = el.appendChild(h("div", `tf-row${dim}${change(node.diff)}`));
      row.dataset.id = String(it.id);
      row.setAttribute("role", "treeitem");
      row.setAttribute("aria-level", String(depth + 1));
      if (it.kids.length) {
        row.setAttribute("aria-expanded", String(open));
      }
      if (it === selected) {
        row.classList.add("tf-sel");
      }
      row.append(h("span", it.kids.length ? "tf-caret tf-fold" : "tf-caret"));
      const [first, ...rest] = node.spans;
      if (first?.kind === "step") {
        row.append(h("span", "tf-step", first.text.slice(0, -1)));
      }
      marks(
        row.appendChild(h("span", "tf-txt")),
        first?.kind === "step" ? rest : node.spans,
        q
      );
      row
        .querySelector<HTMLElement>(".tf-label")
        ?.style.setProperty("min-width", `${width}ch`);
      if (!open) {
        row.append(
          h(
            "span",
            `tf-count${changed(node) ? " tf-changed" : ""}`,
            String(count(node))
          )
        );
      }
    } else {
      el.classList.add("tf-bare");
    }
    if (node.notes.length) {
      const notes = el.appendChild(h("div", `tf-notes${dim}`));
      for (const note of node.notes) {
        marks(
          notes.appendChild(h("div", `tf-note${change(note.diff)}`)),
          note.spans,
          q
        );
      }
    }
    if (it.kids.length && open) {
      const kids = el.appendChild(h("div", "tf-kids"));
      kids.setAttribute("role", "group");
      const w = Math.max(...node.children.map(wide));
      for (const c of it.kids) {
        kids.append(build(c, w));
      }
    }
    return el;
  };

  const view = h("div", "tf");
  const bar = view.appendChild(h("div", "tf-bar"));
  const find = bar.appendChild(h("input", "tf-find"));
  find.type = "search";
  find.placeholder = "Search  /";
  find.setAttribute("aria-label", "Search the tree");
  const levels = bar.appendChild(h("span", "tf-levels", "Open to"));
  for (const [label, level] of [
    ["1", 1],
    ["2", 2],
    ["3", 3],
    ["All", Infinity],
  ] as const) {
    levels.appendChild(h("button", "", label)).onclick = () => {
      openTo(level);
      draw();
    };
  }
  const tally = new Map<string, number>();
  for (const it of items) {
    for (const m of markers(it.node)) {
      tally.set(m, (tally.get(m) ?? 0) + 1);
    }
  }
  const chips = [...new Set([...Object.keys(legend), ...tally.keys()])]
    .sort()
    .map((m) => {
      const chip = h("button", "tf-chip");
      marks(chip, [{ kind: "marker", text: m }], "");
      chip.append(
        h("span", "tf-name", legend[m] ?? ""),
        h("span", "tf-n", String(tally.get(m) ?? 0))
      );
      chip.onclick = () => {
        if (only.has(m)) {
          only.delete(m);
        } else {
          only.add(m);
        }
        filter();
      };
      return [m, chip] as const;
    });
  if (chips.length) {
    bar
      .appendChild(h("span", "tf-chips"))
      .append(...chips.map(([, chip]) => chip));
  }
  const mode = bar.appendChild(h("button", "tf-mode", "Text"));
  mode.setAttribute("aria-pressed", "false");
  mode.onclick = () =>
    mode.setAttribute("aria-pressed", String(view.classList.toggle("tf-raw")));
  const copy = bar.appendChild(h("button", "tf-copy", "Copy"));
  copy.onclick = async () => {
    await navigator.clipboard.writeText(src.slice(src.indexOf("\n") + 1));
    copy.textContent = "Copied";
  };
  copy.onblur = () => {
    copy.textContent = "Copy";
  };
  const path = view.appendChild(h("nav", "tf-path"));
  path.setAttribute("aria-label", "Path");
  const tree = view.appendChild(h("div", "tf-tree"));
  tree.setAttribute("role", "tree");
  tree.tabIndex = 0;
  // the text view: every source line but the fence, with the same marks, and no folding
  const text = view.appendChild(h("pre", "tf-text"));
  const source = lines(src).filter((l) => l.kind !== "fence");
  const diffed = source.some((l) => l.diff);
  source.forEach((l, i) => {
    const line = text.appendChild(
      h("span", `tf-${l.kind}-line${change(l.diff)}`)
    );
    line.append(
      h("span", "tf-rails", (diffed ? (l.diff ?? " ") : "") + l.rails)
    );
    marks(line, l.spans, "", true);
    if (i < source.length - 1) {
      text.append("\n");
    }
  });
  const draw = () => {
    tree.replaceChildren(...tops.map((it) => build(it)));
    for (const [m, chip] of chips) {
      chip.setAttribute("aria-pressed", String(only.has(m)));
    }
    const parts: Item[] = [];
    for (let p = selected; p; p = p.parent) {
      if (hasRow(p)) {
        parts.unshift(p);
      }
    }
    path.replaceChildren(
      ...parts.map((p) => {
        const part = h("button", "", textOf(p.node.spans));
        part.dataset.id = String(p.id);
        part.title = part.textContent!;
        return part;
      })
    );
  };
  const toggle = (it: Item) => {
    if (!it.kids.length) {
      return;
    }
    if (isOpen(it)) {
      closed.add(it);
      opened.delete(it);
    } else {
      closed.delete(it);
    }
  };
  /** The lines on screen, top to bottom. */
  const visible = () => {
    const out: Item[] = [];
    const walk = (it: Item) => {
      if (hasRow(it)) {
        out.push(it);
      }
      if (isOpen(it)) {
        it.kids.forEach(walk);
      }
    };
    tops.forEach(walk);
    return out;
  };
  /** Selects a line, opening its parents for good. */
  const select = (it: Item) => {
    selected = it;
    for (let p = it.parent; p; p = p.parent) {
      closed.delete(p);
    }
    draw();
    tree.querySelector(".tf-sel")?.scrollIntoView({ block: "nearest" });
  };
  const filter = () => {
    const keep = (n: Node) =>
      (!query || matches(n, query)) &&
      (!only.size || markers(n).some((m) => only.has(m)));
    hits =
      query || only.size
        ? items.filter((it) => hasRow(it) && keep(it.node))
        : [];
    hit = -1;
    lit.clear();
    opened.clear();
    for (const it of hits) {
      lit.add(it);
      for (let p = it.parent; p; p = p.parent) {
        lit.add(p);
        opened.add(p);
      }
    }
    draw();
  };

  tree.onclick = (e) => {
    const row = (e.target as Element).closest<HTMLElement>(".tf-row");
    if (!row || (e.target as Element).closest("a") || String(getSelection())) {
      return;
    }
    const it = items[+row.dataset.id!]!;
    toggle(it);
    select(it);
    tree.focus();
  };
  path.onclick = (e) => {
    const part = (e.target as Element).closest<HTMLElement>("button");
    if (!part) {
      return;
    }
    select(items[+part.dataset.id!]!);
    tree.focus();
  };
  find.oninput = () => {
    query = find.value.trim();
    filter();
  };
  tree.onkeydown = (e) => {
    const it = selected;
    const lines = visible();
    const at = it ? lines.indexOf(it) : -1;
    const go = (i: number) => lines[Math.max(0, Math.min(lines.length - 1, i))];
    let next = it;
    if (e.key === "ArrowDown") {
      next = go(at + 1);
    } else if (e.key === "ArrowUp") {
      next = go(at - 1);
    } else if (e.key === "Home") {
      next = go(0);
    } else if (e.key === "End") {
      next = go(lines.length - 1);
    } else if (!it || !["ArrowRight", "ArrowLeft"].includes(e.key)) {
      return;
    } else if (e.key === "ArrowRight" && it.kids.length && isOpen(it)) {
      next = it.kids[0];
    } else if (e.key === "ArrowLeft" && !(it.kids.length && isOpen(it))) {
      next = it.parent && hasRow(it.parent) ? it.parent : it;
    } else {
      toggle(it);
    }
    e.preventDefault();
    if (next) {
      select(next);
    }
  };
  view.onkeydown = (e) => {
    if (e.key === "Enter" && e.target === find && hits.length) {
      hit = (hit + 1) % hits.length;
      select(hits[hit]!);
    } else if (e.key === "Escape") {
      find.value = query = "";
      only.clear();
      filter();
      tree.focus();
    } else if (e.key === "/" && e.target !== find) {
      find.focus();
    } else {
      return;
    }
    e.preventDefault();
  };
  // a double click toggles twice: keep it from also sending VS Code to the editor
  view.ondblclick = (e) => e.stopPropagation();

  openTo(2);
  draw();
  block.replaceChildren(view);
  return view;
}

/** Each drawn view by its source: a preview update redraws every block, and a tree that didn't change gets its view back. */
const views = new Map<string, HTMLElement>();

/** VS Code's preview adds its content after load, then morphs it on each edit and says so. */
const all = () => {
  for (const block of document.querySelectorAll<HTMLElement>("[data-treefy]")) {
    const src = block.dataset.treefy!;
    const kept = views.get(src);
    if (!kept || kept.isConnected) {
      views.set(src, mount(block));
    } else {
      block.removeAttribute("data-treefy");
      block.replaceChildren(kept);
    }
  }
  for (const [src, view] of views) {
    if (!view.isConnected) {
      views.delete(src);
    }
  }
};
window.addEventListener("load", all);
window.addEventListener("vscode.markdown.updateContent", all);
all();

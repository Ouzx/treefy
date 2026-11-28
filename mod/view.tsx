import type {
  ClientElements,
  ClientKeyEvent,
  RenderElement,
  TextProps,
} from "claude-code";

import {
  changed,
  count,
  hits as spots,
  lines,
  markers,
  matches,
  parse,
  tidy,
} from "../packages/core/src";
import type { Diff, Node, Span } from "../packages/core/src";
import type { View } from "./state";

export const START: View = { depth: 2, flip: [], q: "", hit: -1, shut: [] };

/** One tree block: its fence as written, the key its elements carry, and where code references resolve (terminal only). */
export type Block = { src: string; k: string; cwd?: string };
/** The elements a view draws with: a Client's own, or the hook's table on surfaces without one. */
type Els = Pick<ClientElements, "Box" | "Text" | "Button" | "Link" | "Input">;
/** Changes the view's state: applied to the latest state, wherever it is kept. */
export type Act = (fn: (s: View) => View) => void;

/** A node with its id (its path of child indexes) and depth. */
export type Item = { id: string; node: Node; depth: number; kids: Item[] };
/** One drawn line: a node (its leader padded to `pad`), a note of it, or a gap before it, after its rails; `diff` if added or removed. */
type Line = {
  rails: string;
  it: Item;
  pad: number;
  note?: Span[];
  gap?: true;
  diff?: Diff;
};

export type Look = Pick<
  TextProps,
  | "color"
  | "backgroundColor"
  | "dimColor"
  | "italic"
  | "weight"
  | "mono"
  | "underline"
  | "strikethrough"
>;
/** A stretch of a line in one look; a code reference carries where it opens. */
export type Run = { text: string; look: Look; href?: string };

/** How each mark looks, in theme keys so it follows the host's theme. */
const LOOK: Partial<Record<Span["kind"], Look>> = {
  step: { weight: "bold", mono: true },
  label: { mono: true },
  leader: { dimColor: true, mono: true },
  arrow: { dimColor: true },
  outcome: { color: "claude" },
  xref: { italic: true },
  aside: { dimColor: true },
  code: { color: "permission", mono: true },
  coderef: { color: "ide", underline: true },
  quote: { color: "planMode" },
  alt: { color: "claude", weight: "bold" },
  ref: { mono: true },
};
/** Marker badges ① to ⑳, colored in turn. */
const BADGES = ["ide", "merged", "planMode", "warning", "claude", "permission"];
/** A search match. */
const FOUND: Look = { backgroundColor: "warning", color: "inverseText" };
/** In a diff tree, an added line and a removed one. */
export const CHANGE: Record<Diff, Look> = {
  "+": { color: "success" },
  "-": { color: "error", strikethrough: true },
};

const DEPTHS = [
  ["1", 1],
  ["2", 2],
  ["3", 3],
  ["All", 99],
] as const;

export const item = (node: Node, id: string, depth: number): Item => ({
  id,
  node,
  depth,
  kids: node.children.map((c, i) => item(c, `${id}.${i}`, depth + 1)),
});
const flat = (it: Item): Item[] => [it, ...it.kids.flatMap(flat)];

/** The ids of the lines above one, root first. */
const above = (id: string) => {
  const parts = id.split(".");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("."));
};
const without = (list: string[], id: string) => list.filter((x) => x !== id);
const toggled = (list: string[], id: string) =>
  list.includes(id) ? without(list, id) : [...list, id];

const isOpen = (s: View, id: string) =>
  id.split(".").length - 1 < s.depth !== s.flip.includes(id);
const flip = (s: View, id: string): View => ({
  ...s,
  flip: toggled(s.flip, id),
});
/** Selects a line and opens every line above it. */
const jump = (s: View, id: string) =>
  above(id).reduce<View>((v, a) => (isOpen(v, a) ? v : flip(v, a)), {
    ...s,
    sel: id,
    shut: s.shut.filter((x) => !above(id).includes(x)),
  });
const search = (s: View, q: string): View => ({ ...s, q, hit: -1, shut: [] });
const clear = (s: View): View => ({
  ...search(s, ""),
  typing: false,
  marker: undefined,
});

/** A tree block's lines as the view shows them now: folded, opened where a search or marker found something, filtered. */
function model(src: string, s: View) {
  const tree = parse(src);
  const roots = tree.roots.map((r, i) => item(r, `${i}`, 0));
  const all = roots.flatMap(flat);
  const filtered = s.q !== "" || s.marker !== undefined;
  const hits = all.filter(
    (it) =>
      filtered &&
      (it.node.spans.length || it.node.notes.length) &&
      matches(it.node, s.q) &&
      (!s.marker || markers(it.node).includes(s.marker))
  );
  const found = new Set(hits.flatMap((it) => above(it.id)));
  const ids = new Set(hits.map((it) => it.id));
  /** A marker keeps only its lines and the lines above them. */
  const shown = (it: Item) => !s.marker || ids.has(it.id) || found.has(it.id);
  const open = (id: string) =>
    found.has(id) ? !s.shut.includes(id) : isOpen(s, id);
  /** Opens or closes a line: one the search opened stays its own business. */
  const fold = (v: View, id: string): View =>
    found.has(id) ? { ...v, shut: toggled(v.shut, id) } : flip(v, id);
  /** Selects the next match, as Enter does in the search; the search keeps the lines above it open. */
  const next = (v: View): View => {
    if (!hits.length) {
      return v;
    }
    const hit = (v.hit + 1) % hits.length;
    const id = hits[hit]!.id;
    return {
      ...v,
      hit,
      sel: id,
      shut: v.shut.filter((x) => !above(id).includes(x)),
    };
  };
  const legend = [
    ...new Set([
      ...Object.keys(tree.legend),
      ...all.flatMap((it) => markers(it.node)),
    ]),
  ].sort();
  return {
    tree,
    legend: legend.map((m) => [m, tree.legend[m] || "unnamed"] as const),
    all,
    hits,
    found,
    open,
    fold,
    next,
    lines: layout(roots, (it) => open(it.id), shown),
  };
}

/** Spans as written: code keeps its backticks. */
const written = (spans: Span[]): Span[] =>
  spans.map((s) =>
    "spans" in s
      ? { ...s, spans: written(s.spans) }
      : s.kind === "code"
        ? { kind: "code", text: `\`${s.text}\`` }
        : s
  );

/** A line's spans as runs of one look each; code references link to their file when `cwd` is known. */
export const runs = (spans: Span[], cwd?: string, look: Look = {}): Run[] =>
  spans.flatMap((s): Run[] => {
    const badge = s.kind === "marker" && {
      color: BADGES[(s.text.codePointAt(0)! - 0x24_60) % BADGES.length],
      weight: "bold" as const,
    };
    const l = { ...look, ...LOOK[s.kind], ...badge };
    if ("spans" in s) {
      return runs(s.spans, cwd, l);
    }
    const href =
      cwd && "path" in s && s.path
        ? `file://${s.path.startsWith("/") ? "" : `${cwd}/`}${s.path}`
        : undefined;
    return [{ text: s.text, look: l, ...(href && { href }) }];
  });
const width = (spans: Span[]) =>
  [
    ...runs(spans)
      .map((r) => r.text)
      .join(""),
  ].length;
/** How far a line's text runs before its leader dots. */
const reach = (spans: Span[]) => {
  const i = spans.findIndex((s) => s.kind === "leader");
  return i === -1 ? 0 : width(spans.slice(0, i));
};
/** A line's spans with its leader dots padded so its siblings' descriptions line up, as Tidy pads them. */
export const lead = (spans: Span[], pad: number) =>
  spans.map((s): Span =>
    s.kind === "leader"
      ? {
          kind: "leader",
          text: ` ${".".repeat(Math.max(3, pad - reach(spans) + 3))} `,
        }
      : s
  );

/** Runs with every stretch that matches the search, in any case, in the match's look; links stay whole. */
function mark(list: Run[], q: string): Run[] {
  const text = list.map((r) => r.text).join("");
  const hit = new Array<boolean>(text.length).fill(false);
  for (const [a, b] of spots(text, q)) {
    hit.fill(true, a, b);
  }
  const out: Run[] = [];
  let at = 0;
  for (const r of list) {
    if (r.href) {
      out.push(r);
    } else {
      // Cut the run wherever it goes in or out of a match.
      let from = 0;
      for (let j = 1; j <= r.text.length; j++) {
        if (j < r.text.length && hit[at + j] === hit[at + from]) {
          continue;
        }
        out.push({
          text: r.text.slice(from, j),
          look: hit[at + from] ? { ...r.look, ...FOUND } : r.look,
        });
        from = j;
      }
    }
    at += r.text.length;
  }
  return out;
}

/** A line's runs split at its code references: groups of text at even places, a link at each odd one. */
const split = (list: Run[]) => {
  const parts: Run[][] = [[]];
  for (const r of list) {
    if (r.href) {
      parts.push([r], []);
    } else {
      parts.at(-1)!.push(r);
    }
  }
  return parts;
};

/** A line's words for the path: code without backticks, leader dots as an ellipsis, cut at a word near 44 characters. */
const short = (spans: Span[]) => {
  const text = runs(
    spans.map((s) => (s.kind === "leader" ? { kind: "text", text: " … " } : s))
  )
    .map((r) => r.text)
    .join("");
  return text.length > 44
    ? `${text.slice(0, 44).replace(/\s+\S*$/, "")}…`
    : text;
};

/** The lines a tree shows, the shown ones with their closed lines folded, drawn as Tidy draws them. */
export function layout(
  roots: Item[],
  open: (it: Item) => boolean,
  shown: (it: Item) => boolean
): Line[] {
  const out: Line[] = [];
  const notes = (it: Item, rail: string) => {
    for (const n of it.node.notes) {
      out.push({
        rails: `${rail}     `,
        it,
        pad: 0,
        note: n.spans,
        diff: n.diff,
      });
    }
  };
  const walk = (kids: Item[], prefix: string) => {
    const pad = Math.max(0, ...kids.map((it) => reach(it.node.spans)));
    const its = kids.filter(shown);
    its.forEach((it, i) => {
      const last = i === its.length - 1;
      if (it.node.gap) {
        out.push({
          rails: `${prefix}│`,
          it,
          pad,
          gap: true,
          diff: it.node.gap.diff,
        });
      }
      out.push({
        rails: prefix + (last ? "└── " : "├── "),
        it,
        pad,
        diff: it.node.diff,
      });
      notes(it, prefix + (last ? " " : "│"));
      if (open(it)) {
        walk(it.kids, prefix + (last ? "    " : "│   "));
      }
    });
  };
  roots.filter(shown).forEach((root, i) => {
    if (i) {
      out.push({ rails: "", it: root, pad: 0, gap: true });
    }
    const bare = !root.node.spans.length;
    if (!bare) {
      out.push({ rails: "", it: root, pad: 0, diff: root.node.diff });
    }
    notes(root, root.kids.length && open(root) ? "│" : " ");
    if (bare || open(root)) {
      walk(root.kids, "");
    }
  });
  return out;
}

/** The keys a surface names; any other key is text, several characters at once when pasted or typed fast. */
const NAMED = new Set([
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "return",
  "tab",
  "backspace",
  "delete",
  "escape",
]);

/**
 * What a key does to the view, where a Client passes keys: ↑ ↓ Home End move, ← → fold, Enter opens or closes.
 * Text goes into the search as into a field with the cursor at its end (`/` only starts it); there Enter jumps
 * to the next match, Backspace deletes, and an arrow goes back to moving. Esc clears it.
 */
export function keys(src: string, s: View, key: ClientKeyEvent): View {
  const m = model(src, s);
  if (!NAMED.has(key.key) && !key.ctrl && !key.meta) {
    const text = s.typing ? key.key : key.key.replace(/^\//, "");
    return text
      ? search({ ...s, typing: true }, s.q + text)
      : { ...s, typing: true };
  }
  if (s.typing) {
    if (key.key === "return") {
      return m.next(s);
    }
    if (key.key === "backspace") {
      return s.q ? search(s, s.q.slice(0, -1)) : { ...s, typing: false };
    }
    s = { ...s, typing: false };
  }
  const list = m.lines.flatMap((l) => (l.note || l.gap ? [] : [l.it]));
  const cur = list.findIndex((it) => it.id === s.sel);
  const it = list[cur];
  const go = (i: number) => ({
    ...s,
    sel: list[Math.max(0, Math.min(list.length - 1, i))]?.id,
  });
  switch (key.key) {
    case "escape": {
      return clear(s);
    }
    case "down": {
      return go(cur + 1);
    }
    case "up": {
      return go(cur - 1);
    }
    case "home": {
      return go(0);
    }
    case "end": {
      return go(list.length - 1);
    }
    case "right": {
      return it
        ? it.kids.length
          ? m.open(it.id)
            ? go(cur + 1)
            : m.fold(s, it.id)
          : s
        : go(0);
    }
    case "left": {
      if (it?.kids.length && m.open(it.id)) {
        return m.fold(s, it.id);
      }
      const up = it && list.find((x) => x.id === above(it.id).at(-1));
      return up ? { ...s, sel: up.id } : s;
    }
    case "return": {
      return it?.kids.length ? m.fold(s, it.id) : s;
    }
  }
  return s;
}

const isDiff = (src: string) => /^\s*```\s*diff(?!\S)/.test(src);

/**
 * A block's source line by line, diff marks and all, in the tree's colors and unfolded:
 * the text view, and the whole view where nothing can be clicked.
 */
export function source(
  { Box, Text }: Pick<Els, "Box" | "Text">,
  src: string
): RenderElement {
  return (
    <Box flexDirection="column">
      {lines(src).flatMap((l) =>
        l.kind === "fence"
          ? []
          : [
              <Text mono {...(l.diff && CHANGE[l.diff])}>
                {/* A blank line keeps its row. */}
                <Text dimColor>
                  {(l.diff ?? (isDiff(src) ? " " : "")) + l.rails ||
                    (l.spans.length ? "" : " ")}
                </Text>
                {runs(written(l.spans)).map((r) => (
                  <Text {...r.look} {...(l.diff && CHANGE[l.diff])}>
                    {r.text}
                  </Text>
                ))}
              </Text>,
            ]
      )}
    </Box>
  );
}

/** A tree block as an interactive view; `copy` puts text on the clipboard of the surface it draws on. */
export function view(
  els: Els,
  { src, k, cwd }: Block,
  s: View,
  act: Act,
  copy: (text: string) => unknown
): RenderElement {
  const { Box, Text, Button, Link, Input } = els;
  const m = model(src, s);
  const plain = s.tidy
    ? tidy(m.tree)
    : `${src.split("\n").slice(1, -1).join("\n")}\n`;
  const byId = new Map(m.all.map((it) => [it.id, it]));
  const hits = new Set(m.hits.map((it) => it.id));
  const sel = s.sel === undefined ? undefined : byId.get(s.sel);
  const path = sel
    ? [...above(sel.id), sel.id]
        .map((id) => byId.get(id)!)
        .filter((it) => it.node.spans.length)
    : [];
  const status = s.q
    ? m.hits.length
      ? `${s.hit < 0 ? `${m.hits.length} match${m.hits.length > 1 ? "es" : ""}` : `${s.hit + 1} of ${m.hits.length}`} · Enter: next`
      : "No matches"
    : "";
  /** Runs as Texts, an added or removed line's in its change's look; a search fades the lines it did not find and marks what it found. */
  const texts = (it: Item | undefined, list: Run[], diff?: Diff) => {
    const faded = it && s.q !== "" && !hits.has(it.id) && !m.found.has(it.id);
    return (it && s.q && hits.has(it.id) ? mark(list, s.q) : list).map((r) => (
      <Text
        {...r.look}
        {...(diff && CHANGE[diff])}
        {...(faded && { dimColor: true })}
      >
        {r.text}
      </Text>
    ));
  };
  const link = (r: Run) => <Link href={r.href!} label={r.text} />;

  const row = ({ rails, it, pad, note, gap, diff }: Line) => {
    if (gap) {
      return (
        <Text dimColor mono {...(diff && CHANGE[diff])}>
          {rails || " "}
        </Text>
      );
    }
    if (note) {
      return (
        <Box flexDirection="row">
          <Text dimColor mono>
            {rails}
          </Text>
          {split(runs(note, cwd)).map((part, i) =>
            i % 2
              ? link(part[0]!)
              : part.length > 0 && <Text>{texts(it, part, diff)}</Text>
          )}
        </Box>
      );
    }
    const kids = it.kids.length > 0;
    const closed = kids && !m.open(it.id);
    const press = () =>
      act((v) =>
        kids ? m.fold({ ...v, sel: it.id }, it.id) : { ...v, sel: it.id }
      );
    // A line's text between its code references is buttons that select and fold it; the references are links.
    const parts = split(runs(lead(it.node.spans, pad), cwd));
    return (
      <Box flexDirection="row">
        {/* The caret takes the rail's last two columns, so a line's text starts where its siblings' do. */}
        <Text dimColor mono>
          {kids && rails ? rails.slice(0, -2) : rails}
        </Text>
        {parts.map((part, i) => {
          const last = i === parts.length - 1;
          if (i % 2) {
            return link(part[0]!);
          }
          if (i > 0 && !part.length && !(last && closed)) {
            return null;
          }
          return (
            <Button
              key={i ? `${k}/n:${it.id}:${i}` : `${k}/n:${it.id}`}
              plain
              onPress={press}
            >
              <Text inverse={it === sel}>
                {i === 0 && kids && <Text mono>{closed ? "▸ " : "▾ "}</Text>}
                {texts(it, part, diff)}
                {last && closed && <Text dimColor> +{count(it.node)}</Text>}
                {last && closed && changed(it.node) && (
                  <Text color="warning"> ±</Text>
                )}
              </Text>
            </Button>
          );
        })}
      </Box>
    );
  };

  const tools = [
    <Button
      key={`${k}/text`}
      plain
      onPress={() => act((v) => ({ ...v, text: !v.text, tidy: false }))}
    >
      {s.text ? "Tree" : "Text"}
    </Button>,
    // Tidy takes plain trees: a diff fence's tree stays as written.
    !isDiff(src) && (
      <Button
        key={`${k}/tidy`}
        plain
        onPress={() => act((v) => ({ ...v, text: true, tidy: !v.tidy }))}
      >
        <Text weight={s.tidy ? "bold" : undefined}>Tidy</Text>
      </Button>
    ),
    <Button key={`${k}/copy`} plain onPress={() => copy(plain)}>
      Copy
    </Button>,
  ];

  if (s.text) {
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          {tools}
        </Box>
        {source(els, s.tidy ? plain : src)}
      </Box>
    );
  }

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Text dimColor>Open to</Text>
        {DEPTHS.map(([label, depth]) => (
          <Button
            key={`${k}/open:${label}`}
            plain
            onPress={() => act((v) => ({ ...v, depth, flip: [] }))}
          >
            <Text weight={s.depth === depth ? "bold" : undefined}>{label}</Text>
          </Button>
        ))}
        <Input
          key={`${k}/q`}
          placeholder="Search ( / )"
          value={s.q}
          onInput={(q) => act((v) => search(v, q))}
          onSubmit={(q) =>
            act((v) => {
              const w = v.q === q ? v : search(v, q);
              return model(src, w).next(w);
            })
          }
        />
        {status && <Text dimColor>{status}</Text>}
        {(s.q || s.marker) && (
          <Button key={`${k}/clear`} plain onPress={() => act(clear)}>
            ×
          </Button>
        )}
        {tools}
      </Box>
      {m.legend.length > 0 && (
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {m.legend.map(([marker, name]) => (
            <Button
              key={`${k}/m:${marker}`}
              plain
              onPress={() =>
                act((v) => ({
                  ...search(v, v.q),
                  marker: v.marker === marker ? undefined : marker,
                }))
              }
            >
              <Text inverse={s.marker === marker}>
                {texts(undefined, runs([{ kind: "marker", text: marker }]))}{" "}
                {name}
              </Text>
            </Button>
          ))}
        </Box>
      )}
      {path.length > 0 && (
        <Box flexDirection="row" flexWrap="wrap">
          {path.map((it, i) => [
            i > 0 && <Text dimColor> › </Text>,
            <Button
              key={`${k}/p:${it.id}`}
              plain
              onPress={() => act((v) => jump(v, it.id))}
            >
              <Text weight={it.id === s.sel ? "bold" : undefined}>
                {short(it.node.spans)}
              </Text>
            </Button>,
          ])}
        </Box>
      )}
      {m.lines.map(row)}
    </Box>
  );
}

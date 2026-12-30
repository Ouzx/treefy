import { chipOf, codeOf, hueOf } from "@treefy/core";
import type { Span } from "@treefy/core";
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import type { Entry } from "../types";
import { gitOf, classOf, isRoute, pieces, written } from "./chips";
import type { CodeRef } from "./chips";
import { Branch, Commit, Worktree } from "./icons";
import { PrMark } from "./PrMark";
import { prCalled } from "./prs";
import { projectColor } from "./repo-colors";
import { tip } from "./Tip";
import { hue } from "./util";

/** Draws a component again every so often, so a time it tells ("2 minutes ago") keeps up. */
export function useEvery(ms: number) {
  const [, again] = useState(0);
  useEffect(() => {
    const t = setInterval(() => again((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export const Badge = ({
  tone,
  children,
  title,
}: {
  tone?: string;
  children: ComponentChildren;
  title?: string;
}) => (
  <span class={`badge ${tone ?? ""}`} title={title}>
    {children}
  </span>
);

/** A person's initial on their name's color, or a project's (`repo`) on its repo's. */
export const Avatar = ({ name, repo }: { name: string; repo?: boolean }) => (
  <span
    class="avatar"
    style={{ background: repo ? projectColor(name) : hue(name) }}
    aria-hidden="true"
  >
    {name.slice(0, 1).toUpperCase()}
  </span>
);

export const EntryIcon = ({
  entry,
  size = 14,
}: {
  entry?: Entry;
  size?: number;
}) =>
  entry?.target.kind === "branch" ? (
    <Branch size={size} />
  ) : entry?.target.kind === "worktree" ? (
    <Worktree size={size} />
  ) : (
    <Commit size={size} />
  );

export function Empty({
  icon,
  title,
  children,
}: {
  icon: ComponentChildren;
  title: string;
  children?: ComponentChildren;
}) {
  return (
    <div class="empty-state">
      <div class="ei">{icon}</div>
      <h3>{title}</h3>
      {children && (
        <div class="muted" style={{ maxWidth: "46ch" }}>
          {children}
        </div>
      )}
    </div>
  );
}

export const Loading = ({ text }: { text: string }) => (
  <div class="loading">
    <div class="spinner" />
    <div>{text}</div>
  </div>
);

/**
 * A pill that slides to the picked one of a row's or a list's items, as segmented controls, the tabs and the Wizard's steps draw it:
 * the place and size of the item `selector` finds, set on the box as --x, --y, --w and --h, again as the items resize.
 * The box eases them from the frame after its first place on (data-slid), so a page never opens with a slide.
 */
export function useSlide<T extends HTMLElement>(
  picked: unknown,
  selector: string
) {
  const box = useRef<T>(null);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) {
      return;
    }
    const place = () => {
      const on = b.querySelector<HTMLElement>(selector);
      b.style.setProperty("--x", `${on?.offsetLeft ?? 0}px`);
      b.style.setProperty("--y", `${on?.offsetTop ?? 0}px`);
      b.style.setProperty("--w", `${on?.offsetWidth ?? 0}px`);
      b.style.setProperty("--h", `${on?.offsetHeight ?? 0}px`);
    };
    place();
    const seen = new ResizeObserver(place);
    // Itself too: its items go on another row, none of them another size, as it gets narrower
    for (const item of [b, ...b.children]) {
      seen.observe(item);
    }
    const f = requestAnimationFrame(() => b.setAttribute("data-slid", ""));
    return () => (seen.disconnect(), cancelAnimationFrame(f));
  }, [picked]);
  return box;
}

/**
 * A fold's body, eased shut and open: drawn while `open`, and for the time it takes to fold away after;
 * `folding` while it does, `unfolding` once it opens again, and neither until it first moves, so a long list opens still.
 * With `ms` 0 it goes at once, in the same render: restyling a body of thousands of lines on its way out costs more than the ease.
 */
export function useFold(open: boolean, ms = 350) {
  const [shown, setShown] = useState(open);
  const was = useRef(open);
  const moved = useRef(false);
  if (was.current !== open) {
    was.current = open;
    moved.current = true;
  }
  useEffect(() => {
    if (open) {
      return void setShown(true);
    }
    const t = setTimeout(() => setShown(false), ms);
    return () => clearTimeout(t);
  }, [open]);
  return {
    shown: open || (ms > 0 && shown),
    state: moved.current ? (open ? "unfolding" : "folding") : "",
  };
}

/** A segmented control, its pill sliding to the option picked. */
export function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: ComponentChildren }[];
  onChange: (v: T) => void;
}) {
  const box = useSlide<HTMLDivElement>(value, '[aria-pressed="true"]');
  return (
    <div class="seg" role="group" ref={box}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A dialog's tabs, each a group of what it holds: the one open underlined, as the top bar's views are; its panel is the caller's. */
export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  /** None while a search shows what every tab holds. */
  value: T | undefined;
  options: { value: T; label: ComponentChildren }[];
  onChange: (v: T) => void;
}) {
  const box = useSlide<HTMLDivElement>(value, '[aria-selected="true"]');
  return (
    <div class="tabs dtabs" role="tablist" aria-label={label} ref={box}>
      {options.map((o) => (
        <button
          type="button"
          role="tab"
          key={o.value}
          class="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A progress ring for `done` of `total`. */
export function Ring({ done, total }: { done: number; total: number }) {
  const r = 10;
  const c = 2 * Math.PI * r;
  const f = total ? done / total : 0;
  return (
    <svg class="ring" viewBox="0 0 26 26" aria-hidden="true">
      <circle class="bg" cx="13" cy="13" r={r} />
      <circle
        class="fg"
        cx="13"
        cy="13"
        r={r}
        stroke-dasharray={c}
        stroke-dashoffset={c * (1 - f)}
      />
    </svg>
  );
}

/**
 * A marker as the Claude plugin draws it: a pill tinted and ringed in its hue, one of six by its number, a dot and the number in
 * the text's ink; solid when its filter is picked. Its legend name, when there is one, is its tooltip.
 */
export const Pill = ({
  mark,
  name,
  on = false,
}: {
  mark: string;
  name?: string;
  on?: boolean;
}) => {
  const n = mark.codePointAt(0)! - 0x24_5f;
  return (
    <span
      class={`s-marker${on ? " on" : ""}`}
      data-h={((n - 1) % 6) + 1}
      title={name}
      aria-label={`marker ${n}${name ? `: ${name}` : ""}`}
    >
      {n}
    </span>
  );
};

/** The mark of a must-read node, on its own line alone, never on the nodes under it: a stop sign. */
export const MustMark = () => (
  <span
    class="mustmark"
    role="img"
    aria-label="Must read"
    {...tip("Must read: its doc says a mistake here costs")}
  >
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.1"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M8.4 2.8h7.2l5.6 5.6v7.2l-5.6 5.6H8.4l-5.6-5.6V8.4z" />
      <path d="M12 7.6v5.2M12 16.3v.1" />
    </svg>
  </span>
);

/** A chip: its value, a sign for its kind before it, the kind there for a copy and in its tooltip; a route by its own signs (packages/look/marks.css). */
const Chip = ({ text }: { text: string }) => {
  const { is, lead, value, tail, parts, says } = chipOf(text);
  return (
    <span
      class={`s-chip ${isRoute(parts) ? "s-http" : ""}`}
      data-is={is}
      data-v={value}
      title={says}
    >
      <span class="s-as">{lead}</span>
      {parts.map((p, i) => {
        const cls = classOf(p);
        return cls ? (
          <span
            key={i}
            class={cls}
            data-is={p.is === "method" ? p.text : undefined}
          >
            {p.text}
          </span>
        ) : (
          p.text
        );
      })}
      {tail && <span class="s-as">{tail}</span>}
    </span>
  );
};
/**
 * A reference to code as a chip, by its symbol's or its file's name; it says its place, and what's round it opens that on a press
 * (shared/named.ts#openRefAt). Plain inline and no button, which a name's box that ends in an ellipsis may leave out whole; Enter and
 * Space press it (shared/lit.ts#lightChips).
 */
export const CodeChip = ({
  at,
  text = written(at),
}: {
  at: CodeRef;
  text?: string;
}) => {
  const { lead, value, tail } = codeOf(text);
  return (
    <span
      class="s-chip"
      role="button"
      tabIndex={0}
      data-is="code"
      data-v={text}
      title={text}
      data-path={at.path}
      data-line={at.line}
      data-symbol={at.symbol}
    >
      {lead && <span class="s-as">{lead}</span>}
      {value}
      {tail && <span class="s-as">{tail}</span>}
    </span>
  );
};
/**
 * A PR, a branch, a repo or a commit named in a tree, as a chip; a PR with how its merging stands, where it's one of the PRs read. A
 * press opens its card in place (modules/peek/InGit.tsx).
 */
const GitChip = ({
  text,
  c,
}: {
  text: string;
  c: NonNullable<ReturnType<typeof gitOf>>;
}) => {
  const pr = c.is === "pr" ? prCalled(text) : undefined;
  return (
    <span
      class={`s-chip ${pr ? "s-own" : ""}`}
      role="button"
      tabIndex={0}
      data-is={c.is}
      data-v={text}
      title={text}
      data-git={text}
    >
      {pr && <PrMark prs={[pr]} size={12} />}
      {c.lead && <span class="s-as">{c.lead}</span>}
      {c.value}
      {c.tail && <span class="s-as">{c.tail}</span>}
    </span>
  );
};
/** Words with the chips and the code in them drawn, as a title's (shared/chips.ts draws them in HTML). */
export const Words = ({ text }: { text: string }) => (
  <>
    {pieces(text).map((p, i) =>
      p.chip ? (
        <Chip key={i} text={p.text} />
      ) : (
        p.text.split(/`([^`]+)`/).map((s, j) =>
          j % 2 ? (
            <span key={`${i} ${j}`} class="s-code">
              {s}
            </span>
          ) : (
            s
          )
        )
      )
    )}
  </>
);

/** Spans in their looks: code references and wikilinks go where they point, by a press (shared/FlowTree.tsx, shared/named.ts#openRefAt). */
export function Spans({
  spans,
  onWiki,
}: {
  spans: Span[];
  onWiki?: (l: { doc: string; node?: string }) => void;
}): JSX.Element {
  return (
    <>
      {spans.map((s, i) => {
        if ("spans" in s) {
          return (
            <span key={i} class={`s-${s.kind}`}>
              <Spans spans={s.spans} onWiki={onWiki} />
            </span>
          );
        }
        if (s.kind === "chip") {
          return <Chip key={i} text={s.text} />;
        }
        if (s.kind === "marker") {
          return <Pill key={i} mark={s.text} />;
        }
        if (s.kind === "coderef" || (s.kind === "code" && s.path)) {
          return (
            <CodeChip
              key={i}
              text={s.text}
              at={{ path: s.path!, line: s.line, symbol: s.symbol }}
            />
          );
        }
        if (s.kind === "wikilink") {
          const words = s.display ?? (s.node ? `${s.doc} › ${s.node}` : s.doc);
          return (
            <button
              key={i}
              type="button"
              class="s-wiki"
              title={`Open ${s.doc}`}
              // Its doc, as the prose's links carry theirs: one into a linked repo opens there (Linked.tsx)
              data-doc={s.doc}
              data-node={onWiki ? undefined : s.node}
              onClick={
                onWiki &&
                ((e) => (
                  e.stopPropagation(),
                  onWiki({ doc: s.doc, node: s.node })
                ))
              }
            >
              {words}
            </button>
          );
        }
        if (s.kind === "code") {
          return (
            <span key={i} class="s-code">
              {s.text}
            </span>
          );
        }
        const git = s.kind === "ref" ? gitOf(s.text) : undefined;
        if (git) {
          return <GitChip key={i} text={s.text} c={git} />;
        }
        // A step's number and an option's letter each in its hue (tree-rows.css)
        return (
          <span key={i} class={`s-${s.kind}`} style={{ "--o": hueOf(s) }}>
            {s.text}
          </span>
        );
      })}
    </>
  );
}

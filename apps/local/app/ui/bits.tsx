import type { Span } from "@treefy/core";
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { hue } from "../lib/util";
import type { Entry } from "../types";
import { Branch, Commit, Worktree } from "./icons";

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

export const Keys = ({ keys }: { keys: string[] }) => (
  <span class="kbds">
    {keys.map((k) => (
      <kbd key={k}>{k}</kbd>
    ))}
  </span>
);

export const Avatar = ({ name }: { name: string }) => (
  <span class="avatar" style={{ background: hue(name) }} aria-hidden="true">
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

/**
 * Its children once it comes within a screen of its scrolling pane's view, and from then on; until then an empty box `height` tall,
 * so the pane scrolls as if they were there. A long list builds only what's near the eye.
 */
export function Near({
  height,
  children,
}: {
  height: string;
  children: () => ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (near || !el) {
      return;
    }
    const io = new IntersectionObserver(
      (seen) => seen.some((s) => s.isIntersecting) && setNear(true),
      { root: el.closest(".pane, .wmain, .scroll"), rootMargin: "100% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return near ? <>{children()}</> : <div ref={box} style={{ height }} />;
}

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
    for (const item of b.children) {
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
    shown: open || shown,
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

/** A popover menu under its trigger: closes on a click outside or Escape. */
export function Menu({
  trigger,
  children,
  align = "left",
  label,
}: {
  trigger: (open: boolean) => ComponentChildren;
  children: (close: () => void) => ComponentChildren;
  align?: "left" | "right";
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) {
      return;
    }
    const off = (e: MouseEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div
      ref={ref}
      style={{ position: "relative", display: "inline-flex", minWidth: 0 }}
    >
      <span
        role="button"
        aria-label={label}
        aria-expanded={open}
        style={{ display: "contents" }}
        onClick={() => setOpen(!open)}
      >
        {trigger(open)}
      </span>
      {open && (
        <div
          class="menu"
          data-align={align}
          style={
            align === "right"
              ? { right: 0, top: "calc(100% + 6px)" }
              : { left: 0, top: "calc(100% + 6px)" }
          }
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** Keeps a node in view inside its scrolling box when `on` turns true. */
export function useReveal<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (on) {
      ref.current?.scrollIntoView({ block: "nearest" });
    }
  }, [on]);
  return ref;
}

/** Spans in their looks: code references and wikilinks are buttons that go where they point. */
export function Spans({
  spans,
  onRef,
  onWiki,
}: {
  spans: Span[];
  onRef?: (p: { path: string; line?: number; symbol?: string }) => void;
  onWiki?: (l: { doc: string; node?: string }) => void;
}): JSX.Element {
  return (
    <>
      {spans.map((s, i) => {
        if ("spans" in s) {
          return (
            <span key={i} class={`s-${s.kind}`}>
              <Spans spans={s.spans} onRef={onRef} onWiki={onWiki} />
            </span>
          );
        }
        if (s.kind === "coderef" || (s.kind === "code" && s.path)) {
          const place = { path: s.path!, line: s.line, symbol: s.symbol };
          const text =
            s.kind === "code" ? <span class="s-code">{s.text}</span> : s.text;
          return onRef ? (
            <button
              key={i}
              type="button"
              class="s-coderef"
              title={`Open ${s.path}${s.symbol ? `#${s.symbol}` : s.line ? `:${s.line}` : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                onRef(place);
              }}
            >
              {text}
            </button>
          ) : (
            <span key={i} class="s-coderef">
              {text}
            </span>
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
              onClick={(e) => {
                e.stopPropagation();
                onWiki?.({ doc: s.doc, node: s.node });
              }}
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
        // An option's letter names its hue (styles.css, .s-option)
        return (
          <span
            key={i}
            class={`s-${s.kind}`}
            data-o={s.kind === "option" ? s.text[0] : undefined}
          >
            {s.text}
          </span>
        );
      })}
    </>
  );
}

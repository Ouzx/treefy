import { cloneElement } from "preact";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { inField, which } from "./keys";
import { useLayer, walk } from "./Modal";
import { used } from "./used";
import { inView, zoomOf } from "./util";

/** A popover menu under its trigger: closes on a click outside or Escape, when it's the top layer. */
export function Menu({
  trigger,
  children,
  align = "left",
  label,
  name,
}: {
  /** Its button, which says whether the menu is open. */
  trigger: (open: boolean) => VNode;
  children: (close: () => void) => ComponentChildren;
  align?: "left" | "right";
  label: string;
  /** What it is, in the recorder's words: its label may name a file. */
  name:
    | "change"
    | "project"
    | "noise"
    | "beside"
    | "symbols"
    | "repo"
    | "github";
}) {
  const [open, setOpen] = useState(false);
  // Told as it closes: whether anything in it was picked
  const picked = useRef(false);
  useEffect(() => {
    if (!open) {
      return;
    }
    const at = performance.now();
    picked.current = false;
    return () =>
      used({
        t: "menu",
        what: name,
        picked: picked.current,
        ms: Math.round(performance.now() - at),
      });
  }, [open]);
  const ref = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayer(open, () => setOpen(false), ref);
  // W and S walk its items, before the page's own keys; Enter and Space press the one focused
  useEffect(() => {
    if (!open) {
      return;
    }
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down"]);
      const m = box.current;
      if (!k || !m || inField(e) || document.querySelector(".scrim")) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      walk(
        [...m.querySelectorAll<HTMLElement>(".mi:not(:disabled), .mmore")],
        k === "down"
      );
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, [open]);
  // A trigger far along the bar (a phone's second switcher) leaves the menu running past the screen: slide it back in, a gutter from the edge
  useLayoutEffect(() => {
    // Asked where it is only once it's open: shut, a header's few had a page of 1,500 cards laid out before it was whole
    const at = open && ref.current?.getBoundingClientRect();
    const m = box.current;
    if (at && m) {
      m.style.translate = "";
      const [w, z] = [m.offsetWidth, zoomOf()];
      const x = inView(
        (align === "right" ? at.right : at.left) / z -
          (align === "right" ? w : 0),
        w,
        innerWidth / z,
        16
      );
      m.style.translate = x ? `${x}px` : "";
    }
  }, [open, align]);
  return (
    <div
      ref={ref}
      style={{ position: "relative", display: "inline-flex", minWidth: 0 }}
    >
      <span role="group" aria-label={label} style={{ display: "contents" }}>
        {cloneElement(trigger(open), {
          "aria-expanded": open,
          onClick: () => setOpen(!open),
        })}
      </span>
      {open && (
        <div
          ref={box}
          class="menu"
          data-align={align}
          style={
            align === "right"
              ? { right: 0, top: "calc(100% + 6px)" }
              : { left: 0, top: "calc(100% + 6px)" }
          }
        >
          {children(() => ((picked.current = true), setOpen(false)))}
        </div>
      )}
    </div>
  );
}

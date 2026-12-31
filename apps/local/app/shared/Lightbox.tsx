import { signal } from "@preact/signals";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

import { Seg } from "./bits";
import { Arrow, PathIcon } from "./icons";
import { takesText, which } from "./keys";
import { Modal, onTop } from "./Modal";
import { still } from "./still";
import { Keys } from "./Tip";
import { zoomOf } from "./util";

/** A picture to look at: its sides, before and after where a change has both, each under its label. */
export interface Shot {
  path: string;
  /** What it's called where its file's name says nothing. */
  name?: string;
  sides: { src: string; label?: string }[];
}
interface Open {
  list: Shot[];
  at: number;
  side: number;
  /** The picture pressed, which it grows out of and goes back to. */
  from: HTMLImageElement;
}
const opened = signal<Open | undefined>(undefined);

/** Opens a picture over the page, out of the one pressed; the others of `list` a key away. */
export const look = (
  list: Shot[],
  at: number,
  from: HTMLImageElement,
  side = 0
) => void (opened.value = { list, at, side, from });

/** The most it's zoomed in, against its fit in the window. */
const MOST = 12;
const MOTION = { duration: 250, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

/** The picture pressed, large over the page (ADR-172). */
export const Lightbox = () =>
  opened.value ? <Viewer open={opened.value} /> : null;

function Viewer({ open }: { open: Open }) {
  const { list, from } = open;
  const [at, setAt] = useState(open.at);
  const [side, setSide] = useState(open.side);
  const [bad, setBad] = useState<string[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const pic = useRef<HTMLDivElement>(null);
  const shot = list[at]!;
  const shown = Math.min(side, shot.sides.length - 1);
  const flip = () => setSide(shown ? 0 : shot.sides.length - 1);
  const go = (by: number) => {
    const to = at + by;
    if (list[to]) {
      setAt(to);
      zoom.set(1);
    }
  };
  const zoom = useZoom(stage, pic);

  /** What takes the picture from its place here to the one pressed; none where that's gone or out of sight. */
  const back = () => {
    const a = pic.current?.getBoundingClientRect();
    const b = from.isConnected ? from.getBoundingClientRect() : undefined;
    if (
      !(a?.width && b?.width) ||
      still() ||
      b.bottom < 0 ||
      b.top > innerHeight
    ) {
      return;
    }
    // The picture fits the stage by its longer side: how large it's drawn there, against how large it is on the page
    const fit = Math.min(
      a.width / from.naturalWidth,
      a.height / from.naturalHeight,
      zoomOf()
    );
    const k = b.width / (from.naturalWidth * fit) || 1;
    const x = (b.left + b.width / 2 - a.left - a.width / 2) / zoomOf();
    const y = (b.top + b.height / 2 - a.top - a.height / 2) / zoomOf();
    return `translate(${x}px, ${y}px) scale(${k})`;
  };
  useLayoutEffect(() => {
    // A field under it would take what's typed, unseen; the dialog's layer gives it back
    (document.activeElement as HTMLElement | null)?.blur();
    const away = back();
    if (away) {
      pic.current!.animate({ transform: [away, "none"] }, MOTION);
    }
  }, []);
  const leaving = useRef(false);
  const close = () => {
    if (leaving.current) {
      return;
    }
    leaving.current = true;
    const end = () => void (opened.value = undefined);
    const scrim = stage.current?.closest(".scrim");
    if (still() || !scrim) {
      return end();
    }
    // Under what's gone already: the page has its keys again
    scrim.classList.add("leaving");
    // From where it's zoomed to, by its place unzoomed
    const pane = pic.current!;
    const zoomed = pane.style.transform || "none";
    zoom.set(1, undefined, false);
    const away = at === open.at ? back() : undefined;
    pane.style.transform = zoomed;
    if (away) {
      pane.animate(
        { transform: [zoomed, away] },
        { ...MOTION, fill: "forwards" }
      );
    }
    scrim.animate(
      { opacity: away ? [1, 1, 0] : [1, 0] },
      { ...MOTION, fill: "forwards" }
    ).onfinish = end;
  };

  // Before the dialog's own keys, which would take Space for what's focused in it
  const press = useRef((_: KeyboardEvent) => {});
  press.current = (e) => {
    // What opened over it has its own keys, and a page it's leaving has them back
    if (leaving.current || !onTop(stage.current) || takesText(e.target)) {
      return;
    }
    const k = which(e, [
      "scrollLeft",
      "scrollRight",
      "out",
      "in",
      "act",
      "zoomIn",
      "zoomOut",
    ]);
    if (!k) {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (k === "act") {
      if (!e.repeat) {
        flip();
      }
    } else if (k === "zoomIn" || k === "zoomOut") {
      zoom.by(k === "zoomIn" ? 1.5 : 1 / 1.5);
    } else {
      go(k === "scrollRight" || k === "in" ? 1 : -1);
    }
  };
  useLayoutEffect(() => {
    const on = (e: KeyboardEvent) => press.current(e);
    addEventListener("keydown", on, true);
    return () => removeEventListener("keydown", on, true);
  }, []);

  return (
    <Modal
      title={shot.name ?? shot.path.split("/").at(-1)}
      icon={<PathIcon path={shot.path} size={16} />}
      cls="lbox"
      scrim="lscrim"
      tools={
        list.length > 1 && (
          <span class="num faint">
            {at + 1} / {list.length}
          </span>
        )
      }
      onClose={close}
    >
      <div
        class="lstage"
        ref={stage}
        onClick={(e) => {
          if (zoom.dragged()) {
            return;
          }
          if ((e.target as Element).tagName === "IMG") {
            zoom.toggle(e);
          } else {
            close();
          }
        }}
      >
        <div class="lpic" ref={pic}>
          {shot.sides.map((s, i) => (
            <img
              key={s.src}
              src={s.src}
              alt={`${shot.path}${s.label ? `, ${s.label.toLowerCase()}` : ""}`}
              class={i === shown && !bad.includes(s.src) ? "on" : ""}
              draggable={false}
              onError={() => setBad((b) => [...b, s.src])}
            />
          ))}
          {bad.includes(shot.sides[shown]!.src) && (
            <span class="faint">It couldn't be drawn</span>
          )}
        </div>
      </div>
      {[-1, 1].map((by) => (
        <button
          key={by}
          type="button"
          class={`iconbtn lway ${by > 0 ? "next" : ""}`}
          aria-label={by > 0 ? "The next picture" : "The picture before"}
          disabled={!list[at + by]}
          onClick={() => go(by)}
        >
          <Arrow size={18} />
        </button>
      ))}
      {shot.sides.length > 1 && (
        <div class="lsides">
          <Seg
            value={String(shown)}
            onChange={(to) => setSide(Number(to))}
            options={shot.sides.map((s, i) => ({
              value: String(i),
              label: s.label,
            }))}
          />
          <Keys k="act" />
        </div>
      )}
    </Modal>
  );
}

/**
 * A picture's zoom and place in its stage, written on the element itself, so a wheel or a drag draws nothing again: the wheel and the
 * keys zoom, a press goes to its own pixels and back, a drag moves it, never past its edges.
 */
function useZoom(
  stage: RefObject<HTMLElement | null>,
  pic: RefObject<HTMLElement | null>
) {
  const at = useRef({ k: 1, x: 0, y: 0, moved: false });
  const put = (ease: boolean) => {
    const [s, p] = [stage.current, pic.current];
    if (!s || !p) {
      return;
    }
    const v = at.current;
    // As far as its edges come to the stage's, and no further
    const img = p.querySelector<HTMLImageElement>("img.on");
    const over = (own: number, room: number) =>
      Math.max(0, (own * v.k - room) / 2);
    const mx = over(img?.offsetWidth ?? 0, s.clientWidth);
    const my = over(img?.offsetHeight ?? 0, s.clientHeight);
    v.x = Math.max(-mx, Math.min(mx, v.x));
    v.y = Math.max(-my, Math.min(my, v.y));
    p.classList.toggle("eased", ease);
    s.classList.toggle("zoomed", v.k > 1);
    p.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
  };
  /** Zooms to `k`, what's under a place on screen staying there; the stage's middle with none. */
  const set = (
    k: number,
    on?: { clientX: number; clientY: number },
    ease = true
  ) => {
    const v = at.current;
    const r = stage.current?.getBoundingClientRect();
    const to = Math.max(1, Math.min(MOST, k));
    const z = zoomOf();
    const dx = on && r ? (on.clientX - r.left - r.width / 2) / z : 0;
    const dy = on && r ? (on.clientY - r.top - r.height / 2) / z : 0;
    v.x = dx - ((dx - v.x) * to) / v.k;
    v.y = dy - ((dy - v.y) * to) / v.k;
    v.k = to;
    put(ease);
  };
  useLayoutEffect(() => {
    const s = stage.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      set(at.current.k * Math.exp(-e.deltaY / 400), e, false);
    };
    const down = (e: PointerEvent) => {
      const v = at.current;
      v.moved = false;
      if (e.button !== 0 || v.k === 1) {
        return;
      }
      const z = zoomOf();
      const from = { x: e.clientX - v.x * z, y: e.clientY - v.y * z };
      const stop = new AbortController();
      const { signal } = stop;
      const move = (m: PointerEvent) => {
        if (
          !v.moved &&
          Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4
        ) {
          return;
        }
        v.moved = true;
        v.x = (m.clientX - from.x) / z;
        v.y = (m.clientY - from.y) / z;
        put(false);
      };
      addEventListener("pointermove", move, { signal });
      for (const over of ["pointerup", "pointercancel"]) {
        addEventListener(over, () => stop.abort(), { signal });
      }
    };
    s.addEventListener("wheel", wheel, { passive: false });
    s.addEventListener("pointerdown", down);
    return () => {
      s.removeEventListener("wheel", wheel);
      s.removeEventListener("pointerdown", down);
    };
  }, []);
  return {
    set,
    by: (n: number) => set(at.current.k * n),
    dragged: () => at.current.moved,
    /** To the picture's own pixels where the window had it smaller, else twice as large; and back. */
    toggle: (e: MouseEvent) => {
      const img = e.target as HTMLImageElement;
      const own = img.naturalWidth / (img.offsetWidth * zoomOf());
      set(at.current.k > 1 ? 1 : own > 1.2 ? own : 2, e);
    },
  };
}

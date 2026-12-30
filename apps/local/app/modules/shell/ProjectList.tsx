import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Avatar } from "../../shared/bits";
import { Grip, X } from "../../shared/icons";
import { which } from "../../shared/keys";
import { zoomOf } from "../../shared/util";
import { go, home, name, names, openNone, src, startedWith } from "../../store";
import type { Placed } from "../../types";
import { moveTo, nestOf } from "./order";
import type { Node } from "./order";

/** A drag under way: the project's block lifted by `dy`, from its place among its siblings to the one it would take; the siblings between slide by its height. */
interface Drag {
  name: string;
  from: number;
  to: number;
  dy: number;
  h: number;
}

/**
 * The switcher's projects in your order (ADR-119): each submodule under its superproject, a step in, a guide down its level. A row's
 * grip drags it among its siblings, its submodules with it, the row lifted and the others sliding; Alt and ↑ or ↓ on a row move it a
 * place. The order is the server's, kept for the next time; a snapshot's list stays as it is.
 */
export function ProjectList({
  pick,
  run,
}: {
  pick: (n: string) => void;
  run: (act: () => Promise<void>) => void;
}) {
  const s = src.value;
  const all = names.value;
  const [placed, setPlaced] = useState<Placed[]>();
  useEffect(() => {
    s.order?.().then(setPlaced, () => {});
  }, [all]);
  // The server's order of the names served; one connected since at the end, until it's read again
  const known = placed?.filter((p) => all.includes(p.name)) ?? [];
  const list = [
    ...known,
    ...all
      .filter((n) => !known.some((p) => p.name === n))
      .map((n) => ({ name: n })),
  ];
  // A save's answer drawn only while it is the latest save's: an older one coming back last never undoes a newer move
  const saves = useRef(0);
  const save = (order: string[]) => {
    const by = new Map(list.map((p) => [p.name, p]));
    setPlaced(order.map((n) => by.get(n)!));
    const me = ++saves.current;
    run(async () => {
      const got = await s.reorder!(order);
      if (me === saves.current) {
        setPlaced(got);
      }
    });
  };
  const [drag, setDrag] = useState<Drag>();
  const dragging = useRef<Drag>(undefined);
  // A row moved by its keys keeps the focus where it lands
  const refocus = useRef<string>(undefined);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const n = refocus.current;
    refocus.current = undefined;
    if (n) {
      box.current
        ?.querySelector<HTMLElement>(
          `[data-project="${CSS.escape(n)}"] > .pj-row > .mi`
        )
        ?.focus();
    }
  });

  const grab = (e: PointerEvent, n: Node, i: number) => {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    const grip = e.currentTarget as HTMLElement;
    const block = grip.closest<HTMLElement>(".pj")!;
    const rects = [...block.parentElement!.children].map((b) =>
      b.getBoundingClientRect()
    );
    const me = rects[i]!;
    const y0 = e.clientY;
    const stop = new AbortController();
    // The pointer's latest place, drawn once a frame
    let frame = 0;
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener(
      "pointermove",
      (m) => {
        const dy = m.clientY - y0;
        dragging.current = {
          name: n.name,
          from: i,
          // Past a sibling once its leading edge passes the sibling's middle, however tall the block it drags
          to: rects.filter(
            (r, j) =>
              j !== i &&
              r.top + r.height / 2 < (j < i ? me.top : me.bottom) + dy
          ).length,
          dy: dy / zoomOf(),
          h: block.offsetHeight,
        };
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          setDrag(dragging.current);
        });
      },
      { signal: stop.signal }
    );
    const end = () => {
      stop.abort();
      cancelAnimationFrame(frame);
      const d = dragging.current;
      dragging.current = undefined;
      setDrag(undefined);
      const order = d && moveTo(list, d.name, d.to);
      if (order) {
        save(order);
      }
    };
    grip.addEventListener("pointerup", end, { signal: stop.signal });
    grip.addEventListener("pointercancel", end, { signal: stop.signal });
  };

  /** Where a block stands while another of its level is dragged: lifted with the pointer, slid aside, or still. */
  const shift = (n: Node, i: number, level: Node[]) => {
    if (!drag || !level.some((x) => x.name === drag.name)) {
      return undefined;
    }
    if (n.name === drag.name) {
      return `translateY(${drag.dy}px)`;
    }
    const by =
      drag.from < drag.to && i > drag.from && i <= drag.to
        ? -drag.h
        : drag.to < drag.from && i >= drag.to && i < drag.from
          ? drag.h
          : 0;
    return by ? `translateY(${by}px)` : undefined;
  };

  const block = (n: Node, i: number, level: Node[]) => (
    <div
      key={n.name}
      class={`pj ${drag?.name === n.name ? "lifted" : ""}`}
      data-project={n.name}
      style={{ transform: shift(n, i, level) }}
    >
      <div class="pj-row">
        {/* Its grip, kept in its place where it has no sibling to move past, so the rows line up */}
        {s.reorder &&
          (level.length > 1 ? (
            <span
              class="pj-grip"
              title="Drag it among its siblings; Alt and ↑ or ↓ on its row move it too"
              onPointerDown={(e) => grab(e, n, i)}
            >
              <Grip size={14} />
            </span>
          ) : (
            <span class="pj-grip none" />
          ))}
        <button
          type="button"
          class={`mi ${n.name === name.value ? "on" : ""}`}
          onClick={() => pick(n.name)}
          onKeyDown={(e) => {
            const k = s.reorder && which(e, ["moveUp", "moveDown"]);
            if (!k) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            const order = moveTo(list, n.name, i + (k === "moveUp" ? -1 : 1));
            if (order) {
              refocus.current = n.name;
              save(order);
            }
          }}
        >
          <Avatar repo name={n.name} />
          {/* On one line, cut short past the menu's widest, whole in its tooltip */}
          <span class="pj-name" title={n.name}>
            {n.name}
          </span>
          {n.name === name.value && <span class="faint">current</span>}
        </button>
        {n.name !== startedWith.value && s.disconnect && (
          <button
            type="button"
            class="iconbtn sm"
            aria-label={`Disconnect ${n.name}`}
            title="Disconnect"
            onClick={() =>
              run(async () => {
                await s.disconnect!(n.name);
                names.value = names.value.filter((x) => x !== n.name);
                const [next] = names.value;
                if (n.name === name.value && next) {
                  pick(next);
                } else if (n.name === name.value) {
                  go(home());
                  openNone();
                }
              })
            }
          >
            <X size={14} />
          </button>
        )}
      </div>
      {n.kids.length > 0 && (
        <div class="pj-kids">{n.kids.map((k, j) => block(k, j, n.kids))}</div>
      )}
    </div>
  );
  const roots = nestOf(list);
  return (
    <div ref={box} class={`pjs ${drag ? "dragging" : ""}`}>
      {roots.map((n, i) => block(n, i, roots))}
    </div>
  );
}

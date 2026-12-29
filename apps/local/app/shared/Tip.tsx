import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { cap, caps, isMac, keyed, KEYS, TWICE } from "./keys";
import type { Action } from "./keys";
import { zoomOf } from "./util";

const MAC = isMac();

/**
 * Keys, drawn one way everywhere, as this OS labels them: an action's (or a row of actions') keys as caps, a chord's caps joined
 * (Ctrl K), its other keys after a quiet "or" (W S or ↑ ↓), or left out when `brief`; or a chord given as written ("Tab", "Mod+K").
 */
export function Keys({
  k,
  chord,
  brief,
}: {
  k?: Action | Action[];
  chord?: string;
  brief?: boolean;
}) {
  const acts = k === undefined ? [] : Array.isArray(k) ? k : [k];
  const alts: string[][] = chord
    ? [[chord]]
    : Array.from(
        {
          length: brief ? 1 : Math.max(...acts.map((a) => KEYS[a].length)),
        },
        (_, i) => acts.flatMap((a) => KEYS[a][i] ?? [])
      ).filter((x) => x.length);
  return (
    <span class="kbds">
      {alts.map((chords, i) => (
        <Fragment key={i}>
          {i > 0 && <span class="kor">or</span>}
          {chords.map((c) => (
            <span class="kchord" key={c}>
              {caps(c, MAC).map((cap) => (
                <kbd key={cap}>{cap}</kbd>
              ))}
            </span>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

/** A sentence with keys in it, written [[action]]: its words, each action's first key drawn as caps; its others are the keys' dialog's. */
export const Keyed = ({ text }: { text: string }) => (
  <>
    {keyed(text).map((p, i) =>
      typeof p === "string" ? p : <Keys key={i} chord={KEYS[p.key][0]} />
    )}
  </>
);

/**
 * A control's tooltip, with its key: the words, and the actions whose keys it draws (shared/Tip.tsx#Tip). With the Lab's Show shortcuts
 * on, its key is on the control too, from data-cap (shared/keycaps.css).
 */
export const tip = (words: string, ...keys: Action[]) => ({
  "data-tip": words,
  ...(keys.length && {
    "data-keys": keys.join(","),
    "data-cap": keys.map((a) => cap(a, MAC)).join(" "),
    "aria-keyshortcuts": keys
      .flatMap((a) =>
        KEYS[a].map((c) => c.replace("Mod", MAC ? "Meta" : "Control"))
      )
      .join(" "),
  }),
});

/** A key's control pressed, as a click would: the first one shown under `root` whose tip names the action; whether there was one. */
export function pressKey(a: Action, root?: ParentNode | null) {
  const el = [
    ...(root?.querySelectorAll<HTMLElement>("[data-keys]") ?? []),
  ].find(
    (x) =>
      x.dataset.keys!.split(",").includes(a) &&
      !(x as HTMLButtonElement).disabled &&
      x.getClientRects().length > 0
  );
  el?.click();
  return !!el;
}

/** The tooltip of whatever the pointer rests on, or the keyboard focuses, that has one: its words and its key, on glass. */
export function Tip() {
  const [at, setAt] = useState<{ el: HTMLElement; r: DOMRect }>();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let t = 0;
    let warm = 0;
    const show = (el: HTMLElement | null | undefined) => {
      clearTimeout(t);
      if (!el) {
        return setAt(undefined);
      }
      // Shown at once while one showed a moment ago, else once the pointer rests
      t = window.setTimeout(
        () => (
          (warm = Date.now()),
          setAt({ el, r: el.getBoundingClientRect() })
        ),
        Date.now() - warm < 600 ? 0 : 450
      );
    };
    const over = (e: Event) =>
      show((e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]"));
    const focus = (e: FocusEvent) =>
      (e.target as Element).matches?.(":focus-visible") && over(e);
    const hide = () => (clearTimeout(t), setAt(undefined));
    addEventListener("pointerover", over, true);
    addEventListener("focusin", focus, true);
    addEventListener("focusout", hide, true);
    for (const ev of ["pointerdown", "keydown", "scroll", "blur"]) {
      addEventListener(ev, hide, true);
    }
    return () => {
      clearTimeout(t);
      removeEventListener("pointerover", over, true);
      removeEventListener("focusin", focus, true);
      removeEventListener("focusout", hide, true);
      for (const ev of ["pointerdown", "keydown", "scroll", "blur"]) {
        removeEventListener(ev, hide, true);
      }
    };
  }, []);
  useLayoutEffect(() => {
    const b = box.current;
    if (b && (b.offsetWidth !== size.w || b.offsetHeight !== size.h)) {
      setSize({ w: b.offsetWidth, h: b.offsetHeight });
    }
  });
  if (!at?.el.isConnected) {
    return null;
  }
  // In the page's own pixels, as the app's size zooms it: under the control, else over it, kept in the window
  const z = zoomOf();
  const r = {
    x: at.r.x / z,
    y: at.r.y / z,
    w: at.r.width / z,
    h: at.r.height / z,
  };
  const [vw, vh] = [innerWidth / z, innerHeight / z];
  const below = r.y + r.h + 8 + size.h <= vh - 8;
  const keys = at.el.dataset.keys?.split(",") as Action[] | undefined;
  return (
    <div
      ref={box}
      class="keytip"
      aria-hidden="true"
      style={{
        left: `${Math.max(8, Math.min(r.x + r.w / 2 - size.w / 2, vw - size.w - 8))}px`,
        top: `${below ? r.y + r.h + 8 : r.y - 8 - size.h}px`,
      }}
    >
      <span>{at.el.dataset.tip}</span>
      {keys && <Keys k={keys} />}
      {keys?.some((k) => TWICE.has(k)) && <span class="kor">twice</span>}
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Seg } from "../../shared/bits";
import { Plus } from "../../shared/icons";
import { still } from "../../shared/still";
import { PICTURES, set, settings, src, toast } from "../../store";
import type { Settings } from "../../store";
import { pasted } from "../session/Images";
import { Groups, Row, Toggle } from "../settings/rows";
import {
  keepPicture,
  ownPicture,
  readOwn,
  theme,
  thumb,
  thumbOf,
} from "./picture";
import { SCENES } from "./scenes";

/** The most a picture is blurred, in pixels: past it, only its colors are left. */
const MOST = 40;

/** A picture small: as it's shown, in the theme's colors and light, but sharp; yours with none yet, a place to add it; none, the page. */
function Thumb({ of }: { of: Settings["picture"] }) {
  const box = useRef<HTMLCanvasElement>(null);
  const mine = of === "yours" ? ownPicture.value : undefined;
  const look = theme.value;
  const empty = of === "none" || (of === "yours" && !mine);
  useLayoutEffect(() => {
    if (of === "none" || empty) {
      return;
    }
    let live = true;
    const put = (el?: HTMLCanvasElement) => {
      if (el && live) {
        box.current?.getContext("2d")!.drawImage(el, 0, 0);
        box.current?.classList.add("in");
      }
    };
    const drawn = thumbOf(of);
    if (drawn) {
      put(drawn);
    } else {
      void thumb(of).then(put, () => {});
    }
    return () => void (live = false);
  }, [of, empty, mine, look]);
  return (
    <span class="thumb">
      {empty ? (
        of === "yours" && <Plus size={18} />
      ) : (
        <canvas ref={box} width={280} height={176} />
      )}
    </span>
  );
}

/**
 * The picture behind the app, in Settings: treefy's own, each picked by itself small, yours or none, then whether it moves and its blur,
 * each seen as it's picked. Yours comes from a file, or is dropped or pasted anywhere on the dialog; it stays on this computer.
 */
export function Background() {
  const { picture, pictureBlur: blur, moving } = settings.value;
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const mayKeep = !!src.value.keepPicture;
  const keep = async (f: File | undefined) => {
    if (!f) {
      return;
    }
    setBusy(true);
    try {
      await keepPicture(f);
      set({ picture: "yours" });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  useEffect(() => void readOwn(), []);
  // Before the page's own: a file let go or pasted here is this picture, never a note's. From the first paint, so none is lost
  useLayoutEffect(() => {
    if (!mayKeep) {
      return;
    }
    const drop = (e: DragEvent) => {
      const [f] = e.dataTransfer?.files ?? [];
      if (f) {
        e.preventDefault();
        void keep(f);
      }
    };
    const paste = (e: ClipboardEvent) => void keep(pasted(e)[0]);
    document.addEventListener("drop", drop, true);
    document.addEventListener("paste", paste, true);
    return () => {
      document.removeEventListener("drop", drop, true);
      document.removeEventListener("paste", paste, true);
    };
  }, [mayKeep]);
  const scene =
    picture === "yours" || picture === "none" ? undefined : SCENES[picture];
  return (
    <Groups>
      <h4>Background</h4>
      <Row
        wide
        label="Picture"
        hint={
          mayKeep
            ? "Behind the app, never behind code. For yours, pick a file, or drop or paste one here; it stays on this computer."
            : "Behind the app, never behind code."
        }
      >
        <span class="thpick">
          <Seg
            value={picture}
            onChange={(to) =>
              // With none of yours yet, the file is asked for first: nothing changes till there is one
              to === "yours" && !ownPicture.peek()
                ? file.current?.click()
                : set({ picture: to })
            }
            options={[
              ...PICTURES,
              ...(mayKeep ? [{ id: "yours" as const, name: "Yours" }] : []),
              { id: "none" as const, name: "None" },
            ].map(({ id, name }) => ({
              label: (
                <>
                  <Thumb of={id} />
                  {name}
                </>
              ),
              value: id,
            }))}
          />
        </span>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          aria-label="A picture of yours"
          onChange={(e) => {
            void keep(e.currentTarget.files?.[0]);
            e.currentTarget.value = "";
          }}
        />
      </Row>
      {picture === "yours" && (
        <Row label="Your picture" hint="It stands still; ours may move.">
          <button
            type="button"
            class="btn small"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            Another…
          </button>
        </Row>
      )}
      {!!scene && ("sheets" in scene || !!scene.moves.length) && (
        <Row
          label="Moving"
          hint={
            still()
              ? "Reduce motion holds it still."
              : "It lives, slowly: mist drifts, light turns, a window goes dark, blobs wander, rings turn."
          }
        >
          <Toggle
            on={moving && !still()}
            label="Moving"
            disabled={still()}
            onChange={(on) => set({ moving: on })}
          />
        </Row>
      )}
      {picture !== "none" && !scene?.sharp && (
        <Row label="Blur" hint="Of the picture alone.">
          <span class="vol">
            <input
              type="range"
              min={0}
              max={MOST}
              step={2}
              value={blur}
              aria-label="Blur"
              onInput={(e) =>
                set({ pictureBlur: Number(e.currentTarget.value) })
              }
            />
            <span class="num blur-n">{blur}</span>
          </span>
        </Row>
      )}
    </Groups>
  );
}

import { useEffect, useRef, useState } from "preact/hooks";

import { Seg } from "../../shared/bits";
import { set, settings, src, toast } from "../../store";
import { Groups, Row } from "../settings/rows";
import { hasOwn, keepPicture, readOwn } from "./picture";

/** The most a picture is blurred, in pixels: past it, only its colors are left. */
const MOST = 40;

/**
 * The picture behind the app, in Settings: ours, yours or none, and its blur, each seen as it's picked. Yours comes from a file, or is
 * dropped or pasted anywhere on the dialog; it stays on this computer.
 */
export function Background() {
  const { picture, blur } = settings.value;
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
  // Before the page's own: a picture let go or pasted here is this one, never a note's
  useEffect(() => {
    if (!mayKeep) {
      return;
    }
    const take = (e: Event, from: DataTransfer | null) => {
      const f = [...(from?.files ?? [])].find((x) =>
        x.type.startsWith("image/")
      );
      if (f) {
        e.preventDefault();
        e.stopPropagation();
        void keep(f);
      }
    };
    const drop = (e: DragEvent) => take(e, e.dataTransfer);
    const paste = (e: ClipboardEvent) => take(e, e.clipboardData);
    document.addEventListener("drop", drop, true);
    document.addEventListener("paste", paste, true);
    return () => {
      document.removeEventListener("drop", drop, true);
      document.removeEventListener("paste", paste, true);
    };
  }, [mayKeep]);
  return (
    <Groups>
      <h4>Background</h4>
      <Row
        label="Picture"
        hint={
          mayKeep
            ? "Behind the app, never behind code. For yours, pick a file, or drop or paste one here; it stays on this computer."
            : "Behind the app, never behind code."
        }
      >
        {mayKeep && picture === "yours" && (
          <button
            type="button"
            class="btn small"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            Another…
          </button>
        )}
        <Seg
          value={picture}
          onChange={(to) =>
            // With none of yours yet, the file is asked for first: nothing changes till there is one
            to === "yours" && !hasOwn.peek()
              ? file.current?.click()
              : set({ picture: to })
          }
          options={[
            { value: "ours", label: "The wood" },
            ...(mayKeep ? [{ value: "yours" as const, label: "Yours" }] : []),
            { value: "none", label: "None" },
          ]}
        />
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
      {picture !== "none" && (
        <Row label="Blur" hint="Of the picture alone.">
          <span class="vol">
            <input
              type="range"
              min={0}
              max={MOST}
              step={2}
              value={blur}
              aria-label="Blur"
              onInput={(e) => set({ blur: Number(e.currentTarget.value) })}
            />
            <span class="num blur-n">{blur}</span>
          </span>
        </Row>
      )}
    </Groups>
  );
}

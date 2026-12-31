import { useEffect, useState } from "preact/hooks";

import { bytes, imageSides, kindOf, opens } from "../../shared/files";
import { External, PathIcon } from "../../shared/icons";
import { look } from "../../shared/Lightbox";
import type { Shot } from "../../shared/Lightbox";
import { fileNow, name, readFile, reviews, src, toast } from "../../store";
import { binaryOf, IMAGE_CAP, imageType } from "../../types";
import type { Side } from "../../types";

/** A binary file, shown as what it is: its name, kind and size, and, from the local server, a way to open it on your computer. */
export function BinaryFile({
  path,
  size,
  at,
}: {
  path: string;
  size?: number;
  at?: { entry: string; side: Side };
}) {
  return (
    <div class="binfile">
      <PathIcon path={path} size={32} />
      <div class="bin-meta">
        <b class="mono">{path.split("/").at(-1)}</b>
        <span class="faint">
          {kindOf(path)}
          {size !== undefined && size > 0 ? ` · ${bytes(size)}` : ""}
          {at ? ` · the ${at.side} side of this change` : ""}
        </span>
        {src.value.launch && !onDisk(at) && (
          <span class="faint">
            The copy on disk is the working tree's, which may differ from this
            side.
          </span>
        )}
      </div>
      <OpenFile path={path} at={at} />
    </div>
  );
}

/** Whether a file shown is the copy on disk: the working tree's, or a worktree's head. */
const onDisk = (at?: { entry: string; side: Side }) =>
  !at || (at.side === "head" && at.entry.startsWith("worktree:"));

/**
 * From the local server, a button that opens a file in your OS's default app. Only the copy on disk opens: the working tree's, or a
 * worktree's; a snapshot page has none.
 */
function OpenFile({
  path,
  at,
}: {
  path: string;
  at?: { entry: string; side: Side };
}) {
  const s = src.value;
  const [busy, setBusy] = useState(false);
  if (!(s.launch && onDisk(at) && opens(path))) {
    return null;
  }
  return (
    <button
      type="button"
      class="btn primary"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        s.launch!(name.value, path, at?.entry)
          .then(
            () => toast(`Opened ${path} in your default app`),
            (e: unknown) =>
              toast(
                `It didn't open: ${e instanceof Error ? e.message : String(e)}`
              )
          )
          .finally(() => setBusy(false));
      }}
    >
      <External size={14} /> Open on your computer
    </button>
  );
}

/**
 * An image drawn, from the local server: before and after side by side for a modified one, its one side when added or deleted. Each
 * an <img> of the server's bytes, never inlined, so an SVG's script never runs; with its kind, its size and its pixels.
 */
export function ImageFile({
  path,
  from,
  status,
  at,
}: {
  path: string;
  from?: string;
  status?: string;
  at?: { entry: string; side: Side };
}) {
  return (
    <div class="imgfile">
      <ImageSides path={path} from={from} status={status} at={at} />
      <OpenFile path={path} at={at} />
    </div>
  );
}

/** An image's sides alone, as a change's card shows them too (modules/review/ChangeCard.tsx). */
export function ImageSides({
  path,
  from,
  status,
  at,
}: Parameters<typeof ImageFile>[0]) {
  const sides = sidesOf({ path, from, status, at });
  return (
    <div class={`img-sides ${sides.length > 1 ? "two" : ""}`}>
      {sides.map((s, i) => (
        <ImageSide
          key={s.at?.side ?? "disk"}
          {...s}
          onOpen={(img) => {
            const list = at ? picturesIn(at.entry) : [];
            const here = list.findIndex((x) => x.path === path);
            look(
              here === -1 ? [shotOf({ path, from, status, at })] : list,
              Math.max(0, here),
              img,
              i
            );
          }}
        />
      ))}
    </div>
  );
}

/** An image's sides, each where it's read and what it's called. */
function sidesOf({ path, from, status, at }: Parameters<typeof ImageFile>[0]) {
  const sides = imageSides(at && status);
  return sides.map((side) => ({
    path: side === "base" ? (from ?? path) : path,
    at: at && side && { entry: at.entry, side },
    label:
      side &&
      (sides.length > 1
        ? side === "base"
          ? "Before"
          : "After"
        : side === "base"
          ? "Deleted"
          : "Added"),
  }));
}
/** An image as the lightbox shows it. */
const shotOf = (of: Parameters<typeof ImageFile>[0]): Shot => ({
  path: of.path,
  sides: sidesOf(of).map((s) => ({
    src: src.value.image!(name.value, s.path, s.at),
    label: s.label,
  })),
});
/** Every image a change's cards draw, in its files' order. */
const picturesIn = (entry: string) =>
  (reviews.value.get(entry)?.files ?? [])
    .filter((f) => f.binary && imageType(f.path))
    .map((f) =>
      shotOf({
        path: f.path,
        from: f.from,
        status: f.status,
        at: { entry, side: "head" },
      })
    );

function ImageSide({
  path,
  at,
  label,
  onOpen,
}: {
  path: string;
  at?: { entry: string; side: Side };
  label?: string;
  onOpen: (img: HTMLImageElement) => void;
}) {
  // Its size from the file's read: a binary's mark, an SVG's text
  const [text, setText] = useState(() => fileNow(path, at));
  useEffect(() => {
    let live = true;
    setText(fileNow(path, at));
    void readFile(path, at).then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [path, at?.entry, at?.side]);
  const [px, setPx] = useState<[number, number]>();
  const [failed, setFailed] = useState(false);
  const size =
    typeof text === "string"
      ? (binaryOf(text)?.size ?? new TextEncoder().encode(text).length)
      : undefined;
  return (
    <figure class="img-side">
      {label && <figcaption class="img-label">{label}</figcaption>}
      <div class="img-stage">
        {text === null ? (
          <span class="faint">Reading…</span>
        ) : text === undefined ? (
          <span class="faint">Not on this side</span>
        ) : size !== undefined && size > IMAGE_CAP ? (
          <span class="faint">
            Too large to draw here: over {bytes(IMAGE_CAP)}
          </span>
        ) : failed ? (
          <span class="faint">It couldn't be drawn</span>
        ) : (
          <button
            type="button"
            class="img-open"
            aria-label={`Look at ${path}${label ? `, ${label.toLowerCase()},` : ""} large`}
            // The focus stays where it was, so Space goes on checking once it's closed
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => onOpen(e.currentTarget.querySelector("img")!)}
          >
            <img
              src={src.value.image!(name.value, path, at)}
              alt={`${path}${label ? `, ${label.toLowerCase()}` : ""}`}
              class={px ? "in" : ""}
              onLoad={(e) =>
                setPx([
                  e.currentTarget.naturalWidth,
                  e.currentTarget.naturalHeight,
                ])
              }
              onError={() => setFailed(true)}
            />
          </button>
        )}
      </div>
      <div class="img-meta faint">
        {kindOf(path)}
        {size === undefined ? "" : ` · ${bytes(size)}`}
        {px?.[0] ? ` · ${px[0]} × ${px[1]} px` : ""}
      </div>
    </figure>
  );
}

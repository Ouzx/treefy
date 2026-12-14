import type { FileChange, Review } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { hk } from "../../shared/derive";
import { FileTree } from "../../shared/FileTree";
import { Check, X } from "../../shared/icons";
import { stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { tally } from "../../shared/noise";
import { hides, NoiseMenu } from "../../shared/NoiseMenu";
import { plural } from "../../shared/util";
import { marks } from "../../store";

/** The changed files, by folder: each one's lines, how much of it is reviewed, and whether some of it no node explains. */
export function FilesPane({
  review,
  u,
  gen,
  current,
  unexplained = true,
  onPick,
  onClose,
}: {
  review: Review;
  u: Units;
  gen: (path: string) => boolean;
  current?: string;
  /** Whether a file some of which no node explains says so: not in a repo with no tree docs, where none does (Diff). */
  unexplained?: boolean;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const m = marks.value;
  const loose = useMemo(
    () =>
      new Set(
        review.flags.flatMap((f) => (f.kind === "unexplained" ? [f.file] : []))
      ),
    [review]
  );
  const byPath = useMemo(
    () => new Map(review.files.map((f) => [f.path, f])),
    [review]
  );
  const stateIn = (f: FileChange) =>
    stateOf(
      (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).flatMap(
        (i) => u.change.get(hk(f.path, i)) ?? []
      ),
      m
    );
  // The filter hides files as it hides changes, all of a file reviewed for it to hide as reviewed; the file shown stays
  const all = review.files.map((f): [FileChange, boolean] => [
    f,
    stateIn(f) === "done",
  ]);
  const shown = all.filter(
    ([f, done]) => f.path === current || !hides(f, done, gen)
  );
  const paths = useMemo(
    () => shown.map(([f]) => f.path),
    [shown.map(([f]) => f.path).join("\0")]
  );
  return (
    <>
      <div class="phead">
        <div class="pt">
          <div class="t">Files</div>
          <div class="p">{plural(review.files.length, "changed file")}</div>
        </div>
        <div class="r">
          <NoiseMenu
            counts={tally(all, gen)}
            off={all.length - shown.length}
            what="files"
          />
          <button
            type="button"
            class="iconbtn"
            onClick={onClose}
            aria-label="Hide the files"
          >
            <X size={15} />
          </button>
        </div>
      </div>
      <FileTree
        paths={paths}
        current={current}
        onPick={onPick}
        rowClass={(path) =>
          stateIn(byPath.get(path)!) === "done" ? "done" : ""
        }
        side={(path) => {
          const f = byPath.get(path)!;
          const st = stateIn(f);
          const lines = f.hunks.flatMap((h) => h.lines);
          return (
            <>
              {unexplained && loose.has(f.path) && (
                <span class="dot amber" title="Some of it no node explains" />
              )}
              <span class="num cnt">
                <span class="plus">
                  +{lines.filter((l) => l[0] === "+").length}
                </span>{" "}
                <span class="minus">
                  −{lines.filter((l) => l[0] === "-").length}
                </span>
              </span>
              <span
                class={`gst ${f.status}`}
                title={f.from ? `renamed from ${f.from}` : f.status}
              >
                {f.from
                  ? "R"
                  : f.status === "added"
                    ? "A"
                    : f.status === "deleted"
                      ? "D"
                      : "M"}
              </span>
              <span
                class={`fst ${st ?? ""}`}
                title={
                  st === "done"
                    ? "Reviewed"
                    : st === "part"
                      ? "Partly reviewed"
                      : "Not reviewed"
                }
              >
                {st === "done" ? <Check size={10} /> : null}
              </span>
            </>
          );
        }}
      />
    </>
  );
}

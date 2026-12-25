import type { FileChange, Review } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { FileTree } from "../../shared/FileTree";
import { CheckButton } from "../../shared/FlowTree";
import { shareOf, stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { hides } from "../../shared/NoiseMenu";
import { plural } from "../../shared/util";
import { marks } from "../../store";
import { check } from "../review/Review";

/** What git says became of a file, in its letter. */
const LETTER = { added: "A", deleted: "D", modified: "M", renamed: "R" };

/**
 * The changed files by folder, beside their cards: each one's lines, what became of it, and its check, how much of it is reviewed,
 * which a press turns. What the filter hides of the cards it hides here, but for the file picked. A press brings its card up.
 */
export function FilesPane({
  review,
  u,
  titles,
  gen,
  current,
  onPick,
}: {
  review: Review;
  u: Units;
  titles: ReadonlyMap<string, string>;
  gen: (path: string) => boolean;
  current?: string;
  onPick: (path: string) => void;
}) {
  const m = marks.value;
  // What each file's row says that no mark changes: read once a change, as one of thousands is drawn at every check
  const of = useMemo(
    () =>
      new Map(
        review.files.map((f) => {
          const lines = f.hunks.flatMap((h) => h.lines);
          const n = (sign: string) => lines.filter((l) => l[0] === sign).length;
          return [f.path, { f, added: n("+"), removed: n("-") }];
        })
      ),
    [review]
  );
  const stateIn = (path: string) => stateOf(u.files.get(path), m);
  const paths = review.files
    .filter(
      (f: FileChange) =>
        f.path === current || !hides(f, stateIn(f.path) === "done", gen)
    )
    .map((f) => f.path);
  const listed = useMemo(() => paths, [paths.join("\0")]);
  return (
    <FileTree
      title={plural(review.files.length, "file")}
      paths={listed}
      current={current}
      onPick={onPick}
      says={{
        of: u,
        row: (path) =>
          `${stateIn(path) ?? "none"} ${shareOf(u.files.get(path), m)}`,
      }}
      side={(path) => {
        const { f, added, removed } = of.get(path)!;
        const st = stateIn(path);
        const keys = u.files.get(path) ?? [];
        return (
          <>
            <span class="num cnt">
              <span class="plus">+{added}</span>{" "}
              <span class="minus">−{removed}</span>
            </span>
            <span
              class={`gst ${f.status}`}
              title={f.from ? `renamed from ${f.from}` : f.status}
            >
              {f.from ? "R" : LETTER[f.status]}
            </span>
            {st && (
              <CheckButton
                size={14}
                state={st}
                share={shareOf(keys, m)}
                label={`every change in ${path}`}
                // As its card's: all of the file, what's must-read too
                onClick={() =>
                  check(keys, st !== "done", u, titles, "code", true)
                }
              />
            )}
          </>
        );
      }}
    />
  );
}

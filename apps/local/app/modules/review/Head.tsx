import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";

import { Ring } from "../../shared/bits";
import { checkedAll } from "../../shared/first";
import { CheckAll } from "../../shared/icons";
import type { Units } from "../../shared/marks";
import { tip } from "../../shared/Tip";
import { marks } from "../../store";
import type { Entry } from "../../types";
import { Chain } from "../prs/Chain";
import { checkAll } from "./Review";

/**
 * A change's header, the same in Review and in Diff (ADR-159): one low row, never two. What the change is, in the chain of its branches;
 * how many of its files are reviewed, and all of it checked or unchecked at once; then what the page has for its cards.
 */
export function Head({
  review,
  entry,
  says,
  count,
  children,
}: {
  review: Review;
  entry?: Entry;
  /** What the page adds beside the change's name. */
  says?: ComponentChildren;
  count: ComponentChildren;
  children?: ComponentChildren;
}) {
  return (
    <header class="chead">
      <Chain entry={entry} review={review} />
      {says}
      <span class="spacer" />
      {count}
      {children}
    </header>
  );
}

/**
 * How far a change is reviewed, and beside it, in words, all of it checked at once; or, once there's nothing left to check so, all of it
 * unchecked, whatever a filter hides, to start again. Undo takes either back. The same in Review, Diff and the Wizard.
 */
export function Count({
  done,
  total,
  of,
  all = done === total,
  onAll,
}: {
  done: number;
  total: number;
  /** What's counted, for its tooltip. */
  of: string;
  /** Whether nothing is left that Check all may mark. */
  all?: boolean;
  onAll: () => void;
}) {
  return (
    <span class="ccount">
      <span class="progress" {...tip(of)}>
        <Ring done={done} total={total} />
        <span class="num">
          {done}/{total}
        </span>
      </span>
      {total > 0 && (
        <button
          type="button"
          class="btn small ghost ckall"
          {...tip(
            all
              ? "Mark nothing of this change reviewed, to start again"
              : "Mark all of it reviewed, but what's must-read: that waits for its own check"
          )}
          onClick={onAll}
        >
          <CheckAll size={14} />
          {all ? "Uncheck all" : "Check all"}
        </button>
      )}
    </span>
  );
}

/**
 * A change's files as counted, and the marks a page shows, `mine`, checked at once: those its filter lets through, `shown`; or, once
 * they are, every mark of the change unchecked.
 */
export const FileCount = ({
  files,
  done,
  mine,
  shown,
  u,
  titles,
}: {
  files: number;
  done: number;
  mine: readonly string[];
  shown: () => readonly string[];
  u: Units;
  titles: ReadonlyMap<string, string>;
}) => (
  <Count
    done={done}
    total={files}
    of="Files reviewed: a file counts once all of it is"
    all={checkedAll(mine, u.must, marks.value)}
    onAll={() => checkAll(mine, shown(), u, titles)}
  />
);

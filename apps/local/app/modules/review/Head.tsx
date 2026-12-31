import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";

import { Ring } from "../../shared/bits";
import { checkedAll } from "../../shared/first";
import { Alert, CheckAll, History } from "../../shared/icons";
import type { Units } from "../../shared/marks";
import { tip } from "../../shared/Tip";
import { clock, plural } from "../../shared/util";
import { active, marks, reread, stale, toast } from "../../store";
import type { Entry } from "../../types";
import { Chain } from "../prs/Chain";
import { GoneLine } from "./gone";
import { checkAll } from "./Review";
import type { SinceSwitch } from "./since";
import { UnreadLine } from "./Unread";

/** A change on screen that couldn't be read again: since when, quietly, with a way to try again; nothing while it's as it should be. */
export function StaleLine() {
  const id = active.value ?? "";
  const s = stale.value.get(id);
  if (!s?.said) {
    return null;
  }
  const retry = async () => {
    await reread(id);
    const still = stale.value.get(id);
    if (still) {
      toast(`Still can't be read: ${still.why}`);
    }
  };
  return (
    <span class="cstale faint">
      <Alert size={14} />
      <span class="word" {...tip(s.why)}>
        Not read again since {clock(s.since)} ·{" "}
      </span>
      <button type="button" class="linkish" onClick={() => void retry()}>
        Try again
      </button>
    </span>
  );
}

/** A branch with commits on origin that aren't here, which its review can't show: how many, quietly; nothing while it has them all. */
export function MissingLine({ entry }: { entry?: Entry }) {
  const n = entry?.missing;
  return n ? (
    <span
      class="cstale faint"
      {...tip(
        "Your copy of this branch is what's reviewed, and origin's has more: pull them to review them too"
      )}
    >
      <Alert size={14} />
      <span class="word">
        {plural(n, "pushed commit")} {n === 1 ? "isn't" : "aren't"} here
      </span>
    </span>
  ) : null;
}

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
      <StaleLine />
      <MissingLine entry={entry} />
      <GoneLine />
      <UnreadLine review={review} />
      {count}
      {children}
    </header>
  );
}

/**
 * Since your last check, or all of the change: one switch for Review, the Wizard and Diff, there once something you checked has moved
 * (since.ts#useSince). Lit, the pages hold what's new to you alone.
 */
const SinceButton = ({ since }: { since?: SinceSwitch }) =>
  since ? (
    <button
      type="button"
      class={`btn small ghost csince ${since.on ? "on" : ""}`}
      aria-label="Since your last check"
      aria-pressed={since.on}
      {...tip(
        since.on
          ? "What's new to you alone: what moved since you checked it, and what you never did. Press for all of the change"
          : "Only what's new to you: what moved since you checked it, and what you never did",
        "sinceWhole"
      )}
      onClick={since.flip}
    >
      <History size={14} />
      <span class="word">
        Since <span class="wide">your </span>last check
      </span>
    </button>
  ) : null;

/**
 * How far a change is reviewed, and beside it, in words, all of it checked at once; or, once there's nothing left to check so, all of it
 * unchecked, whatever a filter hides, to start again. Undo takes either back. The same in Review, Diff and the Wizard.
 */
export function Count({
  done,
  total,
  of,
  all = done === total,
  since,
  onAll,
}: {
  done: number;
  total: number;
  /** What's counted, for its tooltip. */
  of: string;
  /** Whether nothing is left that Check all may mark. */
  all?: boolean;
  since?: SinceSwitch;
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
      <SinceButton since={since} />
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
  since,
}: {
  files: number;
  done: number;
  mine: readonly string[];
  shown: () => readonly string[];
  u: Units;
  titles: ReadonlyMap<string, string>;
  since?: SinceSwitch;
}) => (
  <Count
    done={done}
    total={files}
    of="Files reviewed: a file counts once all of it is"
    all={checkedAll(mine, u.must, marks.value)}
    since={since}
    onAll={() => checkAll(mine, shown(), u, titles)}
  />
);

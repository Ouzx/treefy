import { computed } from "@preact/signals";
import { revOf } from "@treefy/core";
import type { Review, Seen, Verdict } from "@treefy/core";
import { useEffect } from "preact/hooks";

import { Check, Message } from "../../shared/icons";
import { benched, rowsOf, turnFor } from "../../shared/inbox";
import { tip } from "../../shared/Tip";
import {
  changeReview,
  go,
  loadReview,
  name,
  notes,
  project,
  reviewed,
  reviews,
  route,
  sessionOpen,
  toast,
} from "../../store";
import { graph } from "../prs/Prs";
import { nextKind } from "../session/Session";

/** What you said of each change, and when you last looked at it, by entry: a part of your review of each (`reviewed`). */
export const verdicts = computed<Readonly<Record<string, Verdict>>>(() =>
  Object.fromEntries(
    Object.entries(reviewed.value).flatMap(([e, r]) =>
      r.verdict ? [[e, r.verdict]] : []
    )
  )
);
export const seen = computed<Readonly<Record<string, Seen>>>(() =>
  Object.fromEntries(
    Object.entries(reviewed.value).flatMap(([e, r]) =>
      r.seen ? [[e, r.seen]] : []
    )
  )
);

/** A change's state and whose turn it is now: no one's for a commit already in the integration branch. */
export const turnIn = (entry: string, r: Review) =>
  turnFor(
    project.value?.entries.find((e) => e.id === entry),
    {
      rev: revOf(r),
      notes: notes.value.filter((n) => n.entry === entry),
      seen: seen.value[entry],
      verdict: verdicts.value[entry],
    }
  );

/** Says a change is approved at its revision, or takes it back; or asks for changes, a must-fix to write in the session. */
export function judge(
  entry: string,
  r: Review,
  kind: Verdict["kind"] | undefined
) {
  changeReview(
    {
      verdict: kind
        ? { kind, rev: revOf(r), at: new Date().toISOString() }
        : null,
    },
    entry
  );
  if (kind === "changes") {
    nextKind.value = "must-fix";
    sessionOpen.value = true;
  }
  toast(
    kind === "approved"
      ? "Approved: nothing waits on the agent; [[approve]] takes it back"
      : kind === "changes"
        ? "Changes requested: write each must-fix in the session"
        : "Verdict taken back"
  );
}

/**
 * R or Shift and R on a change, its bar's buttons too, in Review and in Diff: approved at its revision, or taken back when it is at
 * this one; changes requested, or taken back. Kept by the change's entry, so a verdict given in either tab is the other's.
 */
export function judgeKey(k: "approve" | "changes", entry: string, r: Review) {
  const v = verdicts.value[entry];
  judge(
    entry,
    r,
    k === "approve"
      ? v?.kind === "approved" && v.rev === revOf(r)
        ? undefined
        : "approved"
      : v?.kind === "changes"
        ? undefined
        : "changes"
  );
}

/** Remembers that you looked at a change now, at its revision: what changes after this is new to you. Done as you leave it. */
export function useLooked(entry: string, r: Review | undefined) {
  useEffect(() => {
    if (!r) {
      return;
    }
    // Left as another project opens: that one has no say in this entry
    const of = name.value;
    const look = () =>
      name.value === of &&
      changeReview(
        { seen: { rev: revOf(r), at: new Date().toISOString() } },
        entry
      );
    const hide = () => document.visibilityState === "hidden" && look();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      look();
    };
  }, [entry, r]);
}

/**
 * Opens the next branch or worktree whose turn is yours, after the one open, each review read first if it wasn't; else says none is.
 * A branch that is no longer anyone's turn is skipped where the inbox leaves it out (benched).
 */
export async function nextYours() {
  const entries = project.value?.entries ?? [];
  const prs = graph.value?.at === name.value ? graph.value.g.prs : [];
  const rows = new Map(
    rowsOf(entries, prs).flatMap((r) => (r.entry ? [[r.entry.id, r]] : []))
  );
  const list = entries.filter(
    (e) =>
      e.target.kind !== "commit" &&
      !benched({
        stale: e.stale,
        pr: rows.get(e.id)?.pr,
        dirty: rows.get(e.id)?.dirty,
      })
  );
  await Promise.all(list.map((e) => loadReview(e.id).catch(() => undefined)));
  const at = list.findIndex((e) => e.id === route.value.entry);
  const mine = [...list.slice(at + 1), ...list.slice(0, Math.max(0, at))].find(
    (e) => {
      const r = reviews.value.get(e.id);
      return r && turnIn(e.id, r).turn === "yours";
    }
  );
  if (!mine) {
    return toast("No other change waits on you");
  }
  go({ view: "review", entry: mine.id });
  toast(
    `Your turn: ${mine.label}, ${turnIn(mine.id, reviews.value.get(mine.id)!).why}`
  );
}

const WORDS = { yours: "Your turn", agent: "Agent's turn", done: "Done" };

/**
 * A change's state and turn as a pill, colored by its state: changes requested red, approved green, else by whose turn it is, yours
 * blue and the agent's amber. It says the state, then whose turn and why; small, whose turn alone. It pops as it changes.
 */
export function TurnPill({
  entry,
  r,
  small,
}: {
  entry: string;
  r: Review;
  small?: boolean;
}) {
  const t = turnIn(entry, r);
  const state =
    t.state === "approved"
      ? "Approved"
      : t.state === "changes"
        ? "Changes requested"
        : undefined;
  const turn = t.state === "approved" ? "Approved" : WORDS[t.turn];
  return (
    <span
      class={`turn ${t.turn} ${t.state ?? ""} ${small ? "small" : ""}`}
      title={`${state ? `${state}. ` : ""}${WORDS[t.turn]}: ${t.why}`}
      key={`${t.state}${t.turn}`}
    >
      {t.state === "approved" ? <Check size={11} /> : <span class="tdot" />}
      {small ? turn : (state ?? turn)}
      {!small && t.state !== "approved" && (
        <span class="twhy">
          {state ? `${WORDS[t.turn].toLowerCase()}: ${t.why}` : t.why}
        </span>
      )}
    </span>
  );
}

/** The review's verdict: its turn, and Approve and Request changes, each with its key, each pressed again to take it back. */
export function VerdictBar({ entry, r }: { entry: string; r: Review }) {
  const v = verdicts.value[entry];
  const approved = v?.kind === "approved" && v.rev === revOf(r);
  return (
    <span class="verdict">
      <TurnPill entry={entry} r={r} />
      <button
        type="button"
        class={`btn small vbtn ok ${approved ? "on" : ""}`}
        aria-pressed={approved}
        {...tip(
          approved ? "Approved: press to take it back" : "Approve this change",
          "approve"
        )}
        onClick={() => judgeKey("approve", entry, r)}
      >
        <Check size={13} /> {approved ? "Approved" : "Approve"}
      </button>
      <button
        type="button"
        class={`btn small vbtn ask ${v?.kind === "changes" ? "on" : ""}`}
        aria-pressed={v?.kind === "changes"}
        {...tip(
          v?.kind === "changes"
            ? "Changes requested: press to take it back"
            : "Request changes: write each must-fix in the session",
          "changes"
        )}
        onClick={() => judgeKey("changes", entry, r)}
      >
        <Message size={13} />{" "}
        {v?.kind === "changes" ? "Changes requested" : "Request changes"}
      </button>
    </span>
  );
}

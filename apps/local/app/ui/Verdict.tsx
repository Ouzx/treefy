import { effect, signal } from "@preact/signals";
import type { Review } from "@treefy/core";
import { useEffect } from "preact/hooks";

import { revOf, turnOf } from "../lib/turns";
import type { Seen, Verdict } from "../lib/turns";
import { store as kept } from "../lib/util";
import {
  go,
  loadReview,
  name,
  notes,
  project,
  reviews,
  route,
  sessionOpen,
  toast,
} from "../store";
import { Check, Message } from "./icons";
import { nextKind } from "./Session";

/** What you said of each change, and when you last looked at it, by entry, kept in this browser for each project. */
export const verdicts = signal<Readonly<Record<string, Verdict>>>({});
export const seen = signal<Readonly<Record<string, Seen>>>({});
let of = "";
effect(() => {
  if (name.value === of) {
    return;
  }
  of = name.value;
  verdicts.value = kept.get(`treefy:verdicts:${of}`, {});
  seen.value = kept.get(`treefy:seen-at:${of}`, {});
});
const keep = (which: "verdicts" | "seen-at", v: object) =>
  kept.set(`treefy:${which}:${name.value}`, v);

/** A change's state and whose turn it is now. */
export const turnIn = (entry: string, r: Review) =>
  turnOf({
    rev: revOf(r),
    notes: notes.value.filter((n) => n.entry === entry),
    seen: seen.value[entry],
    verdict: verdicts.value[entry],
  });

/** Says a change is approved at its revision, or takes it back; or asks for changes, a must-fix to write in the session. */
export function judge(
  entry: string,
  r: Review,
  kind: Verdict["kind"] | undefined
) {
  const { [entry]: _, ...rest } = verdicts.value;
  verdicts.value = kind
    ? {
        ...rest,
        [entry]: { kind, rev: revOf(r), at: new Date().toISOString() },
      }
    : rest;
  keep("verdicts", verdicts.value);
  if (kind === "changes") {
    nextKind.value = "must-fix";
    sessionOpen.value = true;
  }
  toast(
    kind === "approved"
      ? "Approved: nothing waits on the agent (r a to take it back)"
      : kind === "changes"
        ? "Changes requested: write each must-fix in the session"
        : "Verdict taken back"
  );
}

/** Remembers that you looked at a change now, at its revision: what changes after this is new to you. Done as you leave it. */
export function useLooked(entry: string, r: Review | undefined) {
  useEffect(() => {
    if (!r) {
      return;
    }
    const look = () => {
      seen.value = {
        ...seen.value,
        [entry]: { rev: revOf(r), at: new Date().toISOString() },
      };
      keep("seen-at", seen.value);
    };
    const hide = () => document.visibilityState === "hidden" && look();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      look();
    };
  }, [entry, r]);
}

/** Opens the next branch or worktree whose turn is yours, after the one open, each review read first if it wasn't; else says none is. */
export async function nextYours() {
  const list = (project.value?.entries ?? []).filter(
    (e) => e.target.kind !== "commit"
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

/** The review's verdict: its turn, and Approve and Request changes (r a, r n), each pressed again to take it back. */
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
        title={
          approved
            ? "Approved: press to take it back (r a)"
            : "Approve this change (r a)"
        }
        onClick={() => judge(entry, r, approved ? undefined : "approved")}
      >
        <Check size={13} /> {approved ? "Approved" : "Approve"}
      </button>
      <button
        type="button"
        class={`btn small vbtn ask ${v?.kind === "changes" ? "on" : ""}`}
        aria-pressed={v?.kind === "changes"}
        title={
          v?.kind === "changes"
            ? "Changes requested: press to take it back (r n)"
            : "Request changes: write each must-fix in the session (r n)"
        }
        onClick={() =>
          judge(entry, r, v?.kind === "changes" ? undefined : "changes")
        }
      >
        <Message size={13} />{" "}
        {v?.kind === "changes" ? "Changes requested" : "Request changes"}
      </button>
    </span>
  );
}

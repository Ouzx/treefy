import type { Review } from "@treefy/core";
import { useEffect, useState } from "preact/hooks";

import { CALL_WORDS, CallMark, DOUBT } from "../../shared/calls";
import { docView, hk } from "../../shared/derive";
import { codeCalls, readFirst } from "../../shared/first";
import type { First } from "../../shared/first";
import { Message } from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { where } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { covered } from "../../shared/Modal";
import { flash } from "../../shared/scroll";
import { Keys, tip } from "../../shared/Tip";
import {
  askAgent,
  go,
  here,
  marks,
  patch,
  prereviews,
  settings,
  toast,
} from "../../store";
import { doubtsOf, hunkIn, LOOSE, short } from "./Review";

const PRE_ASK =
  "Have a fresh agent, one that didn't write this change, pre-review it as the treefy skill says: it reads the change and writes `treefy prereview --write <prereview.md>`, each step's title headed ✓ (skim it), ? (look at it) or ✗ (wrong), with `at:` or `code:` naming its place and why.";
/** Asks your agent for a pre-review, as a note in the review session. */
export const askPrereview = () =>
  void askAgent(PRE_ASK).catch((e: unknown) =>
    toast(`The ask wasn't saved: ${e instanceof Error ? e.message : String(e)}`)
  );

/** Opens a change in the flows: under the first node that explains it, else with the code no node explains. */
function openChange(r: Review, file: string, hunk: number) {
  const l = r.links.find((x) => x.file === file && x.hunk === hunk);
  patch({ mode: "split", doc: l?.doc ?? LOOSE, node: l?.node, file, hunk });
  // What it went to glows a moment, once drawn
  setTimeout(() => {
    flash(hunkIn(document, hk(file, hunk)));
  }, 80);
}

/** Opens what a read-first item points at: a node, a change, or code the change left alone, in Files. */
function openFirst(x: First, r: Review, entry: string) {
  if (x.kind === "doubt") {
    return openChange(r, x.d.file, x.d.hunk);
  }
  if (x.kind === "must") {
    return openChange(r, x.file, x.hunk);
  }
  const at = x.step.at;
  if (at.doc) {
    return patch({
      mode: "split",
      doc: at.doc,
      node: at.node === undefined ? undefined : nodeId(r, at.doc, at.node),
      file: undefined,
      hunk: undefined,
    });
  }
  for (const f of r.files) {
    for (const [i, h] of f.hunks.entries()) {
      if (codeCalls({ ...EMPTY, steps: [x.step] }, f.path, [h]).length) {
        return openChange(r, f.path, i);
      }
    }
  }
  go({
    view: "files",
    file: at.file,
    line: at.lines?.[0],
    symbol: at.symbol,
    entry,
    side: "head",
  });
}
const EMPTY = { entry: "", title: "", steps: [], written: "" };
/** What a read-first item is, kept as the list changes. */
const firstKey = (x: First) =>
  x.kind === "doubt"
    ? `d:${x.d.doubt.id}`
    : x.kind === "must"
      ? x.mark
      : `${x.kind}:${x.step.title}:${JSON.stringify(x.step.at)}`;
/** A node's id in a doc of the review, by its label. */
const nodeId = (r: Review, doc: string, label: string) => {
  const d = r.docs.find((x) => x.path === doc);
  const v = d && docView(r, d);
  return v
    ? ([...v.m.names].find(([, n]) => n === label)?.[0] ?? undefined)
    : undefined;
};

/**
 * Read first: one line of what to read before the rest, in order: the pre-review's ✗ calls, its ? calls, the agent's doubts, the
 * must-read changes not yet checked; each opens what it points at, and N goes to the next. Nothing when there's nothing; the row only
 * with its setting on, off at first, while N and the box's Read first go on either way (ADR-116).
 */
export function ReadFirst({
  review,
  u,
  id,
}: {
  review: Review;
  u: Units;
  id: string;
}) {
  const pre = prereviews.value.get(id);
  const list = readFirst(
    pre,
    doubtsOf(review),
    review.files,
    u.must,
    marks.value
  );
  // The one opened last, by what it is and where it was: one checked since leaves the list, and the next takes its place
  const [last, setLast] = useState({ key: "", k: -1 });
  const open = (k: number) => {
    const x = list[k];
    if (x) {
      setLast({ key: firstKey(x), k });
      openFirst(x, review, id);
    }
  };
  const at = list.findIndex((x) => firstKey(x) === last.key);
  useEffect(() => {
    here.first = list.length
      ? () =>
          open(
            at === -1
              ? Math.max(0, last.k) % list.length
              : (at + 1) % list.length
          )
      : undefined;
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered() || !which(e, ["readFirst"])) {
        return;
      }
      e.preventDefault();
      here.first?.();
    };
    document.addEventListener("keydown", keys);
    return () => {
      here.first = undefined;
      document.removeEventListener("keydown", keys);
    };
  });
  if (!(list.length && settings.value.readFirst)) {
    return null;
  }
  const byName = (p: string) => p.split("/").pop() ?? p;
  return (
    <div class="rfirst" role="navigation" aria-label="Read first">
      <span
        class="rfh"
        {...tip("Read these before the rest; the next one", "readFirst")}
      >
        Read first <Keys k="readFirst" />
      </span>
      <div class="rfl">
        {list.map((x, k) => {
          const f =
            x.kind === "must"
              ? review.files.find((y) => y.path === x.file)
              : undefined;
          return (
            <button
              type="button"
              key={firstKey(x)}
              class={`rfi ${k === at ? "on" : ""}`}
              onClick={() => open(k)}
              title={
                x.kind === "doubt"
                  ? `Your agent's doubt: ${x.d.doubt.why}`
                  : x.kind === "must"
                    ? "A must-read change not checked yet"
                    : `Your agent's call: ${CALL_WORDS[x.kind][0]}. ${x.step.text}`
              }
            >
              {x.kind === "doubt" ? (
                <>
                  <CallMark call={DOUBT} />
                  {byName(x.d.file)}:{x.d.lines[0]}
                  {x.d.lines[1] === x.d.lines[0] ? "" : `–${x.d.lines[1]}`}
                </>
              ) : x.kind === "must" ? (
                <>
                  <span class="rfk rfk-m">must read</span>
                  {byName(x.file)} ·{" "}
                  {f ? where(f.hunks[x.hunk], f).toLowerCase() : ""}
                </>
              ) : (
                <>
                  <CallMark call={x.kind} />
                  {short(x.step.title)}
                </>
              )}
            </button>
          );
        })}
      </div>
      {pre === null && (
        <button
          type="button"
          class="btn small ghost"
          onClick={askPrereview}
          {...tip(
            "Add a note asking your agent for a fresh agent's ✓ ? ✗ on each place"
          )}
        >
          <Message size={13} /> Ask for a pre-review
        </button>
      )}
    </div>
  );
}

import type { FileChange, Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { body } from "../../shared/derive";
import { X } from "../../shared/icons";
import { hit, inField } from "../../shared/keys";
import { useLayer } from "../../shared/Modal";
import { plural } from "../../shared/util";
import { marked, name, revNow, route, src } from "../../store";

/** The commit a revision of one repo is at, whatever it's compared with (core's marks.ts#revOf). */
const headOf = (rev = "") => rev.split("@")[0]!;

/** The commits of a branch you marked at, oldest first, each with when you last marked at it, the one on screen apart. */
function roundsOf(now: string) {
  const at = new Map<string, string>();
  for (const m of Object.values(marked.value)) {
    const head = headOf(m.rev);
    if (
      head &&
      head !== now &&
      !m.rev.includes(",") &&
      (at.get(head) ?? "") < m.at
    ) {
      at.set(head, m.at);
    }
  }
  return [...at].sort(([, a], [, b]) => a.localeCompare(b));
}

/**
 * The rounds of a branch you reviewed (R1): Shift and C diffs your last round, the revision you last marked at, with now, pressed
 * again the round before it, and on round; what came only with the base, as a rebase brings it, is gray. No chips: Review's header
 * holds the change and its progress alone (ADR-116).
 */
export function Rounds({ review }: { review: Review }) {
  const now = headOf(revNow.value);
  // Of a branch in the repo open alone: only its own heads are diffed here (review.routes.ts)
  const [at, more] = review.repos;
  const rounds = at?.path === "" && !more ? roundsOf(now) : [];
  const [pair, setPair] = useState<[string, string] | undefined>();
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (
        inField(e) ||
        !hit(e, "rounds") ||
        !rounds.length ||
        review.target.kind !== "branch" ||
        !src.value.interdiff
      ) {
        return;
      }
      e.preventDefault();
      const i = rounds.findIndex(([rev]) => rev === pair?.[0]);
      const [rev] = rounds[(i <= 0 ? rounds.length : i) - 1]!;
      setPair([rev, now]);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  return pair ? (
    <Interdiff from={pair[0]} to={pair[1]} onClose={() => setPair(undefined)} />
  ) : null;
}

/** What changed in a branch's files from one of its heads to another, in a sheet: the lines that came with the base gray. */
function Interdiff({
  from,
  to,
  onClose,
}: {
  from: string;
  to: string;
  onClose: () => void;
}) {
  const [got, setGot] = useState<
    { files: FileChange[]; base: string[] } | string | undefined
  >();
  useEffect(() => {
    let live = true;
    setGot(undefined);
    src.value.interdiff!(name.value, route.value.entry ?? "", from, to).then(
      (d) => live && setGot(d),
      (e: unknown) => live && setGot(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [from, to]);
  useLayer(true, onClose);
  const base = useMemo(
    () => new Set(typeof got === "object" ? got.base : []),
    [got]
  );
  return (
    <div
      class="sheet interdiff"
      role="dialog"
      aria-label="What changed between two rounds"
    >
      <div class="mh">
        <h2>
          <span class="mono">{from.slice(0, 7)}</span> →{" "}
          <span class="mono">
            {to === headOf(revNow.value) ? "now" : to.slice(0, 7)}
          </span>
        </h2>
        <span class="spacer" />
        <button
          type="button"
          class="iconbtn"
          onClick={onClose}
          aria-label="Close"
        >
          <X />
        </button>
      </div>
      <div class="sbody">
        {got === undefined ? (
          <div class="faint">Reading the two rounds…</div>
        ) : typeof got === "string" ? (
          <div class="faint">{got}</div>
        ) : got.files.length ? (
          <>
            <div class="faint">
              {plural(got.files.length, "file")} changed between the rounds
              {base.size
                ? "; gray lines came with the base, as a rebase brings them"
                : ""}
              .
            </div>
            {got.files.map((f) => (
              <div class="chg open" key={f.path}>
                <div class="ch">
                  <span class="fp">{f.path}</span>
                </div>
                <div class="lines">
                  {f.hunks.flatMap((h, i) =>
                    body(h.lines).map((l, k) => (
                      <div
                        key={`${i}:${k}`}
                        class={`cl ${l[0] === "+" ? "add" : l[0] === "-" ? "del" : ""} ${l[0] !== " " && base.has(l.slice(1)) ? "sbase" : ""}`}
                      >
                        <span class="ln" />
                        <span class="ln" />
                        <span class="mk">
                          {l[0] === "-" ? "−" : l[0] === "+" ? "+" : ""}
                        </span>
                        <span class="src">{l.slice(1)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </>
        ) : (
          <div class="faint">
            Nothing in this branch's files changed between them.
          </div>
        )}
      </div>
    </div>
  );
}

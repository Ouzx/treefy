import { computed, effect, signal } from "@preact/signals";
import { lastReviewed, revOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { docView } from "../../shared/derive";
import { Alert, X } from "../../shared/icons";
import { units } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { useLayer } from "../../shared/Modal";
import { plural } from "../../shared/util";
import {
  active,
  changeReview,
  failed,
  marked,
  marks,
  name,
  readFile,
  route,
} from "../../store";
import type { Marked } from "../../types";

/** Something you checked that its change no longer holds: its mark, what that remembers, and where it was. */
export interface Gone {
  key: string;
  m: Marked;
  path: string;
  /** The node whose words it was. */
  node?: string;
}

/** The path a mark names, and its node's name for one of words. */
function placeIn(key: string) {
  const rest = key.slice(2);
  const [, path = rest, node] = key.startsWith("n:")
    ? (/^(.*?)#(.*):[^:]*$/s.exec(rest) ?? [])
    : (/^(.*?):[^:]+(?::\d+)*(?::[+-]x)?$/s.exec(rest) ?? []);
  return { path, ...(node && { node }) };
}

/** A mark that remembers the lines it was of. */
type Lined = Marked & { lines: string[] };

const isChange = (l: string) =>
  (l[0] === "+" || l[0] === "-") && l.slice(1).trim() !== "";

/**
 * What you checked that the change holds no more, in no form: not a hunk or a node that moved since, which is there to read as it is now,
 * nor an earlier version of one that is, nor lines another hunk has taken in. `had` is what's marked now, `of` what each mark remembers.
 */
export function goneIn(
  r: Review,
  u: Units,
  had: ReadonlySet<string>,
  of: Readonly<Record<string, Marked>>
): Gone[] {
  const live = new Set(u.all);
  const all = Object.entries(of).flatMap(([key, m]): Gone[] =>
    m.gone || live.has(key) || !had.has(key) || key.startsWith("n:#")
      ? []
      : [{ key, m, ...placeIn(key) }]
  );
  if (!all.length) {
    return [];
  }
  const names = new Map(
    r.files.flatMap((f) => (f.from ? [[f.from, f.path]] : []))
  );
  const now = Map.groupBy(u.lines.entries(), ([, x]) => x.file);
  const said = new Set(
    [...u.words.keys()].map((k) => k.slice(0, k.lastIndexOf(":")))
  );
  const out: Gone[] = [];
  for (const [path, its] of Map.groupBy(
    all,
    (g) => names.get(g.path) ?? g.path
  )) {
    // By what each mark remembers, itself: lastReviewed compares two once, however many checks ask again
    const pool = new Map(
      its.flatMap(({ node, m }, i) =>
        node === undefined && m.lines ? [[m as Lined, its[i]!] as const] : []
      )
    );
    /** Lets go of the versions some lines had before `at`, one from the other. */
    const follow = (lines: readonly string[], at: string) => {
      const before = pool.size
        ? lastReviewed(
            lines,
            [...pool.keys()].filter((x) => x.at < at)
          )
        : undefined;
      if (before) {
        pool.delete(before);
        follow(before.lines, before.at);
      }
    };
    const hunks = now.get(path) ?? [];
    for (const [k, { lines }] of hunks) {
      follow(lines, (had.has(k) && of[k]?.at) || "~");
    }
    const held = new Set(hunks.flatMap(([, { lines }]) => lines));
    for (const [x, g] of [...pool].toSorted(([a], [b]) =>
      b.at.localeCompare(a.at)
    )) {
      if (pool.has(x)) {
        follow(x.lines, x.at);
        if (!x.lines.filter(isChange).every((l) => held.has(l))) {
          out.push(g);
        }
      }
    }
    // A file with no lines to show, as a rename: gone once the change leaves the file alone
    if (!u.files.has(path)) {
      out.push(
        ...its.filter((g) => g.node === undefined && !g.m.lines).slice(-1)
      );
    }
    const words = Map.groupBy(
      its.filter((g) => g.node !== undefined && g.m.lines),
      (g) => g.key.slice(0, g.key.lastIndexOf(":"))
    );
    for (const [at, versions] of words) {
      if (!said.has(at)) {
        out.push(versions.reduce((a, b) => (b.m.at > a.m.at ? b : a)));
      }
    }
  }
  return out;
}

/** The commits a revision is compared with (core's marks.ts#revOf); none for a worktree's, which is a hash. */
const basesIn = (rev: string) => rev.split(",").map((x) => x.split("@")[1]);
/**
 * Whether what's gone from a change may be in its base by now, as a parent's part is once that is merged, or an uncommitted one once it's
 * committed: then it's still in the file, and nobody took it out.
 */
const mayStay = (rev: string, now: string) => {
  const had = new Set(basesIn(rev));
  return basesIn(now).some((b) => !b || !had.has(b));
};
/** Words with Markdown's own signs left out, as a check remembers them drawn or escaped, and the file has them as written. */
const plain = (text: string) => text.replaceAll(/[`*\\]/g, "");
/** The runs of lines a hunk adds, or takes out. */
function runs(lines: readonly string[], sign: "+" | "-") {
  const out: string[][] = [];
  lines.forEach((l, i) => {
    if (l[0] === sign) {
      if (lines[i - 1]?.[0] !== sign) {
        out.push([]);
      }
      out.at(-1)!.push(l.slice(1));
    }
  });
  return out;
}
/**
 * Whether a file, by its text, is still as what you checked left it: each of a node's lines there; a hunk's added ones, each run of
 * them in a row, whatever became of the lines around; for one that only took lines out, those not there again.
 */
export function holds(text: string | undefined, { m, node }: Gone) {
  const lines = m.lines ?? [];
  if (node !== undefined) {
    const said = text === undefined ? undefined : plain(text);
    return lines.every((l) => said?.includes(plain(l).trim()));
  }
  const has = (run: string[]) =>
    text !== undefined && `\n${text}\n`.includes(`\n${run.join("\n")}\n`);
  const added = runs(lines, "+");
  return added.length ? added.every(has) : !runs(lines, "-").some(has);
}

/** What of it was looked for in its file, by its mark at a revision, and whether it's there. */
const looked = signal<ReadonlyMap<string, boolean>>(new Map());
const lookedAt = (rev: string, g: Pick<Gone, "key">) =>
  `${name.value} ${active.value} ${rev} ${g.key}`;

const reading = new Map<string, Promise<string | undefined>>();

/**
 * Of what the change at `rev` holds no more, what was taken out: where its base may have taken it in, its file is read to tell, and
 * nothing is said till that's known.
 */
export const takenOut = (entry: string, rev: string, all: readonly Gone[]) =>
  all.filter((g) => {
    if (!mayStay(g.m.rev, rev)) {
      return true;
    }
    // With no lines to look for, as a rename's or an image's, nothing tells that it was taken out
    if (!g.m.lines) {
      return false;
    }
    const key = lookedAt(rev, g);
    const there = looked.value.get(key);
    if (there === undefined) {
      const at = { entry, side: "head" } as const;
      const file = lookedAt(rev, { key: g.path });
      // As it is at this revision, never as read a moment before it; many marks of one file ask once
      const read = reading.get(file) ?? readFile(g.path, at, true);
      reading.set(file, read);
      void read.then((text) => {
        reading.delete(file);
        // One that couldn't be read says nothing, and is asked for again
        if (text !== undefined || !failed(g.path, at)) {
          looked.value = new Map(looked.peek()).set(key, holds(text, g));
        }
      });
    }
    return there === false;
  });

/** What you checked in the change on screen that's gone from it, and you haven't been shown. */
const gone = signal<{ entry: string; rev: string; all: readonly Gone[] }>({
  entry: "",
  rev: "",
  all: [],
});
/** Those of a change at a revision. */
export const goneFrom = (entry: string, r: Review) =>
  gone.value.entry === entry && gone.value.rev === revOf(r)
    ? gone.value.all
    : [];
/** You know of these: said no more, and each is as checked as it was, at the time it was, should the change hold it again. */
export function known(entry: string, all: readonly Gone[]) {
  if (all.length) {
    changeReview(
      {
        mark: Object.fromEntries(
          all.map(({ key, m }) => [key, { ...m, gone: true as const }])
        ),
      },
      entry
    );
  }
}

/** Keeps up what's gone from the change on screen (`whole`, whatever commits of it are picked), once your marks are read. */
export function useGone(
  entry: string,
  u: Units,
  whole: Review | undefined,
  ready: boolean
) {
  const picked = !!route.value.commits;
  const all = useMemo(
    () =>
      computed(() =>
        picked && whole
          ? units(
              whole,
              whole.docs.map((d) => docView(whole, d))
            )
          : u
      ),
    [picked, u, whole]
  );
  useEffect(() => {
    if (!whole || !ready) {
      return;
    }
    const rev = revOf(whole);
    return effect(() => {
      const [had, of] = [marks.value, marked.value];
      const found = takenOut(entry, rev, goneIn(whole, all.value, had, of));
      const was = gone.peek();
      if (
        was.entry !== entry ||
        was.rev !== rev ||
        found.map((g) => g.key).join("\n") !==
          was.all.map((g) => g.key).join("\n")
      ) {
        gone.value = { entry, rev, all: found };
      }
    });
  }, [entry, all, whole, ready]);
}

/** How many of what you checked are gone, in words. */
export const goneSaid = (n: number) =>
  `${plural(n, "change")} you checked ${n === 1 ? "is" : "are"} gone`;

/** In a change's header, quietly: what you checked that's gone from it since, a press away; nothing once you've seen it. */
export function GoneLine() {
  const id = active.value ?? "";
  const { entry, all } = gone.value;
  const [open, setOpen] = useState<readonly Gone[]>();
  const n = entry === id ? all.length : 0;
  return (
    <>
      {n > 0 && (
        <span class="cstale faint">
          <Alert size={14} />
          <span class="word">{goneSaid(n)} · </span>
          <button
            type="button"
            class="linkish"
            aria-label={`Show what's gone: ${goneSaid(n)}`}
            onClick={() => {
              setOpen(all);
              known(id, all);
            }}
          >
            Show
          </button>
        </span>
      )}
      {open && <GoneSheet all={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function GoneSheet({
  all,
  onClose,
}: {
  all: readonly Gone[];
  onClose: () => void;
}) {
  useLayer(true, onClose);
  return (
    <div
      class="sheet interdiff"
      role="dialog"
      aria-label="Gone since you checked it"
    >
      <div class="mh">
        <h2>Gone since you checked it</h2>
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
        <div class="faint">
          You checked this, and the change no longer has it. The lines are as
          you read them.
        </div>
        {all.map((g) => (
          <div class="chg open" key={g.key}>
            <div class="ch">
              <span class="fp">
                {g.path}
                {g.node && ` › ${g.node}`}
              </span>
            </div>
            <PlainLines
              lines={(g.m.lines ?? []).flatMap((l) =>
                g.node === undefined ? (l[0] === "\\" ? [] : [l]) : [` ${l}`]
              )}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Lines of a diff with no numbers and no colors of their language, as in a sheet: those at the places `quiet` names are gray. */
export const PlainLines = ({
  lines,
  quiet,
}: {
  lines: readonly string[];
  quiet?: readonly number[];
}) => (
  <div class="lines">
    {lines.map((l, i) => (
      <div
        key={i}
        class={`cl ${l[0] === "+" ? "add" : l[0] === "-" ? "del" : ""} ${quiet?.includes(i) ? "sbase" : ""}`}
      >
        <span class="ln" />
        <span class="ln" />
        <span class="mk">{l[0] === "-" ? "−" : l[0] === "+" ? "+" : ""}</span>
        <span class="src">{l.slice(1)}</span>
      </div>
    ))}
  </div>
);

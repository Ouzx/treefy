import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
} from "node:fs";

import { dayAt } from "../app/modules/time/words";
import { sumOf } from "../app/shared/stretches";
import type { Span } from "../app/shared/stretches";
import type { Timed, TimedDay } from "../app/types";
import { got, locked, put } from "./notes";
import { yours } from "./yours";

// The time spent reading each change (ADR-162), a file a day in treefy's data folder, on this computer alone. It holds names, so the
// recorder's record (modules/record/record.ts), which holds none, never meets it

type Change = Omit<Timed, "ms">;
/** A day's file: the changes read, and each stretch by the change it was on, no two over each other. */
interface Kept {
  changes: Change[];
  spans: [from: number, to: number, change: number][];
}
const HOUR = 3_600_000;

const file = (day: string) => yours("time", `${day}.json`);
/** A day as its file has it; undefined for one that can't be read, as a disk that failed leaves it, which costs no other day. */
const read = (day: string): Kept | undefined => {
  try {
    return got(file(day)) ?? { changes: [], spans: [] };
  } catch {
    return undefined;
  }
};

/** The day a moment is in, here: 2026-12-25. */
export const dayOf = (ms: number) => dayAt(new Date(ms));
const midnightAfter = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

/** What of a stretch no other covers. */
const free = (span: Span, taken: readonly Span[]): Span[] =>
  taken.reduce<Span[]>(
    (left, [a, b]) =>
      left.flatMap(([from, to]) =>
        b <= from || a >= to
          ? [[from, to] as const]
          : [
              ...(from < a ? [[from, a] as const] : []),
              ...(b < to ? [[b, to] as const] : []),
            ]
      ),
    [span]
  );

/** Adds stretches spent on a change to their days; a moment another stretch has already isn't counted again. */
export function addTime(
  change: Change,
  spans: readonly Span[],
  now = Date.now()
) {
  for (const [from, to] of spans) {
    // A minute's grace: two clocks, the page's and this one, are read a moment apart
    if (!(from < to && to <= now + 60_000 && to - from <= 24 * HOUR)) {
      throw new Error("a stretch begins before it ends, and has been");
    }
  }
  const byDay = Map.groupBy(
    spans.flatMap(([from, to]) => {
      const next = midnightAfter(from);
      return to > next
        ? [[from, next] as const, [next, to] as const]
        : [[from, to] as const];
    }),
    ([from]) => dayOf(from)
  );
  mkdirSync(yours("time"), { recursive: true, mode: 0o700 });
  for (const [day, own] of byDay) {
    // Under its lock, as another treefy app counts too
    locked(file(day), () => {
      let kept = read(day);
      if (!kept) {
        // Put aside as it is, to mend; the day goes on in a new one
        renameSync(file(day), `${file(day)}.broken`);
        kept = { changes: [], spans: [] };
      }
      const { changes, spans: taken } = kept;
      const had = changes.findIndex(
        (c) => c.top === change.top && c.entry === change.entry
      );
      const at = had === -1 ? changes.length : had;
      changes[at] = change;
      for (const span of own) {
        for (const [from, to] of free(
          span,
          taken.map(([a, b]) => [a, b] as const)
        )) {
          // On from the last, one stretch
          const on = taken.find((x) => x[1] === from && x[2] === at);
          if (on) {
            on[1] = to;
          } else {
            taken.push([from, to, at]);
          }
        }
      }
      put(file(day), { changes, spans: taken } satisfies Kept);
      chmodSync(file(day), 0o600);
    });
  }
}

/** The days between two, both in, that saw any, each with the changes read and how long, the most first. */
export function sheet(from: string, to: string): TimedDay[] {
  const dir = yours("time");
  return (existsSync(dir) ? readdirSync(dir) : [])
    .flatMap((f) => /^(\d{4}-\d\d-\d\d)\.json$/.exec(f)?.[1] ?? [])
    .filter((day) => day >= from && day <= to)
    .sort()
    .map((day) => {
      const { changes, spans } = read(day) ?? { changes: [], spans: [] };
      const of = (at: number) =>
        sumOf(
          spans.filter((s) => s[2] === at).map(([a, b]) => [a, b] as const)
        );
      return {
        day,
        ms: sumOf(spans.map(([a, b]) => [a, b] as const)),
        changes: changes
          .map((c, at) => ({ ...c, ms: of(at) }))
          .filter((c) => c.ms > 0)
          .sort((a, b) => b.ms - a.ms),
      };
    })
    .filter((d) => d.ms > 0);
}

/** How long a change was read in all, over every day, in ms. */
export const timeOf = (top: string, entry: string) =>
  sheet("", "9")
    .flatMap((d) => d.changes)
    .filter((c) => c.top === top && c.entry === entry)
    .reduce((n, c) => n + c.ms, 0);

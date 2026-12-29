import { useEffect, useLayoutEffect, useMemo, useState } from "preact/hooks";

import { Empty } from "../../shared/bits";
import { Count } from "../../shared/Count";
import { Arrow, ArrowLeft, Clock, PullRequest } from "../../shared/icons";
import { folder } from "../../shared/inbox";
import { inField, which } from "../../shared/keys";
import { covered, walk } from "../../shared/Modal";
import { openRepo } from "../../shared/openRepo";
import { entryIn } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { hue, plural } from "../../shared/util";
import { project, src } from "../../store";
import type { Timed, TimedDay } from "../../types";
import { dayAt, long, said, weekOf } from "./words";

/** How many weeks are told beside the one shown, it among them. */
const WEEKS = 12;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A time that comes to a minute at least; less says nothing. */
const told = (ms = 0) => (ms < MINUTE ? "" : long(ms));
const id = (c: Pick<Timed, "top" | "entry">) => `${c.top}\0${c.entry}`;
const sum = (list: readonly { ms: number }[]) =>
  list.reduce((n, x) => n + x.ms, 0);

/** A change over some days: by its newest name, how long in all, and on each day; one only glanced at, under a minute in all, has no row. */
type Row = Omit<Timed, "ms"> & { ms: number; on: Map<string, number> };
function rowsOf(days: readonly TimedDay[]): Row[] {
  const by = new Map<string, Row>();
  for (const d of days) {
    for (const { ms, ...c } of d.changes) {
      const was = by.get(id(c));
      by.set(id(c), {
        ...c,
        ms: (was?.ms ?? 0) + ms,
        on: new Map([...(was?.on ?? []), [d.day, ms]]),
      });
    }
  }
  return [...by.values()]
    .filter((c) => c.ms >= MINUTE)
    .sort((a, b) => b.ms - a.ms);
}

/**
 * The timesheet (ADR-162): a week, its days as bars and the changes read in it, each with its time on each day and in all, every
 * project's; and the weeks before, a bar each. It counts what the window was in front for, says it, and judges nothing. Q and E turn
 * the weeks, W and S walk the changes, D or Enter opens one.
 */
export function Sheet() {
  // Asked once as it opens: nothing is counted while it's open
  const [now] = useState(() => new Date());
  const [back, setBack] = useState(0);
  const [read, setRead] = useState<readonly TimedDay[]>();
  // The day or the change pointed at, or pressed: the rest dims
  const [on, setOn] = useState<{ day?: string; change?: string }>({});
  const week = weekOf(now, back);
  const first = weekOf(now, back + WEEKS - 1)[0]!;
  useEffect(() => {
    let here = true;
    void src.value.timesheet?.(first, week[6]!).then(
      (days) => here && setRead(days),
      () => here && setRead([])
    );
    return () => void (here = false);
  }, [first]);
  const days = useMemo(
    () => new Map((read ?? []).map((d) => [d.day, d])),
    [read]
  );
  const shown = week.flatMap((d) => days.get(d) ?? []);
  const rows = useMemo(() => rowsOf(shown), [days, back]);
  const all = sum(shown);
  const most = Math.max(HOUR, ...shown.map((d) => d.ms));
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const at = weekOf(now, back + WEEKS - 1 - i);
    return {
      back: back + WEEKS - 1 - i,
      from: at[0]!,
      ms: sum(at.flatMap((d) => days.get(d) ?? [])),
    };
  });
  const longest = Math.max(HOUR, ...weeks.map((w) => w.ms));
  const turn = (to: number) => (setBack(Math.max(0, to)), setOn({}));
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered()) {
        return;
      }
      const k = which(e, ["prevTab", "nextTab", "up", "down", "in"]);
      if (!k) {
        return;
      }
      e.preventDefault();
      if (k === "prevTab" || k === "nextTab") {
        turn(back + (k === "prevTab" ? 1 : -1));
      } else if (k === "in") {
        document.activeElement?.closest<HTMLElement>(".ts-open")?.click();
      } else {
        walk(
          [...document.querySelectorAll<HTMLElement>(".ts-open")],
          k === "down"
        );
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  if (!src.value.timesheet) {
    return (
      <Empty icon={<Clock />} title="No timesheet here">
        treefy app counts how long you read each change, on your own computer.
      </Empty>
    );
  }
  const today = dayAt(now);
  /** Whether a part of the page stands back while another day or change is pointed at. */
  const dim = (day?: string, change?: string) =>
    (on.day && day && on.day !== day) ||
    (on.change && change && on.change !== change)
      ? "dim"
      : "";
  return (
    <div class="page timesheet">
      <header class="ts-head">
        <div>
          <h1>
            {back === 0
              ? "This week"
              : back === 1
                ? "Last week"
                : `${back} weeks ago`}
          </h1>
          <p class="faint">
            {said(week[0]!, "long")} to {said(week[6]!, "whole")}
          </p>
        </div>
        <span class="spacer" />
        <button
          type="button"
          class="iconbtn"
          aria-label="The week before"
          onClick={() => turn(back + 1)}
          {...tip("The week before", "prevTab")}
        >
          <ArrowLeft />
        </button>
        <button
          type="button"
          class="iconbtn"
          aria-label="The week after"
          disabled={back === 0}
          onClick={() => turn(back - 1)}
          {...tip("The week after", "nextTab")}
        >
          <Arrow />
        </button>
      </header>
      <section class="card ts-week" aria-label="The week, by its days">
        <div class="ts-all">
          <span class="k">Read in all</span>
          <span class="v">
            <Hours ms={all} of={week[0]!} />
          </span>
          <span class="faint">
            {rows.length
              ? `on ${plural(rows.length, "change")}`
              : read
                ? "nothing yet"
                : ""}
          </span>
        </div>
        {week.map((day, i) => {
          const d = days.get(day);
          return (
            <div
              key={day}
              class={`ts-day ${day === today ? "today" : ""} ${dim(day)}`}
              onPointerEnter={() => setOn({ day })}
              onPointerLeave={() => setOn({})}
            >
              <span class="ts-ms num">{told(d?.ms)}</span>
              <span
                class="ts-bar"
                style={{ "--of": (d?.ms ?? 0) / most, "--i": i }}
              >
                {d?.changes.map((c) => (
                  <i
                    key={id(c)}
                    class={dim(undefined, id(c))}
                    style={{ flexGrow: c.ms, "--hue": hue(id(c)) }}
                    title={`${c.name}: ${long(c.ms)}`}
                    onPointerEnter={() => setOn({ change: id(c) })}
                  />
                ))}
              </span>
              <span class="ts-name">
                {said(day, "weekday")}
                <span class="faint num"> {Number(day.slice(8))}</span>
              </span>
            </div>
          );
        })}
      </section>
      {read && rows.length === 0 && (
        <p class="ts-none faint">
          Time counts while the window is in front and a change is open in
          Review, the Wizard or Diff. A pause of more than five minutes doesn't.
        </p>
      )}
      {rows.length > 0 && (
        <section class="card ts-rows" aria-label="The changes read">
          {rows.map((c, i) => (
            <Change
              key={id(c)}
              c={c}
              i={i}
              week={week}
              on={on.day}
              dim={dim(undefined, id(c))}
              onPoint={(is) => setOn(is ? { change: id(c) } : {})}
            />
          ))}
        </section>
      )}
      <section class="ts-before" aria-label="The weeks">
        <h2>The weeks</h2>
        <div class="ts-weeks">
          {weeks.map((w) => (
            <button
              key={w.from}
              type="button"
              class={w.back === back ? "on" : ""}
              aria-current={w.back === back}
              onClick={() => turn(w.back)}
              title={`The week of ${said(w.from, "long")}: ${long(w.ms)}`}
            >
              <span class="ts-bar" style={{ "--of": w.ms / longest }}>
                <i />
              </span>
              <span class="faint">{said(w.from, "short")}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/** A change's row: whose it is, its PRs or its branch, its time each day and in all. Pressed, it opens to review. */
function Change({
  c,
  i,
  week,
  on,
  dim,
  onPoint,
}: {
  c: Row;
  i: number;
  week: readonly string[];
  on?: string;
  dim: string;
  onPoint: (on: boolean) => void;
}) {
  const [pr] = c.prs;
  // Of the project open it's known whether the change is still here; a branch deleted keeps its row, with nothing to open
  const gone =
    project.value?.root === c.top && !entryIn(project.value, c.entry);
  const most = Math.max(...c.on.values());
  const body = (
    <>
      <i class="ts-hue" style={{ "--hue": hue(id(c)) }} />
      <span class="ts-what">
        <span class="ts-title" title={c.title && pr?.title}>
          {c.title ?? pr?.title ?? c.name}
        </span>
        <span class="ts-where faint">
          {c.prs.map((p) => (
            <span key={`${p.repo}${p.number}`}>
              <PullRequest size={12} /> {folder(p.repo) || c.project} #
              {p.number}
            </span>
          ))}
          {!pr && <span>{c.project}</span>}
          {pr && <span class="mono">{c.name}</span>}
          {gone && <span>no longer here</span>}
        </span>
      </span>
      {week.map((day) => {
        const ms = c.on.get(day);
        return (
          <span
            key={day}
            class={`ts-cell num ${on && on !== day ? "dim" : ""}`}
            style={{ "--of": ms ? ms / most : 0 }}
          >
            {told(ms)}
          </span>
        );
      })}
      <b class="num">{long((on && c.on.get(on)) || (on ? 0 : c.ms))}</b>
    </>
  );
  const props = {
    class: `ts-row ${gone ? "" : "ts-open"} ${dim}`,
    style: { "--i": Math.min(i, 12) },
    onPointerEnter: () => onPoint(true),
    onPointerLeave: () => onPoint(false),
  };
  return gone ? (
    <div {...props}>{body}</div>
  ) : (
    <button
      type="button"
      {...props}
      onClick={() =>
        // By its folder: the name it had then may be another repo's by now, or none's
        void openRepo({ path: c.top }, { view: "review", entry: c.entry })
      }
    >
      {body}
    </button>
  );
}

/** Hours and minutes, large, counting up as they're first seen. */
const Hours = ({ ms, of }: { ms: number; of: string }) => {
  const min = Math.floor(ms / 60_000);
  return (
    <>
      <Count of={`time ${of} h`} n={Math.floor(min / 60)} />
      <small>h</small> <Count of={`time ${of} m`} n={min % 60} />
      <small>m</small>
    </>
  );
};

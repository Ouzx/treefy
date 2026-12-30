import { Fragment } from "preact";
import { useState } from "preact/hooks";

import { ChevronRight } from "../../shared/icons";
import { laneEntry } from "../../shared/inbox";
import type { Sorted } from "../../shared/inbox";
import { pointer } from "../../shared/intent";
import { repoName } from "../../shared/prs";
import { repoLine } from "../../shared/repo-colors";
import { plural } from "../../shared/util";
import { go, loadReview } from "../../store";
import type { Lane, Lanes } from "../../types";
import { SECTION } from "./sections";

/** A row's height, the room between two commits, the edge's, and the most commits a lane draws. */
const ROW = 44;
const STEP = 18;
const PAD = 16;
const MOST = 8;
const R = 8;

/** A repo's part of the graph: its base's line and the lanes under it, each row's place counted from the graph's top. */
interface Part {
  repo: string;
  data: Lanes;
  /** Its base's row. */
  row: number;
  order: Lane[];
  parent: (x: Lane) => string | undefined;
  older: boolean;
  span: number;
  bx: (i: number) => number;
  pos: ReadonlyMap<
    string,
    { row: number; x0: number; y0: number; xs: number[] }
  >;
  wip?: boolean;
  width: number;
}
const midOf = (row: number) => row * ROW + ROW / 2;

/** The lanes a repo has to show: a branch ahead of its base, or with uncommitted changes; each after the one it was built on, the newest first. */
function lanesIn(data: Lanes, dirty: ReadonlySet<string>) {
  const shown = data.lanes.filter(
    (x) => x.ahead > 0 || (x.worktree && dirty.has(x.worktree))
  );
  const names = new Set(shown.map((x) => x.name));
  const parent = (x: Lane) => (x.on && names.has(x.on) ? x.on : undefined);
  const order: Lane[] = [];
  const walk = (on?: string) => {
    for (const x of shown
      .filter((y) => parent(y) === on)
      .sort((a, b) => Date.parse(b.tip.date) - Date.parse(a.tip.date))) {
      if (!order.includes(x)) {
        (order.push(x), walk(x.name));
      }
    }
  };
  walk(undefined);
  return { order, parent };
}

/** Lays a repo's part out from a row down. */
function partOf(
  repo: string,
  data: Lanes,
  row: number,
  dirty: ReadonlySet<string>,
  wip?: boolean
): Part {
  const { order, parent } = lanesIn(data, dirty);
  const roots = order.filter((x) => !parent(x));
  // The base's commits back to the oldest place a lane leaves it; a break at its left when one leaves it further back
  const older = roots.some((x) => x.at < 0);
  const span =
    Math.min(
      data.commits.length,
      older ? data.commits.length : Math.max(0, ...roots.map((x) => x.at)) + 1
    ) || 1;
  const left = PAD + (older ? STEP * 1.5 : 0);
  const bx = (i: number) => left + (span - 1 - i) * STEP;
  const pos = new Map<
    string,
    { row: number; x0: number; y0: number; xs: number[] }
  >();
  order.forEach((x, k) => {
    const up = parent(x) ? pos.get(parent(x)!) : undefined;
    const x0 = up ? (up.xs.at(-1) ?? up.x0) : x.at >= 0 ? bx(x.at) : PAD;
    const n = Math.min(up ? (x.own ?? 0) : x.ahead, MOST);
    pos.set(x.name, {
      row: row + k + 1,
      x0,
      y0: midOf(up ? up.row : row),
      xs: Array.from({ length: n }, (_, i) => x0 + R + STEP * (i + 0.6)),
    });
  });
  const ends = order.map((x) => {
    const p = pos.get(x.name)!;
    return (
      (p.xs.at(-1) ?? p.x0) +
      (x.worktree && dirty.has(x.worktree) ? STEP * 1.6 : 0)
    );
  });
  const width = Math.ceil(
    Math.max(bx(0) + (wip ? STEP * 1.6 : 0), ...ends) + PAD + 8
  );
  return { repo, data, row, order, parent, older, span, bx, pos, wip, width };
}

/**
 * Where the work stands, as `git log --graph` draws it turned on its side: the base's newest commits, and under it a lane for each
 * branch ahead of it, or with uncommitted changes in its worktree, leaving it where they part, or leaving the tip of the branch it
 * was built on. Each tip in its inbox section's color, the section beside its name, saying whose turn it is and why; a dashed ring
 * is its uncommitted changes, the base's own checkout's too (`wip`). A lane lights under the pointer, its review read
 * ahead once the pointer rests there, and opens it when pressed. With no branch ahead, there's nothing to draw.
 *
 * In a workspace, one graph for all its repos (ADR-171): each repo's base and lanes one under another, its lines in its own color, the one
 * its avatar and its chips have; the ones with no work in them a line, which a press opens.
 */
export function LaneGraph({
  data,
  dirty,
  sorted,
  wip,
}: {
  data: Lanes;
  dirty: ReadonlySet<string>;
  sorted: ReadonlyMap<string, Sorted>;
  wip?: boolean;
}) {
  const [hot, setHot] = useState<string>();
  const [all, setAll] = useState(false);
  const several = !!data.inside?.length;
  const repos = [
    { repo: "", its: data },
    ...(data.inside ?? []).map((x) => ({ repo: x.repo, its: x as Lanes })),
  ].map((x) => ({ ...x, order: lanesIn(x.its, dirty).order }));
  const newest = (x: (typeof repos)[number]) =>
    Math.max(...x.order.map((l) => Date.parse(l.tip.date)));
  const busy = repos
    .filter((x) => x.order.length)
    .sort((a, b) => newest(b) - newest(a));
  const quiet = repos.filter((x) => !x.order.length);
  if (!busy.length) {
    return null;
  }
  const parts: Part[] = [];
  let row = 0;
  for (const { repo, its } of [...busy, ...(all ? quiet : [])]) {
    const part = partOf(repo, its, row, dirty, wip && !repo);
    parts.push(part);
    row += part.order.length + 1;
  }
  const count = busy.reduce((n, x) => n + x.order.length, 0);
  const width = Math.max(...parts.map((p) => p.width));
  const height = row * ROW;
  const open = (x: Lane) => go({ view: "review", entry: laneEntry(x, dirty) });
  const keyOf = (p: Part, x: Lane) => `${p.repo}\0${x.name}`;
  const tint = (p: Part) => (several ? { "--repo": repoLine(p.repo) } : {});
  return (
    <details class="card ix-sec lanes" open>
      <summary class="ix-head">
        <span class="ix-dot" />
        <h3>Where work stands</h3>
        <span key={count} class="ix-count num">
          {count}
        </span>
        <span class="ix-about">
          each branch against{" "}
          {several ? "its repo's base" : <span class="mono">{data.base}</span>}:
          where it left it, how far ahead and behind
        </span>
        <ChevronRight size={14} class="ix-chev" />
      </summary>
      <div class="lg-body scroll" style={{ "--lg-w": `${width}px` }}>
        <svg
          class="lg-svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
        >
          {parts.map((p) => (
            <g
              key={p.repo}
              class={several ? "lg-repo" : undefined}
              style={tint(p)}
            >
              {p.older && (
                <path
                  class="lg-older"
                  d={`M ${PAD - 6} ${midOf(p.row)} H ${p.bx(p.span - 1)}`}
                />
              )}
              <path
                class="lg-base"
                d={`M ${p.bx(p.span - 1)} ${midOf(p.row)} H ${p.bx(0) + (p.wip ? STEP * 1.6 : 0)}`}
              />
              {p.data.commits.slice(0, p.span).map((c, i) => (
                <circle
                  key={c.rev}
                  class={`lg-dot base ${i ? "" : "tip"}`}
                  cx={p.bx(i)}
                  cy={midOf(p.row)}
                  r={i ? 3 : 5}
                >
                  <title>{`${c.short} ${c.subject}`}</title>
                </circle>
              ))}
              {p.wip && (
                <circle
                  class="lg-wip base"
                  cx={p.bx(0) + STEP * 1.6}
                  cy={midOf(p.row)}
                  r={4.5}
                />
              )}
              {p.order.map((x) => {
                const l = p.pos.get(x.name)!;
                const y = midOf(l.row);
                const tip = l.xs.at(-1) ?? l.x0;
                const mine = !!x.worktree && dirty.has(x.worktree);
                const s = sorted.get(laneEntry(x, dirty))?.section;
                return (
                  <g
                    key={x.name}
                    class={`lg-lane ${s ?? ""} ${hot ? (hot === keyOf(p, x) ? "hot" : "dim") : ""}`}
                  >
                    <path
                      class="lg-line"
                      pathLength={1}
                      d={`M ${l.x0} ${l.y0} V ${y - R} Q ${l.x0} ${y} ${l.x0 + R} ${y} H ${mine ? tip + STEP * 1.6 : Math.max(tip, l.x0 + R)}`}
                    />
                    <circle class="lg-fork" cx={l.x0} cy={l.y0} r={8} />
                    {l.xs.slice(0, -1).map((cx, i) => (
                      <circle
                        key={i}
                        class="lg-dot"
                        cx={cx}
                        cy={y}
                        r={3}
                        style={{ "--k": i }}
                      />
                    ))}
                    {l.xs.length > 0 && (
                      <circle key={s} class="lg-tip" cx={tip} cy={y} r={5.5} />
                    )}
                    {mine && (
                      <circle
                        class="lg-wip"
                        cx={tip + STEP * 1.6}
                        cy={y}
                        r={4.5}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        <div class="lg-rows">
          {parts.map((p) => (
            <Fragment key={p.repo}>
              <div class="lg-row base" style={tint(p)}>
                <span class="lg-label">
                  <span class="lg-l1">
                    {several && <span class="lg-of">{repoName(p.repo)}</span>}
                    <span class="lg-name">{p.data.base}</span>
                  </span>
                  <span class="lg-facts">
                    {p.order.length
                      ? `the base, its last ${plural(p.span, "commit")}`
                      : "no work past its base"}
                    {p.wip ? ", and uncommitted changes" : ""}
                  </span>
                </span>
              </div>
              {p.order.map((x) => {
                const s = sorted.get(laneEntry(x, dirty));
                return (
                  <button
                    key={x.name}
                    type="button"
                    class={`lg-row ${hot === keyOf(p, x) ? "hot" : ""}`}
                    onClick={() => open(x)}
                    onPointerEnter={() => (
                      setHot(keyOf(p, x)),
                      pointer.rest(
                        () =>
                          void loadReview(laneEntry(x, dirty)).catch(() => {})
                      )
                    )}
                    onPointerLeave={() => (
                      setHot((h) => (h === keyOf(p, x) ? undefined : h)),
                      pointer.leave()
                    )}
                    onFocus={() => setHot(keyOf(p, x))}
                    onBlur={() =>
                      setHot((h) => (h === keyOf(p, x) ? undefined : h))
                    }
                    title={`Open the review of ${x.name}: ${x.tip.short} ${x.tip.subject}${x.worktree && dirty.has(x.worktree) ? ", and uncommitted changes in its worktree" : ""}`}
                  >
                    <span class="lg-label">
                      <span class="lg-l1">
                        <span class="lg-name">
                          {p.parent(x) && <span class="lg-on">↳ </span>}
                          {x.name}
                        </span>
                        {s && (
                          <span
                            key={s.section}
                            class={`ix-tag ${s.section}`}
                            title={s.why}
                          >
                            {SECTION[s.section].title}
                          </span>
                        )}
                      </span>
                      <span class="lg-facts">
                        <span class="lg-up">{x.ahead} ahead</span> ·{" "}
                        <span class={x.behind ? "lg-down" : ""}>
                          {x.behind} behind
                        </span>
                        {p.parent(x)
                          ? ` · on ${p.parent(x)}`
                          : x.at < 0 && x.behind
                            ? ` · left ${p.data.base} further back`
                            : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      {quiet.length > 0 && several && (
        <button
          type="button"
          class="lg-quiet lg-more"
          aria-expanded={all}
          title={quiet.map((x) => repoName(x.repo)).join(", ")}
          onClick={() => setAll(!all)}
        >
          <ChevronRight size={12} />
          {all
            ? "Only the repos with work"
            : `+${plural(quiet.length, "repo")}`}
        </button>
      )}
      {parts
        .filter((p) => p.data.more > 0)
        .map((p) => (
          <p key={p.repo} class="lg-quiet">
            {several && `${repoName(p.repo)}: `}
            {plural(p.data.more, "branch", "branches")} with older commits left
            out.
          </p>
        ))}
    </details>
  );
}

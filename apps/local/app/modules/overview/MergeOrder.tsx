import { Fragment } from "preact";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

import { Arrow } from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { works } from "../../shared/merge";
import type { Work } from "../../shared/merge";
import { graphs, routeTo } from "../../shared/prs";
import { go } from "../../store";
import { calm } from "../graph/Graph";
import { PrRef } from "../prs/PrRef";
import { prsRead } from "../shell/Shell";
import { ahead } from "./InboxRow";
import { pageOf, Pager } from "./pager";

/**
 * As a list's order changes, each row slides from where it stood to its new place, and one that left fades where it was; at once with
 * less motion asked for. `order` is the rows' ids, `page` the page they're on: another page's rows only show.
 */
function useReorder(
  list: RefObject<HTMLElement | null>,
  order: string,
  page: number
) {
  const last = useRef({
    order,
    page,
    rows: new Map<string, { el: HTMLElement; top: number }>(),
  });
  useLayoutEffect(() => {
    const rows = new Map(
      [
        ...(list.current?.querySelectorAll<HTMLElement>(
          "[data-work]:not(.gone)"
        ) ?? []),
      ].map((el) => [el.dataset.work!, { el, top: el.offsetTop }])
    );
    const was = last.current;
    last.current = { order, page, rows };
    if (was.order === order || was.page !== page || calm()) {
      return;
    }
    const motion = { duration: 350, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
    for (const [id, { el, top }] of rows) {
      const from = was.rows.get(id)?.top;
      if (from !== undefined && from !== top) {
        el.animate([{ transform: `translateY(${from - top}px)` }, {}], motion);
      }
    }
    for (const [id, { el, top }] of was.rows) {
      if (!rows.has(id) && list.current) {
        el.classList.add("gone");
        el.style.top = `${top}px`;
        el.setAttribute("aria-hidden", "true");
        list.current.append(el);
        el.animate([{ opacity: 1 }, { opacity: 0 }], motion).onfinish = () =>
          el.remove();
      }
    }
  });
}

/**
 * Every piece of work with a PR open, in the order to merge it (ADR-139): its place, what it does, and its PRs as they merge. A press
 * opens its first PR's review, one on a PR that one's. What it waits for is in its tooltip.
 */
export function MergeOrder() {
  const [turned, setTurned] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const all = works.value;
  // An order is read whole: ten show at once
  const at = pageOf(all, turned, 10);
  useReorder(list, at.rows.map((w) => w.id).join("\n"), at.page);
  const waits = (w: Work) =>
    w.after.map((id) => {
      const n = all.findIndex((x) => x.id === id);
      return `After ${n + 1}: ${all[n]!.says}`;
    });
  const read = prsRead();
  // With no GitHub to list a PR, there's nothing to say
  if (read && !all.length && graphs.value.every((g) => g.source === "local")) {
    return null;
  }
  return (
    <section class="card mo" aria-label="Merge order">
      <div class="card-pad ov-head">
        <h3>Merge order</h3>
      </div>
      {all.length ? (
        <div class="mo-list" ref={list}>
          {at.rows.map((w, i) => (
            <div
              key={w.id}
              data-work={w.id}
              class="mo-row"
              style={{ "--i": i }}
              {...ahead(reviewOf(w.prs[0]!))}
            >
              <button
                type="button"
                class="mo-main"
                onClick={() => go(routeTo(w.prs[0]!))}
                // What it waits for, by its place; and its sentence whole, where two lines cut it
                onPointerEnter={(ev) => {
                  const says = ev.currentTarget.lastElementChild!;
                  ev.currentTarget.title = [
                    ...(says.scrollHeight > says.clientHeight ? [w.says] : []),
                    ...waits(w),
                  ].join("\n");
                }}
                title={waits(w).join("\n")}
              >
                <span class="mo-n num">{at.from + i + 1}</span>
                <span class="mo-says">{w.says}</span>
              </button>
              <span class="mo-prs">
                {w.prs.map((p, j) => (
                  <Fragment key={p.id}>
                    {j > 0 && <Arrow size={12} class="mo-then" />}
                    <button
                      type="button"
                      class="mo-pr"
                      onClick={() => go(routeTo(p))}
                      title={p.title}
                    >
                      <PrRef p={p} state />
                    </button>
                  </Fragment>
                ))}
              </span>
            </div>
          ))}
        </div>
      ) : read ? (
        <p class="mo-none faint">No pull request is open.</p>
      ) : (
        <div class="mo-list" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} class="mo-row">
              <span class="skel" />
            </div>
          ))}
        </div>
      )}
      <Pager at={at} total={all.length} go={setTurned} />
    </section>
  );
}

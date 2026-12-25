import type { Work } from "@treefy/core";
import { Fragment } from "preact";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

import { Arrow } from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { works } from "../../shared/merge";
import { graphs, routeTo } from "../../shared/prs";
import { go, src } from "../../store";
import type { Pr } from "../../types";
import { calm } from "../graph/Graph";
import { PrRef } from "../prs/PrRef";
import { AskButton } from "../session/Ask";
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
    rows: new Map<string, { el: HTMLElement; top: number; tall: number }>(),
  });
  useLayoutEffect(() => {
    const rows = new Map(
      [
        ...(list.current?.querySelectorAll<HTMLElement>(
          "[data-work]:not(.gone)"
        ) ?? []),
      ].map((el) => [
        el.dataset.work!,
        { el, top: el.offsetTop, tall: el.offsetHeight },
      ])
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
    for (const [id, { el, top, tall }] of was.rows) {
      if (!rows.has(id) && list.current) {
        el.classList.add("gone");
        el.style.top = `${top}px`;
        el.style.height = `${tall}px`;
        el.setAttribute("aria-hidden", "true");
        list.current.append(el);
        el.animate([{ opacity: 1 }, { opacity: 0 }], motion).onfinish = () =>
          el.remove();
      }
    }
  });
}

const ARRANGE =
  "Arrange the merge order. `treefy order` lists every open PR's work with its size, its commits, what it merges after and whose lines it changes too. Decide what should merge first, then run `treefy order <branch> <branch> …` with all of them, the first to merge first. Then tell me in a sentence or two what you put first, and why.";

/** A PR by its number: how its merging and its checks stand; pressed, its own review. */
const PrName = ({ p }: { p: Pr }) => (
  <button
    type="button"
    class="mo-pr num"
    onClick={() => go(routeTo(p))}
    title={p.title}
  >
    <PrRef p={p} state={p.state === "draft"} />
  </button>
);

/** Whether there's an order to show: a PR open, or one that may be; none where no repo here is on GitHub. */
export const ordered = () =>
  works.value.length > 0 ||
  !prsRead() ||
  graphs.value.some((g) => g.source !== "local");

/**
 * Every piece of work with a PR open, in the order to merge it, as the agents arranged it (ADR-146): its place, large behind its left
 * edge, what it does in a sentence, and its PRs as they merge. A press opens its first PR's review, one on a PR that one's. What it
 * waits for is in its tooltip; the head's button asks your agent to arrange them.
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
  return (
    <section class="mo" aria-label="Merge order">
      <div class="mo-head">
        <h2>Merge order</h2>
        {all.length > 1 && src.value.act && (
          <AskButton
            ask={ARRANGE}
            cls="btn ghost small"
            says="Asks your agent to arrange what merges first"
            icon={null}
          >
            Arrange
          </AskButton>
        )}
      </div>
      <div class="card mo-card">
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
                  data-says={w.says}
                  onClick={() => go(routeTo(w.prs[0]!))}
                  // What it waits for, by its place; and its sentence whole, where its row cuts it
                  onPointerEnter={(ev) => {
                    const says = ev.currentTarget.querySelector(".mo-says")!;
                    ev.currentTarget.title = [
                      ...(says.scrollHeight > says.clientHeight
                        ? [w.says]
                        : []),
                      ...waits(w),
                    ].join("\n");
                  }}
                  title={waits(w).join("\n")}
                >
                  <span class={`mo-n num ${at.from + i >= 9 ? "two" : ""}`}>
                    {at.from + i + 1}
                  </span>
                  <span class="mo-room">
                    <span class="mo-says">{w.says}</span>
                  </span>
                </button>
                <span class="mo-prs">
                  {w.prs.map((p, j) => (
                    <Fragment key={p.id}>
                      {j > 0 && <Arrow size={12} class="mo-then" />}
                      <PrName p={p} />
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
      </div>
    </section>
  );
}

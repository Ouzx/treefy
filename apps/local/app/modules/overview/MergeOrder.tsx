import { plural, TITLE } from "@treefy/core";
import type { Work } from "@treefy/core";
import { Fragment } from "preact";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

import { Arrow, Commit, Pencil } from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { hit } from "../../shared/keys";
import { works } from "../../shared/merge";
import { PrMark } from "../../shared/PrMark";
import { graphs, isWorkspace, repoName, routeTo } from "../../shared/prs";
import { repoLine } from "../../shared/repo-colors";
import { still } from "../../shared/still";
import { nameTask } from "../../shared/tasks";
import { tip } from "../../shared/Tip";
import { go, src } from "../../store";
import type { Pr } from "../../types";
import { CheckDot } from "../prs/Prs";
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
    if (was.order === order || was.page !== page || still()) {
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
  "Arrange the merge order. `treefy order` lists every open PR's work with its size, its commits, what it merges after and whose lines it changes too. Decide what should merge first, then run `treefy order set <branch> <branch> …` with all of them, the first to merge first. Then tell me in a sentence or two what you put first, and why.";

/** A PR as a chip in its repo's color, the one its avatar has: how its merging stands, the repo, then its number, how its checks stand, and a draft said. */
const PrChip = ({ p }: { p: Pr }) => {
  const repo = repoName(p.repo);
  return (
    <button
      type="button"
      class="mo-pr"
      style={{ "--hue": repoLine(p.repo) }}
      onClick={() => go(routeTo(p))}
      title={p.title}
    >
      <PrMark prs={[p]} size={13} />
      {isWorkspace() && <span class="mo-repo">{repo}</span>}
      <span class="mo-num num">#{p.number}</span>
      <CheckDot c={p.checks} />
      {p.state === "draft" && <i>draft</i>}
    </button>
  );
};

/**
 * What a piece of work is called, over its sentence (ADR-171), and yours to change: the pen beside it, or in its place on one with no
 * title, opens it as a field; Enter or a press elsewhere keeps it, Esc doesn't, and with no words your agent's is back.
 */
function Title({ w }: { w: Work }) {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => field.current?.select(), [open]);
  if (open) {
    return (
      <input
        ref={field}
        class="input mo-name"
        defaultValue={w.title ?? ""}
        maxLength={TITLE}
        placeholder="Its feature, in two or three words"
        aria-label={`The title of: ${w.says}`}
        autofocus
        onBlur={(e) => {
          const to = e.currentTarget.value.trim();
          setOpen(false);
          if (to !== (w.title ?? "")) {
            void nameTask(w.id, to);
          }
        }}
        onKeyDown={(e) => {
          // Enter that ends a word being composed is the keyboard's
          if (e.isComposing) {
            return;
          }
          if (hit(e, "close")) {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.value = w.title ?? "";
          }
          if (hit(e, "close") || e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
      />
    );
  }
  // A fork's branch is no task's here, and a snapshot keeps none
  const mine = src.value.nameTask && !w.id.startsWith("pr:");
  return (
    <>
      {w.title && <b class="mo-title">{w.title}</b>}
      {mine && (
        <button
          type="button"
          class={`mo-pen ${w.title ? "" : "none"}`}
          aria-label={
            w.title ? `Rename ${w.title}` : `Give a title to: ${w.says}`
          }
          onClick={() => setOpen(true)}
          {...tip(w.title ? "Rename it" : "Give it a title")}
        >
          <Pencil size={12} />
        </button>
      )}
    </>
  );
}

/** Whether there's an order to show: a PR open, or one that may be; none where no repo here is on GitHub. */
export const ordered = () =>
  works.value.length > 0 ||
  !prsRead() ||
  graphs.value.some((g) => g.source !== "local");

/**
 * Every piece of work with a PR open, in the order to merge it, as the agents arranged it (ADR-146): its place, large behind its left
 * edge, what it does in a sentence, its PRs as they merge, and its lines and commits. A press opens its first PR's review, one on a PR
 * that one's. What it waits for is in its tooltip; the head's button asks your agent to arrange them.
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
      return `After ${n + 1}: ${all[n]!.title ?? all[n]!.says}`;
    });
  const loose = all.filter((w) => !w.placed).length;
  const read = prsRead();
  return (
    <section class="mo" aria-label="Merge order">
      <div class="ov-title mo-head">
        <h2>Merge order</h2>
        {loose > 0 && all.length > 1 && (
          <span class="faint">
            {loose === all.length
              ? "by size so far"
              : `${loose} not placed yet`}
          </span>
        )}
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
                <div class={`mo-named ${w.title ? "" : "none"}`}>
                  <Title w={w} />
                </div>
                <button
                  type="button"
                  class="mo-main"
                  onClick={() => go(routeTo(w.prs[0]!))}
                  // What it waits for, by its place
                  title={waits(w).join("\n")}
                >
                  <span class={`mo-n num ${at.from + i >= 9 ? "two" : ""}`}>
                    {at.from + i + 1}
                  </span>
                  <span class="mo-says">{w.says}</span>
                </button>
                <span class="mo-prs">
                  {w.prs.map((p, j) => (
                    <Fragment key={p.id}>
                      {j > 0 && <Arrow size={12} class="mo-then" />}
                      <PrChip p={p} />
                    </Fragment>
                  ))}
                  <span class="mo-size num">
                    {w.commits !== undefined && (
                      <span
                        class="mo-commits"
                        role="img"
                        aria-label={plural(w.commits, "commit")}
                      >
                        <Commit size={13} />
                        {w.commits}
                      </span>
                    )}
                    <span class="ix-tag">
                      <span class="plus">+{w.added.toLocaleString()}</span>{" "}
                      <span class="minus">−{w.removed.toLocaleString()}</span>
                    </span>
                  </span>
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

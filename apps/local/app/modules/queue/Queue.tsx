import type { Lane, Verdict } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Empty, Loading, useSlide } from "../../shared/bits";
import {
  Alert,
  Arrow,
  Branch,
  Check,
  ChevronRight,
  Inbox,
  Message,
  More,
} from "../../shared/icons";
import { controlOf, inField, keyName, which } from "../../shared/keys";
import { Menu } from "../../shared/Menu";
import { covered } from "../../shared/Modal";
import {
  asksOf,
  canAsk,
  farWords,
  held,
  LANE,
  nextOf,
  queueOf,
  saidOf,
  waitsFor,
  waiting,
} from "../../shared/queue";
import { flash, reveal } from "../../shared/scroll";
import { far, readTasks, useTasks } from "../../shared/tasks";
import { tip } from "../../shared/Tip";
import { ago } from "../../shared/util";
import {
  fill,
  go,
  here,
  name,
  route,
  src,
  toast,
  writeNote,
} from "../../store";
import type { Merged, Task } from "../../types";
import { askCleanup, Broom } from "../prs/actions";
import { judgeTask, verdicts } from "../review/Verdict";
import { Judge } from "./Judge";
import { askLeft, TaskCard, Ticks } from "./TaskCard";

const said = (entry: string) => verdicts.value[entry];
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** How long a judged task's row takes to go (queue.css's qu-out). */
const GOING = 420;

/** What a task asks of you, in a row or at its card's head. */
const Asks = ({ t }: { t: Task }) => (
  <>
    {asksOf(t, said).map((a) => (
      <span key={a.text} class="qu-ask" data-tone={a.tone}>
        {a.text}
      </span>
    ))}
  </>
);

/** A task in the list: its title, what it asks of you, or what it waits for, and its size. What it collides with is on its card, as it's no reason to read it sooner. */
function Row({
  t,
  on,
  going,
  waits,
}: {
  t: Task;
  on: boolean;
  going?: Verdict["kind"];
  /** What it waits for, in place of what it asks of you. */
  waits?: string;
}) {
  const lines = (k: "added" | "removed") =>
    t.parts.reduce((n, p) => n + p[k], 0);
  return (
    <button
      type="button"
      class={`qu-row ${on ? "on" : ""}`}
      data-entry={t.branches[0]!.entry}
      data-going={going}
      aria-current={on ? "true" : undefined}
      onClick={() => fill({ entry: t.branches[0]!.entry })}
      onDblClick={() => open(t)}
    >
      <span class="qu-t">
        <Ticks text={t.title} />
      </span>
      <span class="qu-n num">
        <span class="plus">+{lines("added")}</span>{" "}
        <span class="minus">−{lines("removed")}</span>
      </span>
      <span class="qu-asks">{waits ?? <Asks t={t} />}</span>
    </button>
  );
}

const open = (t: Task) => go({ view: "plus", entry: t.branches[0]!.entry });

/** A list folded under one line, with the one thing to do for all of it. */
function Fold({
  title,
  n,
  about,
  opens,
  action,
  children,
}: {
  title: string;
  n: number;
  about?: string;
  opens?: boolean;
  action?: ComponentChildren;
  children: ComponentChildren;
}) {
  return n ? (
    <details class="qu-fold" open={opens}>
      <summary>
        <ChevronRight size={13} class="tc-chev" />
        <b>{title}</b>
        <span class="num">{n}</span>
        <span class="qu-about">{about}</span>
        {action}
      </summary>
      {children}
    </details>
  ) : null;
}

/** Deletes the branches of the tasks whose work is in, each in its repo, asked once. */
function cleanUp(merged: readonly Merged[]) {
  const by = Map.groupBy(
    merged.flatMap((t) => t.parts),
    (p) => p.repo
  );
  void askCleanup(
    undefined,
    () => void readTasks(true),
    [...by].map(([repo, of]) => ({
      repo,
      ...(by.size > 1 && { name: of[0]!.name }),
      only: [...new Set(of.map((p) => p.branch))],
    }))
  );
}

/** Two names of one piece of work made one task, or a task's branch one of its own again, where the names alone don't tell. */
function Same({ t, all }: { t: Task; all: readonly Task[] }) {
  const link = async (branches: string[], other?: string) => {
    try {
      for (const b of branches) {
        await src.value.linkTask!(name.value, b, other);
      }
      await readTasks(true);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Menu
      align="right"
      name="task"
      label="More for this task"
      trigger={() => (
        <span class="btn small ghost square" {...tip("One task with another")}>
          <More size={15} />
        </span>
      )}
    >
      {(close) => (
        <>
          {t.branches.slice(1).map((b) => (
            <button
              key={b.name}
              type="button"
              class="mi"
              onClick={() => (close(), void link([b.name]))}
            >
              <Branch size={14} />
              <span>Split off {b.name}</span>
            </button>
          ))}
          <div class="mg">The same task as…</div>
          {all
            .filter((x) => x !== t)
            .map((x) => (
              <button
                key={x.id}
                type="button"
                class="mi"
                onClick={() => (
                  close(),
                  void link(
                    t.branches.map((b) => b.name),
                    x.id
                  )
                )}
              >
                <span class="qu-lane" data-lane={x.lane} />
                <span>{x.title}</span>
              </button>
            ))}
        </>
      )}
    </Menu>
  );
}

/**
 * What waits for you (ADR-133): how many tasks wait for you, what each asks of you, from what costs least; and the one picked, its
 * card beside the list, judged there when the card is enough. What isn't ready, approved or merged is folded beneath.
 */
export function Queue() {
  const read = useTasks();
  const all = read?.all;
  // A judged task keeps its place while its row goes, and only then leaves the list
  const [going, setGoing] = useState<
    ReadonlyMap<string, { kind: Verdict["kind"]; before?: Verdict }>
  >(new Map());
  const tasks = all?.tasks ?? [];
  const now = queueOf(tasks, said);
  const drawn = going.size
    ? queueOf(tasks, (e) => (going.has(e) ? going.get(e)!.before : said(e)))
    : now;
  const at = route.value.entry;
  const picked =
    tasks.find((t) => t.branches.some((b) => b.entry === at)) ??
    now.yours[0] ??
    now.agent[0] ??
    now.approved[0] ??
    now.early[0];
  const entry = picked?.branches[0]?.entry;
  useEffect(() => {
    if (entry && !picked!.branches.some((b) => b.entry === at)) {
      fill({ entry });
    }
  }, [entry, at]);
  const unready = now.agent.filter(held);
  const list = useSlide<HTMLDivElement>(
    `${entry}${now.yours.length}`,
    ".qu-row.on"
  );
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    reveal(list.current?.querySelector(".qu-row.on"), false);
    main.current?.scrollTo({ top: 0 });
  }, [entry]);

  const stands = picked && saidOf(picked, said);
  const judge = (kind: Verdict["kind"]) => {
    const t = picked!;
    const to = stands === kind ? undefined : kind;
    const next = to === "approved" ? nextOf(now.yours, t) : undefined;
    if (to && !still()) {
      const its = t.branches.map((b) => b.entry);
      setGoing(
        (m) =>
          new Map([
            ...m,
            ...its.map((e) => [e, { kind: to, before: said(e) }] as const),
          ])
      );
      setTimeout(
        () =>
          setGoing((m) => new Map([...m].filter(([e]) => !its.includes(e)))),
        GOING
      );
    }
    judgeTask(t, to);
    if (next) {
      fill({ entry: next.branches[0]!.entry });
    }
  };
  /** The one thing the task asks for first: its next question's answer, else what's left asked of its agent. */
  const act = () => {
    const ask = main.current?.querySelector<HTMLElement>("[data-asks]");
    if (ask) {
      ask.click();
    } else if (picked && canAsk(picked)) {
      void askLeft([picked]);
    } else {
      toast(
        `Nothing to answer here: ${keyName("approve")} approves it, ${keyName("in")} opens its code`,
        "edge"
      );
    }
  };
  useEffect(() => {
    here.note = picked && (() => writeNote());
    here.pane = () => main.current;
    here.right = here.pane;
    const keys = (e: KeyboardEvent) => {
      if (!picked || inField(e) || covered()) {
        return;
      }
      const control = controlOf(e.target, document.documentElement);
      const k = which(e, [
        "up",
        "down",
        "in",
        "approve",
        "changes",
        "askAll",
        ...(control ? [] : (["act", "open"] as const)),
      ]);
      if (!k) {
        return;
      }
      e.preventDefault();
      if (k === "in" || k === "open") {
        open(picked);
      } else if (k === "act") {
        act();
      } else if (k === "askAll") {
        if (unready.some(canAsk)) {
          void askLeft(unready);
        } else {
          toast(
            unready.length
              ? "Asked already: each ask waits in the review session until its agent answers"
              : "Everything up for review is ready",
            "edge"
          );
        }
      } else if (k === "approve") {
        judge("approved");
      } else if (k === "changes") {
        judge("changes");
      } else {
        const rows = [
          ...(list.current?.querySelectorAll<HTMLElement>(
            ".qu-row:not([data-going])"
          ) ?? []),
        ].filter((x) => x.checkVisibility());
        const i = rows.findIndex((x) => x.dataset.entry === entry);
        const to = rows[i === -1 ? 0 : i + (k === "down" ? 1 : -1)];
        if (to) {
          fill({ entry: to.dataset.entry });
        } else {
          flash(rows[i], "edge");
          toast(
            k === "down" ? "The queue's last task" : "The queue's first task",
            "edge"
          );
        }
      }
    };
    document.addEventListener("keydown", keys);
    return () => {
      here.note = here.pane = here.right = undefined;
      document.removeEventListener("keydown", keys);
    };
  });

  if (!all) {
    return read?.failed ? (
      <Empty icon={<Alert />} title="The tasks can't be read">
        {read.failed}
      </Empty>
    ) : (
      <Loading text={farWords(far.value)} />
    );
  }
  if (!tasks.length && !all.merged.length) {
    return (
      <Empty icon={<Inbox />} title="Nothing in progress">
        Each branch with work on it shows here as a task, the same branch name
        in several repos as one.
        <button
          type="button"
          class="btn small"
          onClick={() => go({ view: "overview" })}
        >
          See the whole repo <Arrow size={14} />
        </button>
      </Empty>
    );
  }
  const rows = (of: readonly Task[], waits?: (t: Task) => string) =>
    of.map((t) => (
      <Row
        key={t.id}
        t={t}
        on={t === picked}
        going={going.get(t.branches[0]!.entry)?.kind}
        waits={waits?.(t)}
      />
    ));
  const n = now.yours.length;
  const waits = !!picked && held(picked);
  const enough = picked?.lane === "quick" && !waits;
  return (
    <div class="queue">
      <div class="qu-list" ref={list}>
        <h1 class="qu-h">
          {n ? (
            <>
              <span key={n} class="qu-count num">
                {n}
              </span>{" "}
              {n === 1 ? "waits" : "wait"} for you
            </>
          ) : (
            <>
              <span class="qu-clear">
                <Check size={16} />
              </span>{" "}
              Nothing waits for you
            </>
          )}
        </h1>
        {drawn.lanes.map(([lane, of]) => (
          <LaneOf key={lane} lane={lane}>
            {rows(of)}
          </LaneOf>
        ))}
        <Fold
          title="Not ready yet"
          n={drawn.agent.length}
          opens={!n}
          action={unready.length > 0 && <AskAll of={unready} />}
        >
          {rows(drawn.agent, (t) =>
            saidOf(t, said) === "changes"
              ? "you sent it back"
              : [
                  ...(t.asked
                    ? [
                        waiting(t)
                          ? `asked ${ago(t.asked.at)}`
                          : `answered ${ago(t.asked.answered)}`,
                      ]
                    : []),
                  ...t.left.map((l) => l.text),
                ].join(" · ")
          )}
        </Fold>
        <Fold
          title="Approved"
          n={drawn.approved.length}
          about="in the order to merge them"
        >
          {rows(drawn.approved, (t) => waitsFor(t, tasks))}
        </Fold>
        <Fold
          title="No PR yet"
          n={drawn.early.length}
          about="not up for review"
          opens={!n && !now.agent.length}
        >
          {rows(drawn.early, (t) =>
            saidOf(t, said) === "changes"
              ? "you sent it back"
              : t.parts.map((p) => p.name).join(" · ")
          )}
        </Fold>
        <Fold
          title="Merged"
          n={all.merged.length}
          about="branches still here"
          action={
            <button
              type="button"
              class="btn small"
              onClick={(e) => (e.preventDefault(), cleanUp(all.merged))}
            >
              <Broom /> Clean up
            </button>
          }
        >
          {all.merged.map((t) => (
            <div key={t.id} class="qu-row qu-gone">
              <span class="qu-t">{t.title}</span>
              <span class="qu-asks">
                {t.parts.map((p) => p.name).join(" · ")}
              </span>
            </div>
          ))}
        </Fold>
      </div>
      <main class="qu-main" ref={main}>
        {picked && (
          <article class="qu-card" key={picked.id}>
            <header class="qu-head">
              <div class="qu-meta">
                <span
                  class="qu-lane"
                  data-lane={waits || picked.early ? undefined : picked.lane}
                >
                  {picked.early
                    ? "No PR yet"
                    : waits
                      ? "Your agent's turn"
                      : LANE[picked.lane].label}
                </span>
                {enough && <span>{LANE.quick.about}</span>}
                <Asks t={picked} />
              </div>
              <h2>
                <Ticks text={picked.title} />
              </h2>
              <Judge stands={stands} lead={enough} onJudge={judge}>
                <button
                  type="button"
                  class={`btn qu-open ${enough || stands || waits ? "" : "primary"}`}
                  {...tip("Walk its code, what needs you first", "in")}
                  onClick={() => open(picked)}
                >
                  Review the code <Arrow size={14} />
                </button>
                <Same t={picked} all={tasks} />
              </Judge>
            </header>
            <TaskCard t={picked} />
          </article>
        )}
      </main>
    </div>
  );
}

/** A lane of your tasks under its name and what it takes. */
const LaneOf = ({
  lane,
  children,
}: {
  lane: Lane;
  children: ComponentChildren[];
}) => (
  <section>
    <h2 class="qu-sec">
      <span class="qu-lane" data-lane={lane}>
        {LANE[lane].label}
      </span>
      <span class="num">{children.length}</span>
      <span class="qu-about">{LANE[lane].about}</span>
    </h2>
    {children}
  </section>
);

/** One press for all that isn't ready: each task's agent asked for what's left of its own, those not asked yet. */
function AskAll({ of }: { of: readonly Task[] }) {
  const n = of.filter(canAsk).length;
  return n ? (
    <button
      type="button"
      class="btn small"
      {...tip(
        "Each task's agent asked for what's left of its own, once, in a note on its branch in the review session",
        "askAll"
      )}
      onClick={(e) => (e.preventDefault(), void askLeft(of))}
    >
      <Message size={14} /> Ask {n === 1 ? "its agent" : `${n} agents`}
    </button>
  ) : (
    <span class="qu-about">
      <Check size={12} /> all asked
    </span>
  );
}

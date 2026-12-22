import type { Review } from "@treefy/core";
import { revOf } from "@treefy/core";

import { Loading, Ring } from "../../shared/bits";
import { Alert, Arrow, Check, PrIcon } from "../../shared/icons";
import { filesDone } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { farWords, nextOf, queueOf } from "../../shared/queue";
import { far, taskAt, tasksHere, useTasks } from "../../shared/tasks";
import { tip } from "../../shared/Tip";
import { plural } from "../../shared/util";
import { go, marks, notes } from "../../store";
import type { Entry, Task } from "../../types";
import { CheckDot } from "../prs/Prs";
import { Judge } from "../queue/Judge";
import { TaskCard, Ticks } from "../queue/TaskCard";
import { judge, judgeTask, verdicts } from "../review/Verdict";
import { ZenHead } from "../review/ZenHead";
import type { Step } from "../wizard/steps";

const said = (entry: string) => verdicts.value[entry];

/** The task as far as this change goes: the branch open, as it's read here, and its part in each repo. */
function here(entry: string, r: Review): Task | undefined {
  const t = taskAt(entry);
  return (
    t && {
      ...t,
      branches: t.branches.flatMap((b) =>
        b.entry === entry ? [{ ...b, rev: revOf(r) }] : []
      ),
      parts: t.parts.flatMap((p) => {
        const head = r.repos.find((x) => x.path === p.repo)?.head;
        return p.entry === entry
          ? [{ ...p, ...(p.pr && head && { pr: { ...p.pr, tip: head } }) }]
          : [];
      }),
    }
  );
}

/** What you said of the change open, as it stands. */
export const standsAt = (entry: string, r: Review) => {
  const v = said(entry);
  return v?.rev === revOf(r) ? v.kind : undefined;
};

/** A verdict given in Review+, or given again to take it back: on every PR of this change; on no task, as Review gives it. */
export function judgeHere(
  entry: string,
  r: Review,
  kind: "approved" | "changes"
) {
  const to = standsAt(entry, r) === kind ? undefined : kind;
  const t = here(entry, r);
  if (t) {
    judgeTask(t, to);
  } else {
    judge(entry, r, to);
  }
}

/** Review+'s one line on top: the task, its PRs, how much of its files is reviewed, and the verdict; in zen, cut slim (ADR-135). */
export function PlusHead({
  review,
  entry,
  u,
  where,
}: {
  review: Review;
  entry?: Entry;
  u: Units;
  where?: string;
}) {
  useTasks();
  const id = entry?.id ?? "";
  const t = taskAt(id);
  const done = filesDone(u.files, marks.value);
  return (
    <ZenHead
      review={review}
      entry={entry}
      title={t?.title}
      where={where}
      done={done}
      total={u.files.size}
    >
      <div class="rp-head">
        <h1 title={entry?.label}>
          {t ? <Ticks text={t.title} /> : entry?.label}
        </h1>
        {t?.parts.map(
          ({ repo, name, pr }) =>
            pr?.number && (
              <a
                key={repo}
                class="rp-pr"
                href={pr.url}
                target="_blank"
                rel="noreferrer noopener"
                title={`${pr.title}: open it on GitHub`}
              >
                <span class="ix-state" data-pr={pr.state}>
                  <PrIcon state={pr.state} size={14} />
                </span>
                {name} <span class="faint num">#{pr.number}</span>
                <CheckDot c={pr.checks} />
              </a>
            )
        )}
        <span class="spacer" />
        <span class="progress" {...tip("Files with every change reviewed")}>
          <Ring done={done} total={u.files.size} />
          <span class="num">
            {done}/{u.files.size} files
          </span>
        </span>
        {entry && entry.target.kind !== "commit" && (
          <Judge
            stands={standsAt(id, review)}
            onJudge={(k) => judgeHere(id, review, k)}
          />
        )}
      </div>
    </ZenHead>
  );
}

/** The first stop: the task's card. */
export function CardStop({ entry }: { entry: string }) {
  const t = taskAt(entry);
  return t ? (
    <TaskCard t={t} trees={false} />
  ) : tasksHere() ? (
    <p class="rp-none faint">
      No task here: its work is merged, or it's no one's turn. The steps walk
      its code all the same.
    </p>
  ) : (
    <Loading text={farWords(far.value)} />
  );
}

/** The last stop: what you haven't read yet, each one press away, and the verdict; once it's given, the next task that waits for you. */
export function VerdictStop({
  entry,
  review,
  steps,
  doneAt,
  onStep,
}: {
  entry: string;
  review: Review;
  steps: readonly Step[];
  doneAt: (k: number) => boolean;
  onStep: (k: number) => void;
}) {
  const stands = standsAt(entry, review);
  const left = steps.flatMap((s, k) => (s.stop || doneAt(k) ? [] : [{ s, k }]));
  const must = notes.value.filter(
    (n) => n.entry === entry && !n.resolved && n.kind === "must-fix"
  ).length;
  const t = taskAt(entry);
  // Your list as it was before you judged this one, so what follows it is next
  const { yours } = queueOf(tasksHere()?.tasks ?? [], (e) =>
    t?.branches.some((b) => b.entry === e) ? undefined : said(e)
  );
  const next = (t && nextOf(yours, t)) ?? yours.find((x) => x !== t);
  return (
    <div class="rp-verdict">
      {left.length ? (
        <>
          <p>{plural(left.length, "step")} not read yet:</p>
          <ul>
            {left.map(({ s, k }) => (
              <li key={k}>
                <button type="button" class="linkish" onClick={() => onStep(k)}>
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p class="rp-all">
          <Check size={14} /> Every step is read.
        </p>
      )}
      {must > 0 && (
        <p class="rp-must">
          <Alert size={14} /> {plural(must, "must-fix note")} open for its
          agent.
        </p>
      )}
      <Judge
        stands={stands}
        lead={!(left.length || must)}
        onJudge={(k) => judgeHere(entry, review, k)}
      />
      {stands && (
        <p class="rp-next">
          {next ? (
            <button
              type="button"
              class="btn primary"
              onClick={() =>
                go({ view: "queue", entry: next.branches[0]!.entry })
              }
            >
              Next: <Ticks text={next.title} /> <Arrow size={14} />
            </button>
          ) : (
            <button
              type="button"
              class="btn"
              onClick={() => go({ view: "queue" })}
            >
              Nothing else waits for you: back to the queue
            </button>
          )}
        </p>
      )}
    </div>
  );
}

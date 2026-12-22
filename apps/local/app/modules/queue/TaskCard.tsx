import { signal } from "@preact/signals";
import { hash } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";

import { Badge } from "../../shared/bits";
import {
  Alert,
  Check,
  ChevronRight,
  CopyIcon,
  External,
  Message,
  Pencil,
  PrIcon,
  Tilde,
  X,
} from "../../shared/icons";
import { hit } from "../../shared/keys";
import { askId, askReady, canAsk, held, holdsOf } from "../../shared/queue";
import type { Clash } from "../../shared/queue";
import { readTasks, tasksHere } from "../../shared/tasks";
import { tip } from "../../shared/Tip";
import { ago, copy, plural } from "../../shared/util";
import {
  changeReview,
  dropNote,
  fill,
  fromHere,
  name,
  newSessionId,
  putNote,
  reviewed,
  sessionId,
  sessionList,
  sessionOpen,
  src,
  step,
  toast,
} from "../../store";
import type { Shown, Task, TaskPart } from "../../types";
import { CardTrees } from "../plus/TaskTree";
import { CheckDot } from "../prs/Prs";

/** Words with code between backticks, drawn as code. */
export const Ticks = ({ text }: { text: string }) => (
  <>
    {text
      .split(/`([^`]+)`/)
      .map((s, i) => (i % 2 ? <code key={i}>{s}</code> : s))}
  </>
);

/** How good a line of "Does it work" is, in a word or two; the look of each is task-card.css's. */
export const PROOF: Record<
  Shown["state"],
  { icon: ComponentChildren; words: (w: Shown) => string }
> = {
  ran: {
    icon: <Check size={12} />,
    words: ({ run }) => `ran ${ago(run!.at)}, passed`,
  },
  old: {
    icon: <Tilde size={12} />,
    words: ({ run }) => `passed ${ago(run!.at)}, on code that changed since`,
  },
  failed: {
    icon: <X size={12} />,
    words: ({ run }) => `failed ${ago(run!.at)}, exit ${run!.code}`,
  },
  said: { icon: <Message size={11} />, words: () => "your agent's word alone" },
  not: { icon: null, words: () => "not proven" },
};

/** A line of "Does it work": proven or not, by what run; pressed, what that run printed. */
function Line({ w }: { w: Shown }) {
  const { icon, words } = PROOF[w.state];
  const line = (
    <>
      <span class={`tc-mark ${w.state}`}>{icon}</span>
      <span class="tc-words">
        <span>
          <Ticks text={w.text} />
        </span>
        <span class="tc-how">{words(w)}</span>
      </span>
    </>
  );
  return w.run?.tail ? (
    <details class="tc-run">
      <summary class="tc-line">
        {line}
        <ChevronRight size={13} class="tc-chev" />
      </summary>
      <pre>
        $ {w.run.command}
        {"\n"}
        {w.run.tail}
      </pre>
    </details>
  ) : (
    <div class="tc-line">{line}</div>
  );
}

/** A question's note, one for each question of a task, so an answer said again takes its place. */
const noteOf = (entry: string, question: string) =>
  `n${hash(`${entry}\n${question}`)}`;

/** A must-fix for a change's agent, in the review session shown. */
function tell(id: string, entry: string, text: string) {
  const from = fromHere();
  return putNote({
    id,
    session: (sessionId.value ??= newSessionId()),
    entry,
    at: {},
    kind: "must-fix",
    text,
    created: new Date().toISOString(),
    ...(from && { from }),
  });
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The last answer's word to the agent, on its way or there. */
let told: Promise<void> = Promise.resolve();
/**
 * Answers a question of the card otherwise than its agent would go on with: a must-fix for the agent, as its work stands on the other
 * answer, in place of the one before it in any session; kept with your review once it's there, so the card says what the agent has.
 * No words take it back: the agent goes on as it said, told so if it did yours already. A step undo takes back. False when the agent
 * wasn't told.
 */
export async function answerWith(t: Task, question: string, text: string) {
  const { entry } = t.branches[0]!;
  const was = reviewed.value[entry]?.answers[question] ?? "";
  const words = text.trim();
  if (words === was) {
    return true;
  }
  const id = noteOf(entry, question);
  const own = t.card?.needs.find((n) => n.question === question)?.default;
  const send = async (now: string) => {
    const at = name.value;
    const before = await Promise.all(
      sessionList.value.map((s) => src.value.notes(at, s.id))
    );
    const did = before.flat().some((n) => n.id === id && n.resolved);
    await dropNote(id);
    let has = "";
    try {
      const answer = now || (did && `as you said after all: ${own}`);
      if (answer) {
        await tell(id, entry, `You asked: ${question}\nMy answer: ${answer}`);
        has = now;
      }
    } finally {
      changeReview({ answers: { [question]: has } }, entry);
    }
  };
  const say = (now: string) => {
    // One after another: an answer taken back at once waits for its note to be kept before it takes it away
    told = told.catch(() => {}).then(() => send(now));
    return told;
  };
  step(
    words ? `answered: ${question}` : `its agent's answer: ${question}`,
    () => say(was),
    () => say(words)
  );
  try {
    await say(words);
    return true;
  } catch (e) {
    toast(`Your agent wasn't told: ${why(e)}`);
    return false;
  }
}

/** A question of the card: what its agent goes on with if you say nothing, picked already; your own answer in its place, once you give one. */
function Question({
  t,
  question,
  answer,
}: {
  t: Task;
  question: string;
  answer: string;
}) {
  const yours = reviewed.value[t.branches[0]!.entry]?.answers[question];
  const [open, setOpen] = useState(false);
  // Its words stay in the field till the agent has them
  const send = async (text: string) => {
    if (await answerWith(t, question, text)) {
      setOpen(false);
    }
  };
  return (
    <li class="tc-ask">
      <p>
        <Ticks text={question} />
      </p>
      <div class={`tc-answer ${yours ? "off" : "on"}`}>
        <Check size={13} />
        <span>
          <Ticks text={answer} />
        </span>
        <span class="tc-how">
          {yours ? "its agent's" : "goes on with this if you say nothing"}
        </span>
      </div>
      {yours && !open && (
        <div class="tc-answer on yours">
          <Check size={13} />
          <span>{yours}</span>
          <span class="tc-how">yours, sent to your agent</span>
        </div>
      )}
      {open ? (
        <form
          class="tc-field"
          onSubmit={(e) => {
            e.preventDefault();
            void send(new FormData(e.currentTarget).get("answer") as string);
          }}
        >
          <input
            class="input"
            name="answer"
            autocomplete="off"
            defaultValue={yours ?? ""}
            placeholder="Your answer, then Enter"
            aria-label={`Your answer: ${question}`}
            ref={(el) => el?.focus()}
            onBlur={(e) => !e.currentTarget.value.trim() && setOpen(false)}
            onKeyDown={(e) => {
              if (hit(e, "close")) {
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
        </form>
      ) : (
        <button
          type="button"
          class="linkish tc-other"
          data-asks={yours ? undefined : ""}
          {...tip(
            yours
              ? "Change your answer; empty, your agent goes on with its own"
              : "Another answer: your agent changes it",
            "act"
          )}
          onClick={() => setOpen(true)}
        >
          <Pencil size={12} />
          {yours ? "Change it" : "Answer otherwise"}
        </button>
      )}
    </li>
  );
}

/** Whether asks are on their way: a second press meanwhile sends none twice. */
const asking = signal(false);
/** Asks the agent of each task for what's left of it, once, in a note on its branch in the review session; a step undo takes back. */
export async function askLeft(ts: readonly Task[]) {
  const asks = ts.filter(canAsk).map((t) => {
    const { entry } = t.branches[0]!;
    const id = `${askId(entry)}${Date.now().toString(36)}`;
    return { id, entry, text: askReady(t), title: t.title };
  });
  if (!asks.length || asking.value) {
    return;
  }
  asking.value = true;
  const send = async () => {
    const refused: string[] = [];
    for (const { id, entry, text, title } of asks) {
      // One the server won't take leaves the others theirs
      await tell(id, entry, text).catch((e: unknown) =>
        refused.push(`${title}: ${why(e)}`)
      );
    }
    await readTasks(true);
    return refused;
  };
  step(
    asks.length === 1
      ? `asked: ${asks[0]!.title}`
      : `asked ${asks.length} agents`,
    async () => {
      for (const { id } of asks) {
        await dropNote(id);
      }
      await readTasks(true);
    },
    send
  );
  try {
    const refused = await send();
    const sent = asks.length - refused.length;
    if (sent) {
      toast(
        `Asked${sent > 1 ? ` ${sent} agents` : ""}: ${sent > 1 ? "each ask" : "it"} waits in the review session until its agent answers`
      );
    }
    if (refused.length) {
      toast(
        `Not asked: ${refused[0]}${refused.length > 1 ? `, and ${refused.length - 1} more` : ""}`
      );
    }
  } finally {
    asking.value = false;
  }
}

/** When a task's agent was asked for what's left, and that it hasn't answered or what it said. */
function Told({ t }: { t: Task }) {
  const a = t.asked;
  return (
    a && (
      <p class="tc-asked faint">
        {a.answered ? (
          <>
            Its agent answered {ago(a.answered)}
            {a.reply && (
              <>
                : <Ticks text={a.reply.split("\n")[0]!} />
              </>
            )}
          </>
        ) : (
          <>
            Asked {ago(a.at)}, no answer yet: it waits in{" "}
            <button
              type="button"
              class="linkish"
              {...tip("Open it", "session")}
              onClick={() => (sessionOpen.value = true)}
            >
              the review session
            </button>
          </>
        )}
      </p>
    )
  );
}

/** What's left for its agent, and one press that asks for it. */
function LeftList({ t }: { t: Task }) {
  return (
    <section class="tc-s tc-left">
      <h3>Not ready yet</h3>
      <ul>
        {t.left.map((l) => (
          <li key={l.text}>
            {l.items?.length ? (
              <details>
                <summary>
                  {l.text} <ChevronRight size={12} class="tc-chev" />
                </summary>
                <ul>
                  {l.items.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </details>
            ) : (
              l.text
            )}
          </li>
        ))}
      </ul>
      <Told t={t} />
      {canAsk(t) && (
        <button
          type="button"
          class="btn small primary"
          disabled={asking.value}
          {...tip("A note in the session: settle each of these", "act")}
          onClick={() => void askLeft([t])}
        >
          <Message size={14} /> Ask {t.asked ? "again" : "its agent"}
        </button>
      )}
    </section>
  );
}

/** The card, or the runs behind it, asked of its agent in a press, said quietly: with nothing else left, the task is yours until you ask. */
function AskCard({ t, what }: { t: Task; what: string }) {
  return (
    !held(t) &&
    canAsk(t) && (
      <button
        type="button"
        class="linkish"
        disabled={asking.value}
        {...tip(`A note in the session: ${t.left[0]!.how}`, "act")}
        onClick={() => void askLeft([t])}
      >
        {what}
      </button>
    )
  );
}

const STATE = { open: "", draft: "draft", merged: "merged", closed: "closed" };

/** A task's part in one repo: its PR, one press from GitHub, with its state, checks and lines; or its branch, with no PR yet. */
function Part({ p }: { p: TaskPart }) {
  const { pr } = p;
  const words = (
    <>
      <span class="ix-state" data-pr={pr?.number ? pr.state : undefined}>
        <PrIcon state={pr?.number ? pr.state : "draft"} />
      </span>
      <b>{p.name}</b>
      {pr?.number ? (
        <span class="num">#{pr.number}</span>
      ) : (
        <span class="faint">no PR yet</span>
      )}
      {pr?.number && STATE[pr.state as keyof typeof STATE] && (
        <span class="faint">{pr.state}</span>
      )}
      {pr?.merge === "conflicts" && <Badge tone="red">conflicts</Badge>}
      {pr?.state !== "merged" && <CheckDot c={pr?.checks} />}
      <span class="tc-lines num">
        <span class="plus">+{p.added}</span>{" "}
        <span class="minus">−{p.removed}</span>
      </span>
    </>
  );
  return pr?.url ? (
    <a
      class="tc-part"
      href={pr.url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${pr.title}: open it on GitHub`}
    >
      {words}
      <External size={12} />
    </a>
  ) : (
    <div class="tc-part" title={p.branch}>
      {words}
    </div>
  );
}

const Titled = ({ t }: { t: Task }) => (
  <button
    type="button"
    class="linkish"
    onClick={() => fill({ entry: t.branches[0]!.entry })}
  >
    <Ticks text={t.title} />
  </button>
);

/** What a task collides over, said once: with the task it meets there, or, folded, with each of them. */
function Meets({ files, number, tasks, opens }: Clash & { opens?: boolean }) {
  const over =
    files.length === 1
      ? files[0]!.split("/").at(-1)!
      : plural(files.length, number ? "migration" : "file");
  const how = (
    <span class="tc-how" title={files.join("\n")}>
      {number ? "the same number on" : "the same lines in"} {over}
    </span>
  );
  return tasks.length === 1 ? (
    <span>
      Collides with <Titled t={tasks[0]!} />
      {how}
    </span>
  ) : (
    <details open={opens}>
      <summary>
        Collides with {tasks.length} tasks{" "}
        <ChevronRight size={12} class="tc-chev" />
        {how}
      </summary>
      <ul>
        {tasks.map((x) => (
          <li key={x.id}>
            <Titled t={x} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** What merges before it and what it collides with, each one press from its own card, a clash in docs folded last; else any order. */
function Order({ t }: { t: Task }) {
  const { after, code, docs } = holdsOf(t, tasksHere()?.tasks ?? []);
  const why = (id: string) => t.card?.order.find((o) => o.after === id)?.why;
  const keyOf = (c: Clash) => `${c.number}${c.files[0]}`;
  return (
    <section class="tc-s">
      <h3>Merge order</h3>
      {after.length || code.length ? (
        <ul class="tc-order">
          {after.map((x) => (
            <li key={x.id}>
              <span>
                After <Titled t={x} />
                {why(x.id) && `: ${why(x.id)}`}
              </span>
            </li>
          ))}
          {code.map((c) => (
            <li key={keyOf(c)}>
              <Alert size={13} />
              <Meets {...c} />
            </li>
          ))}
        </ul>
      ) : (
        <p class="faint">Any order.</p>
      )}
      {docs.length > 0 && (
        <details class="tc-docs">
          <summary>
            {plural(
              docs.reduce((n, c) => n + c.files.length, 0),
              "doc"
            )}{" "}
            to merge by hand <ChevronRight size={12} class="tc-chev" />
          </summary>
          <ul class="tc-order">
            {docs.map((c) => (
              <li key={keyOf(c)}>
                <Meets {...c} opens={docs.length === 1} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/**
 * A task as its reviewer reads it first (ADR-133): what it does, what it asks, and where it is, its trees across the repos with what
 * the change touches (ADR-137); beside them whether it works, its PRs and what merges before it. What's left for its agent is on top
 * while anything is. The queue shows it whole; Review+ opens on it, its trees down the side there (`trees`).
 */
export function TaskCard({ t, trees = true }: { t: Task; trees?: boolean }) {
  const { card } = t;
  return (
    <div class="tcard">
      <div class="tc-main">
        {held(t) && <LeftList t={t} />}
        <section class="tc-s">
          <h3>What it does</h3>
          {(card || t.lead) && (
            <p class="tc-does">
              <Ticks text={card?.does ?? t.lead!} />
            </p>
          )}
          {!card && (
            <p class="faint">
              {t.lead ? "From its PR, no card yet." : "No card yet."}{" "}
              <AskCard t={t} what="Ask for one" />
            </p>
          )}
          {t.old && (
            <p class="faint">
              The card was written before the last commit: it may have moved on.
            </p>
          )}
        </section>
        {!!card?.needs.length && (
          <section class="tc-s">
            <h3>Needs you</h3>
            <ul class="tc-asks">
              {card.needs.map((n) => (
                <Question
                  key={`${t.id}${n.question}`}
                  t={t}
                  question={n.question}
                  answer={n.default}
                />
              ))}
            </ul>
          </section>
        )}
        {trees && <CardTrees t={t} />}
      </div>
      <aside class="tc-side">
        {card && (
          <section class="tc-s">
            <h3>Does it work</h3>
            <div class="tc-works">
              {t.works.map((w) => (
                <Line key={w.text} w={w} />
              ))}
            </div>
            <p class="faint">
              <AskCard t={t} what="Ask for its runs" />
            </p>
          </section>
        )}
        <section class="tc-s">
          <h3>{plural(t.parts.length, "repo")}</h3>
          <div class="tc-parts">
            {t.parts.map((p) => (
              <Part key={`${p.repo}${p.branch}`} p={p} />
            ))}
          </div>
        </section>
        <Order t={t} />
        {card && card.reviews.length > 0 && (
          <section class="tc-s">
            <h3>Reviews</h3>
            <ul>
              {card.reviews.map((r) => (
                <li key={r.by}>
                  {r.by}: {r.found} found, {r.fixed} fixed
                  {r.text && <span class="tc-how">{r.text}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {card?.session && (
          <section class="tc-s">
            <h3>Talk to its agent</h3>
            <button
              type="button"
              class="tc-copy mono"
              {...tip("Copy the command that opens its session again")}
              onClick={() =>
                void copy(`claude --resume ${card.session}`).then(() =>
                  toast("Copied: run it in the repo's folder")
                )
              }
            >
              <span>claude --resume {card.session}</span>
              <CopyIcon size={13} />
            </button>
          </section>
        )}
      </aside>
    </div>
  );
}

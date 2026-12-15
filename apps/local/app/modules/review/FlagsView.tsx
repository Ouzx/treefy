import type { Flag, Review } from "@treefy/core";
import { Fragment } from "preact";
import { useMemo } from "preact/hooks";

import {
  body as prBody,
  quiet,
  unanswered,
  WORD,
} from "../../../../cli/shared/body";
import { Badge, Empty } from "../../shared/bits";
import { flagWords, KIND_ORDER, KINDS } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { FlowTree } from "../../shared/FlowTree";
import { Check, Flag as FlagIcon, Message, PathIcon } from "../../shared/icons";
import { hit } from "../../shared/keys";
import { prAsk } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { plural } from "../../shared/util";
import {
  answers,
  askAgent,
  patch,
  setAnswer,
  toast,
  writeNote,
} from "../../store";
import { ViewHelp } from "./MapView";
import { LOOSE, nextFlag } from "./Review";

/** The PR body treefy writes, each flag's line with your answer after its arrow, as the PR carries them. */
export function withAnswers(review: Review, a: Record<string, string>) {
  const lines = prBody(review).split("\n");
  const by = new Map(
    review.flags.map((f) => [`- ${quiet(f.text)}`, a[f.text]?.trim()])
  );
  return lines.map((l) => (by.get(l) ? `${l} → ${by.get(l)}` : l)).join("\n");
}

/**
 * The PR body as GitHub shows it: each flow's tree as the app draws a tree's diff, its changed sections, and the flags answered;
 * with `onFile`, the changed files, each a press away (the PR view's, ADR-118).
 */
export function PrBody({
  review,
  views,
  answers: a,
  names,
  onFile,
}: {
  review: Review;
  views: DocView[];
  answers: Record<string, string>;
  names: Map<string, Map<string, string>>;
  onFile?: (path: string) => void;
}) {
  return (
    <div class="prbody">
      {review.docs.length > 0 && <h2>Flow</h2>}
      {review.docs.map((d) => {
        const v = views.find((x) => x.doc.path === d.path);
        return (
          <section key={d.path} class="prb-flow">
            <h3>
              <span class="mono">{d.path}</span>: {d.title}{" "}
              <span class="faint">
                ({d.status}
                {d.from ? ` from ${d.from}` : ""})
              </span>
            </h3>
            {v && (
              <FlowTree
                tree={v.m.tree}
                doc={d.path}
                decor={(x) => ({ changed: v.changed.includes(x) })}
                dense
              />
            )}
            {d.sections
              .filter((x) => x.change)
              .map((x) => (
                <Fragment key={x.heading}>
                  <h4>
                    {x.heading || "(under the tree)"}{" "}
                    <span class="faint">({WORD[x.change!]})</span>
                  </h4>
                  <pre class="prb-diff">
                    {x.lines.map((l, i) => (
                      <span
                        key={i}
                        class={l[0] === "+" ? "add" : l[0] === "-" ? "del" : ""}
                      >
                        {l}
                        {"\n"}
                      </span>
                    ))}
                  </pre>
                </Fragment>
              ))}
          </section>
        );
      })}
      <h2>Flags</h2>
      {review.flags.length ? (
        <ul class="prb-flags">
          {review.flags.map((f) => {
            const said = a[f.text]?.trim();
            return (
              <li key={f.text}>
                {flagWords(f, "doc" in f ? names.get(f.doc) : undefined)}
                {said ? (
                  <>
                    {" "}
                    → <b>{said}</b>
                  </>
                ) : (
                  <>
                    {" "}
                    <Badge tone="amber">unanswered</Badge>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>None.</p>
      )}
      <h2>Changed files</h2>
      {onFile ? (
        <ul class="prb-files">
          {review.files.map((f) => {
            const lines = f.hunks.flatMap((h) => h.lines);
            return (
              <li key={f.path}>
                <button
                  type="button"
                  class="linkish"
                  data-file={f.path}
                  onClick={() => onFile(f.path)}
                  title="Open it in Diff"
                >
                  <PathIcon path={f.path} size={14} />
                  <span class="mono">{f.path}</span>
                </button>
                <span class="num">
                  <span class="plus">
                    +{lines.filter((l) => l[0] === "+").length}
                  </span>{" "}
                  <span class="minus">
                    −{lines.filter((l) => l[0] === "-").length}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="faint">
          <span class="mono">treefy files</span> fills it in once the PR is
          open: the files as a tree, each linked to its hunk.
        </p>
      )}
    </div>
  );
}

/** Each flag with a place to answer it, and the PR body that carries the answers. */
export function FlagsView({
  review,
  views,
}: {
  review: Review;
  views: DocView[];
}) {
  const a = answers.value;
  const names = new Map(views.map((v) => [v.doc.path, v.m.names]));
  const text = useMemo(() => withAnswers(review, a), [review, a]);
  const open = unanswered(review, text);
  const jump = (f: Flag) =>
    "node" in f
      ? patch({
          mode: "split",
          doc: f.doc,
          node: f.node,
          file: undefined,
          hunk: undefined,
        })
      : "file" in f
        ? patch({
            mode: "split",
            doc: LOOSE,
            file: f.file,
            hunk: f.hunks[0] ?? -1,
            node: undefined,
          })
        : patch({
            mode: "split",
            doc: f.doc,
            node: undefined,
            file: undefined,
            hunk: undefined,
          });
  return (
    <div class="flags">
      <ViewHelp
        id="flags"
        what={
          <>
            Flags are the questions treefy asks so nothing in a change slips
            past its flows: code no node explains, a node changed with nothing
            behind it, a reference to code that is gone, a doc the root tree
            can't reach, another worktree on the same doc.
          </>
        }
        steps={[
          <>Read each flag; Show takes you to it in Flows.</>,
          <>
            Fix it, in the tree doc or the code (your agent can), or answer it
            in a line: why it's fine, or what will fix it.
          </>,
          <>
            Add the PR body to the review session: your agent answers what's
            still open, keeping your answers, and opens or updates the PR with
            it. <span class="mono">treefy check</span> passes it once every flag
            is answered.
          </>,
        ]}
      />
      <div class="flags-in">
        <div>
          {review.flags.length === 0 && (
            <Empty icon={<Check size={20} />} title="No flags">
              Every code change has a node that explains it, and every changed
              node has code behind it.
            </Empty>
          )}
          {KIND_ORDER.filter((k) => review.flags.some((f) => f.kind === k)).map(
            (k) => (
              <div class="fgroup" key={k}>
                <div class="gh">
                  <h3>{k}</h3>
                  <Badge tone={KINDS[k].tone}>
                    {review.flags.filter((f) => f.kind === k).length}
                  </Badge>
                  <p>{KINDS[k].about}</p>
                </div>
                <div class="card">
                  {review.flags
                    .filter((f) => f.kind === k)
                    .map((f) => (
                      <div class="fitem" key={f.text} data-flag={f.text}>
                        <div class="ft">
                          <span
                            style={{
                              color: `var(--${KINDS[k].tone === "blue" ? "accent" : KINDS[k].tone})`,
                              marginTop: "2px",
                            }}
                          >
                            <FlagIcon size={14} />
                          </span>
                          <span class="tx">
                            {"doc" in f && (
                              <span
                                class="mono faint"
                                style={{ fontSize: "var(--text-sm)" }}
                              >
                                {f.doc} ›{" "}
                              </span>
                            )}
                            {flagWords(
                              f,
                              "doc" in f ? names.get(f.doc) : undefined
                            )}
                          </span>
                          <button
                            type="button"
                            class="btn small ghost"
                            onClick={() => jump(f)}
                            {...tip("Show where it is", "showFlag")}
                          >
                            Show
                          </button>
                          <button
                            type="button"
                            class="iconbtn sm"
                            title="Add it to the review session"
                            aria-label="Add the flag to the review session"
                            onClick={() =>
                              writeNote(
                                "node" in f
                                  ? {
                                      doc: f.doc,
                                      node:
                                        names.get(f.doc)?.get(f.node) ?? f.node,
                                    }
                                  : "file" in f
                                    ? { file: f.file }
                                    : { doc: f.doc }
                              )
                            }
                          >
                            <Message size={14} />
                          </button>
                        </div>
                        <div class="ans">
                          <span class="arrow">→</span>
                          <input
                            class="input"
                            placeholder="Your answer: why it's fine, or what will fix it; Enter goes to the next one"
                            value={a[f.text] ?? ""}
                            onInput={(e) =>
                              setAnswer(f.text, e.currentTarget.value)
                            }
                            onKeyDown={(e) => {
                              if (e.isComposing) {
                                return;
                              }
                              // Shift and Enter shows where it is; Enter goes on to the next
                              if (hit(e, "showFlag")) {
                                e.preventDefault();
                                jump(f);
                              } else if (e.key === "Enter" && !e.shiftKey) {
                                e.currentTarget.blur();
                                nextFlag(review, false, f.text);
                              }
                            }}
                            aria-label={`Answer to: ${f.text}`}
                          />
                          {a[f.text]?.trim() && (
                            <span style={{ color: "var(--green)" }}>
                              <Check size={14} />
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )
          )}
        </div>
        <div class="card pr">
          <div class="ph">
            <h3>PR body</h3>
            {open.length ? (
              <Badge tone="amber">
                {plural(open.length, "flag")} unanswered
              </Badge>
            ) : (
              <Badge tone="green">
                <Check size={11} /> passes treefy check
              </Badge>
            )}
            <button
              type="button"
              class="btn small"
              style={{ marginLeft: "auto" }}
              {...tip(
                "A note to your agent: answer the open flags, keeping yours, and open or update the PR with this body"
              )}
              onClick={() =>
                void askAgent(prAsk(review, a)).then(
                  () =>
                    toast(
                      "Added to the review session: your agent reads it with treefy notes"
                    ),
                  (e: unknown) =>
                    toast(
                      `The note wasn't saved: ${e instanceof Error ? e.message : String(e)}`
                    )
                )
              }
            >
              <Message size={14} /> Add to the review session
            </button>
          </div>
          <div
            class="muted"
            style={{ padding: "0 16px 12px", fontSize: "var(--text-md)" }}
          >
            As GitHub shows it: the flows with their changes marked, their
            changed sections, and the flags with your answers, as{" "}
            <span class="mono">treefy review --body</span> writes them.
          </div>
          <PrBody review={review} views={views} answers={a} names={names} />
        </div>
      </div>
    </div>
  );
}

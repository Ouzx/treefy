import { answered } from "@treefy/core";
import type { Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { Badge } from "../../shared/bits";
import type { DocView } from "../../shared/derive";
import { FlowTree } from "../../shared/FlowTree";
import { Check, External, PullRequest, X } from "../../shared/icons";
import { prParts } from "../../shared/md";
import { prsHere } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { plural } from "../../shared/util";
import { answers, go, loadMessage, messages, name, src } from "../../store";
import type { Entry, Pr } from "../../types";
import { WORD } from "../prs/Prs";
import { PrBody } from "./FlagsView";
import { openPr } from "./Review";

/**
 * The PR, as GitHub's own page opens on it (ADR-118): its description as its author wrote it, read from GitHub, as Markdown, its
 * fenced trees drawn as the app draws trees, the sections treefy writes left out (ADR-122); then treefy's part, the flows it changes
 * as diff trees, the flags each with its answer, the description's where it gives one, and the changed files, each opening in Diff.
 * A branch with no PR says so, and still shows treefy's part.
 */
export function PrView({
  review,
  views,
  entry,
  onClose,
}: {
  review: Review;
  views: DocView[];
  entry?: Entry;
  /** Back to the view it was opened from. */
  onClose: () => void;
}) {
  const pr = entry && prsHere().get(entry.id);
  const shown = usePrBody(pr);
  const id = entry?.id ?? "";
  // The review message its agent saved for this change, if any: shown in place of the PR's description (round 17)
  useEffect(() => void (id && loadMessage(id)), [id]);
  const msg = messages.value.get(id);
  // Each flag's answer: the description's, else the one written here
  const a = { ...answers.value, ...answered(review, shown ?? "") };
  const names = new Map(views.map((v) => [v.doc.path, v.m.names]));
  // A flag with no answer of its own: the PR body it would write leaves it unanswered (PrView.test.ts)
  const open = review.flags.filter((f) => !a[f.text]?.trim());
  const tag = msg && (
    <span
      class="prd-msg"
      {...tip(
        "Its agent's message for this review, in place of the PR's description: Diff shows the PR's"
      )}
    >
      Review message
    </span>
  );
  return (
    <div class="prview">
      <div class="prview-in">
        <section class="card prd">
          <div class="prd-head">
            <PullRequest size={16} />
            {pr ? (
              <>
                <span class="prd-title">
                  <span class="faint">#{pr.number}</span> {pr.title}
                </span>
                <span class="prd-facts">
                  <span class={`pdot ${pr.state}`} /> {WORD[pr.state]}
                  {pr.author && ` · ${pr.author}`} ·{" "}
                  <span class="mono">
                    {pr.head} → {pr.base}
                  </span>
                </span>
                {tag}
                {pr.url && (
                  <button
                    type="button"
                    class="btn small ghost prd-gh"
                    onClick={() => openPr(pr.url)}
                    {...tip("Open its PR on GitHub", "github")}
                  >
                    <External size={13} /> GitHub
                  </button>
                )}
              </>
            ) : (
              <>
                <span class="prd-title">
                  {entry?.label ?? "This change"}{" "}
                  <span class="faint">has no PR yet</span>
                </span>
                {tag}
              </>
            )}
            {/* Its way out, as the mouse's back button is: to the view it was opened from (round 17) */}
            <button
              type="button"
              class="iconbtn prd-close"
              aria-label="Close the PR view"
              {...tip(
                "Close the PR view, back to the view before it; the mouse's back button does it too"
              )}
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </div>
          <div class="prd-body article prose mdv">
            {msg ? (
              <Md text={msg.text} entry={id} />
            ) : pr ? (
              src.value.prBody ? (
                <PrText text={shown} entry={id} />
              ) : (
                <p class="faint">
                  This page holds no description: treefy app reads it from
                  GitHub.
                </p>
              )
            ) : (
              <p>
                Its PR opens with treefy's part below as its body: the flows it
                changes, the flags answered, the files.
              </p>
            )}
          </div>
        </section>
        <section class="card pr prt">
          <div class="ph">
            <h3>treefy's part</h3>
            {open.length ? (
              <Badge tone="amber">
                {plural(open.length, "flag")} unanswered
              </Badge>
            ) : (
              <Badge tone="green">
                <Check size={11} /> passes treefy check
              </Badge>
            )}
          </div>
          <PrBody
            review={review}
            views={views}
            answers={a}
            names={names}
            onFile={(path) => {
              const f = review.files.find((x) => x.path === path);
              go({
                view: "diff",
                entry: id,
                file: path,
                hunk: f?.hunks.length ? 0 : -1,
              });
            }}
          />
        </section>
      </div>
    </div>
  );
}

/**
 * A PR's description as its author wrote it, read from GitHub through the server (ADR-118): the copy it kept at once, the one read
 * behind it when it differs; undefined while it's read or with no PR, null when it couldn't be read. Review's PR view and Diff's.
 */
export function usePrBody(pr: Pr | undefined) {
  const at = name.value;
  const [body, setBody] = useState<{ n: number; text: string | null }>();
  useEffect(() => {
    const n = pr?.number;
    if (!n || !src.value.prBody) {
      return;
    }
    const put = (text: string | null) =>
      name.value === at && setBody({ n, text });
    src.value.prBody(at, n, put).then(put, () => put(null));
  }, [at, pr?.number]);
  return pr && body && body.n === pr.number ? body.text : undefined;
}

/** A PR's description as it's read: a line while it's read or when it couldn't be, else its Markdown. */
export const PrText = ({
  text,
  entry,
}: {
  text: string | null | undefined;
  entry: string;
}) =>
  text === undefined ? (
    <p class="faint">Reading its description from GitHub…</p>
  ) : text === null ? (
    <p class="faint">Its description couldn't be read from GitHub.</p>
  ) : (
    <Md text={text} entry={entry} />
  );

/**
 * Markdown as a PR's description reads (ADR-122): through the app's renderer, treefy's own sections left out, its fenced trees drawn
 * as the app draws trees; a code reference, in a tree or the prose, opens its file on the change's side.
 */
function Md({ text, entry }: { text: string; entry: string }) {
  const md = useMemo(() => prParts(text), [text]);
  const toFile = (file: string, line?: number, symbol?: string) =>
    go({ view: "files", file, line, symbol, entry, side: "head" });
  if (!md.length) {
    return <p class="faint">No description.</p>;
  }
  return (
    <div
      class="md-parts"
      onClick={(e) => {
        const ref = (e.target as HTMLElement).closest<HTMLElement>(
          "[data-path]"
        );
        if (ref) {
          const { path, line, symbol } = ref.dataset;
          toFile(path!, line ? Number(line) : undefined, symbol);
        }
      }}
    >
      {md.map((p, i) =>
        "tree" in p ? (
          <div class="treecard" key={i}>
            <FlowTree
              tree={model(p.tree).tree}
              onRef={(pl) => toFile(pl.path, pl.line, pl.symbol)}
            />
          </div>
        ) : (
          <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
        )
      )}
    </div>
  );
}

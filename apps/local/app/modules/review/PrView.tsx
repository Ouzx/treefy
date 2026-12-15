import type { Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { answered } from "../../../../cli/shared/body";
import { Badge } from "../../shared/bits";
import type { DocView } from "../../shared/derive";
import { FlowTree } from "../../shared/FlowTree";
import { Check, External, PullRequest } from "../../shared/icons";
import { prParts } from "../../shared/md";
import { tip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { plural } from "../../shared/util";
import { answers, go, name, src } from "../../store";
import type { Entry } from "../../types";
import { WORD } from "../prs/Prs";
import { prsHere } from "../shell/Shell";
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
}: {
  review: Review;
  views: DocView[];
  entry?: Entry;
}) {
  const pr = entry && prsHere().get(entry.id);
  const at = name.value;
  // Its description: the copy the server kept at once, the one read behind it when it differs; null when it couldn't be read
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
  const shown = pr && body && body.n === pr.number ? body.text : undefined;
  const md = useMemo(() => (shown ? prParts(shown) : []), [shown]);
  // Each flag's answer: the description's, else the one written here
  const a = { ...answers.value, ...answered(review, shown ?? "") };
  const names = new Map(views.map((v) => [v.doc.path, v.m.names]));
  // A flag with no answer of its own: the PR body it would write leaves it unanswered (PrView.test.ts)
  const open = review.flags.filter((f) => !a[f.text]?.trim());
  const id = entry?.id ?? "";
  // A code reference in the description opens its file on the change's side
  const onProse = (e: MouseEvent) => {
    const ref = (e.target as HTMLElement).closest<HTMLElement>("[data-path]");
    if (ref) {
      go({
        view: "files",
        file: ref.dataset.path!,
        line: ref.dataset.line ? Number(ref.dataset.line) : undefined,
        symbol: ref.dataset.symbol,
        entry: id,
        side: "head",
      });
    }
  };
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
              <span class="prd-title">
                {entry?.label ?? "This change"}{" "}
                <span class="faint">has no PR yet</span>
              </span>
            )}
          </div>
          <div
            class="prd-body article prose mdv"
            onClick={onProse as unknown as (e: Event) => void}
          >
            {pr ? (
              src.value.prBody ? (
                shown === undefined ? (
                  <p class="faint">Reading its description from GitHub…</p>
                ) : shown === null ? (
                  <p class="faint">
                    Its description couldn't be read from GitHub.
                  </p>
                ) : md.length ? (
                  md.map((p, i) =>
                    "tree" in p ? (
                      <div class="treecard" key={i}>
                        <FlowTree
                          tree={model(p.tree).tree}
                          onRef={(pl) =>
                            go({
                              view: "files",
                              file: pl.path,
                              line: pl.line,
                              symbol: pl.symbol,
                              entry: id,
                              side: "head",
                            })
                          }
                        />
                      </div>
                    ) : (
                      <div
                        key={i}
                        dangerouslySetInnerHTML={{ __html: p.html }}
                      />
                    )
                  )
                ) : (
                  <p class="faint">No description.</p>
                )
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

import { answered } from "@treefy/core";
import type { Review } from "@treefy/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { Badge } from "../../shared/bits";
import type { DocView } from "../../shared/derive";
import { FlowTree } from "../../shared/FlowTree";
import { Check, External, PullRequest, X } from "../../shared/icons";
import { prParts } from "../../shared/md";
import { openRef, openRefAt } from "../../shared/named";
import { PrRefs } from "../../shared/PrMark";
import { prsHere, standingOf } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { plural } from "../../shared/util";
import {
  answers,
  go,
  here,
  loadMessage,
  messages,
  name,
  src,
  writeNote,
  reviews,
} from "../../store";
import type { Anchor, Entry, Pr } from "../../types";
import { placeOf } from "../session/Mention";
import { PrBody } from "./FlagsView";
import { openPr } from "./Review";

/** A PR's description as a place for a note: the PR's. */
export const descriptionOf = (pr: Pr) =>
  JSON.stringify({
    pr: pr.id,
    text: "description",
  } satisfies Anchor);

/** The description or review message heading what a view shows, whole: what F notes with nothing picked. */
export const textInView = (view: Element | null | undefined) => {
  const el = [
    ...(view?.querySelectorAll(
      ".prd-body[data-at], .dmsg[open] > .dmsg-body"
    ) ?? []),
  ].find((x) => {
    const r = x.getBoundingClientRect();
    return (
      r.bottom > view!.getBoundingClientRect().top + 48 && r.top < innerHeight
    );
  });
  return el && placeOf(el);
};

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
  const id = entry?.id ?? "";
  const prs = prsHere().get(id) ?? [];
  const texts = usePrBodies(prs);
  // The review message its agent saved for this change, if any: shown in place of the PR's description (round 17)
  useEffect(() => void (id && loadMessage(id)), [id]);
  const msg = messages.value.get(id);
  // Each flag's answer: its repo's description's, else the one written here
  const a = {
    ...answers.value,
    ...answered(
      review,
      Object.fromEntries(prs.map((p, i) => [p.repo ?? "", texts[i] ?? ""]))
    ),
  };
  const names = new Map(views.map((v) => [v.doc.path, v.m.names]));
  // F, with no words picked, notes the text in view whole
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    here.note = () => writeNote(textInView(page.current));
    return () => void (here.note = undefined);
  }, []);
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
    <div class="prview" ref={page}>
      <div class="prview-in">
        {/* A task's PRs, one in each repo, one after the other; its agent's message in the first one's place */}
        {(prs.length ? prs : [undefined]).map((pr, i) => (
          <section class="card prd" key={`${pr?.repo}#${pr?.number}`}>
            <div class="prd-head">
              {pr ? (
                <>
                  <span class="prd-title">
                    <span class="faint">
                      <PrRefs prs={[pr]} named={prs.length > 1} size={16} />
                    </span>{" "}
                    {pr.title}
                  </span>
                  <span class="prd-facts">
                    {standingOf(pr).words}
                    {pr.author && ` · ${pr.author}`} ·{" "}
                    <span class="mono">
                      {pr.head} → {pr.base}
                    </span>
                  </span>
                </>
              ) : (
                <span class="prd-title">
                  <PullRequest size={16} /> {entry?.label ?? "This change"}{" "}
                  <span class="faint">has no PR yet</span>
                </span>
              )}
              {!i && tag}
              {pr?.url && (
                <button
                  type="button"
                  class="btn small ghost prd-gh"
                  onClick={() => openPr(pr.url)}
                  {...(i
                    ? tip("Open its PR on GitHub")
                    : tip("Open its PR on GitHub", "github"))}
                >
                  <External size={13} /> GitHub
                </button>
              )}
              {/* Its way out, as the mouse's back button is: to the view it was opened from (round 17) */}
              {!i && (
                <button
                  type="button"
                  class="iconbtn prd-close"
                  aria-label="Close the PR view"
                  {...tip(
                    "Close the PR view, back to the view before it; the mouse's back button does it too",
                    "description"
                  )}
                  onClick={onClose}
                >
                  <X size={15} />
                </button>
              )}
            </div>
            <div
              class="prd-body article prose mdv"
              data-at={
                msg && !i
                  ? JSON.stringify({
                      pr: id.startsWith("branch:") ? id : undefined,
                      text: "message",
                    } satisfies Anchor)
                  : pr && src.value.prBody
                    ? descriptionOf(pr)
                    : undefined
              }
            >
              {msg && !i ? (
                <Md text={msg.text} entry={id} />
              ) : pr ? (
                src.value.prBody ? (
                  <PrText text={texts[i]} entry={id} repo={pr.repo} />
                ) : (
                  <p class="faint">
                    This page holds no description: treefy app reads it from
                    GitHub.
                  </p>
                )
              ) : (
                <p>
                  Its PR opens with treefy's part below as its body: the flows
                  it changes, the flags answered, the files.
                </p>
              )}
            </div>
          </section>
        ))}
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
 * PRs' descriptions as their authors wrote them, read from GitHub through the server (ADR-118): the copy it kept at once, the one read
 * behind it when it differs; undefined while one is read, null when it couldn't be. Review's PR view and Diff's.
 */
export function usePrBodies(prs: readonly Pr[]) {
  const at = name.value;
  const [bodies, setBodies] = useState<Readonly<Record<string, string | null>>>(
    {}
  );
  const idOf = (p: Pr) => `${at} ${p.repo ?? ""}#${p.number}`;
  useEffect(() => {
    for (const p of prs) {
      const put = (text: string | null) =>
        setBodies((was) => ({ ...was, [idOf(p)]: text }));
      void src.value.prBody?.(at, p, put).then(put, () => put(null));
    }
  }, [prs.map(idOf).join("\n")]);
  return prs.map((p) => bodies[idOf(p)]);
}

/** A PR's description as it's read: a line while it's read or when it couldn't be, else its Markdown. */
export const PrText = ({
  text,
  entry,
  repo,
}: {
  text: string | null | undefined;
  entry: string;
  /** The repo its PR is in, by its path from the workspace's top. */
  repo?: string;
}) =>
  text === undefined ? (
    <p class="faint">Reading its description from GitHub…</p>
  ) : text === null ? (
    <p class="faint">Its description couldn't be read from GitHub.</p>
  ) : (
    <Md text={text} entry={entry} repo={repo} />
  );

/**
 * Markdown as a PR's description reads (ADR-122): through the app's renderer, treefy's own sections left out, its fenced trees drawn
 * as the app draws trees; a code reference, in a tree or the prose, opens its file on the change's side.
 */
function Md({
  text,
  entry,
  repo = "",
}: {
  text: string;
  entry: string;
  repo?: string;
}) {
  const md = useMemo(() => prParts(text), [text]);
  // Its paths are its own repo's, from that repo's top
  const from = repo ? `${repo}/.` : ".";
  const there = { entry, side: "head" as const };
  if (!md.length) {
    return <p class="faint">No description.</p>;
  }
  return (
    <div
      class="md-parts"
      onClick={(e) => openRefAt(from, e, there, reviews.value.get(entry))}
    >
      {md.map((p, i) =>
        "tree" in p ? (
          <div class="treecard" key={i}>
            <FlowTree
              tree={model(p.tree).tree}
              onRef={(pl) =>
                void openRef(from, pl, there, reviews.value.get(entry))
              }
            />
          </div>
        ) : (
          <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
        )
      )}
    </div>
  );
}

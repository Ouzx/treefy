import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { FlowTree } from "../../shared/FlowTree";
import { Letter, X } from "../../shared/icons";
import { prParts } from "../../shared/md";
import { useLayer } from "../../shared/Modal";
import { openRefAt } from "../../shared/named";
import { PrRefs } from "../../shared/PrMark";
import { tip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { loadMessage, messages, name, reviews, src } from "../../store";
import type { Anchor, Pr } from "../../types";
import { placeOf } from "../session/Mention";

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

/** A part of a change's message: its PR's description, in one of its repos, or, in the first one's place, what its agent wrote for this review. */
interface Told {
  pr?: Pr;
  /** Its agent's own message for the review (treefy message). */
  own?: string;
}

/** A change's message, its agent's for this review or its PRs' descriptions; none where it has neither. */
export function useMessage(entry: string, prs: readonly Pr[]): Told[] {
  useEffect(() => void (entry && loadMessage(entry)), [entry]);
  const own = messages.value.get(entry)?.text;
  return prs.length && (src.value.prBody || own !== undefined)
    ? prs.map((pr, i) => (i ? { pr } : { pr, own }))
    : own === undefined
      ? []
      : [{ own }];
}

/**
 * The change's message, at the page's bottom right (ADR-159): a small handle there, beside what you read and over nothing of it, opens it
 * over the page's corner, and it closes to the same spot, by the handle, its key or Esc, never by itself, nor opens so. A part for each
 * repo the change has a PR in; a long one scrolls in its own room.
 */
export function Message({
  parts,
  entry,
  open,
  onOpen,
}: {
  parts: readonly Told[];
  entry: string;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  useLayer(open, () => onOpen(false));
  return parts.length ? (
    <aside class="rcorner" aria-label="The change's message">
      <button
        type="button"
        class="iconbtn rtell"
        aria-expanded={open}
        aria-label={open ? "Close the message" : "Read the message"}
        {...tip(
          open
            ? "Close the message"
            : parts.some((x) => x.own === undefined)
              ? "What the PR says"
              : "What its agent says of it",
          "description"
        )}
        onClick={() => onOpen(!open)}
      >
        {open ? <X size={15} /> : <Letter size={16} />}
      </button>
      {open && <Words parts={parts} entry={entry} />}
    </aside>
  ) : null;
}

function Words({ parts, entry }: { parts: readonly Told[]; entry: string }) {
  const texts = usePrBodies(
    parts.flatMap(({ pr, own }) => (pr && own === undefined ? [pr] : []))
  );
  let k = 0;
  // Opened, the arrows scroll it, till a press or a key goes on elsewhere
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => box.current!.focus({ preventScroll: true }), []);
  return (
    <div class="rmsg" tabIndex={-1} ref={box}>
      {parts.map(({ pr, own }, i) => (
        <div
          class="prd-body prose mdv"
          key={pr?.id ?? "own"}
          data-at={
            own === undefined
              ? pr && descriptionOf(pr)
              : JSON.stringify({
                  pr: entry.startsWith("branch:") ? entry : undefined,
                  text: "message",
                } satisfies Anchor)
          }
        >
          {pr && parts.length > 1 && (
            <h3>
              {/* The first one's title is the page's */}
              <PrRefs prs={[pr]} named /> {i > 0 && pr.title}
            </h3>
          )}
          {own === undefined ? (
            <PrText text={texts[k++]} entry={entry} repo={pr?.repo} />
          ) : (
            <Md text={own} entry={entry} />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * PRs' descriptions as their authors wrote them, read from GitHub through the server (ADR-118): the copy it kept at once, the one read
 * behind it when it differs; undefined while one is read, null when it couldn't be. Review's header and Diff's.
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
 * as the app draws trees; a code reference, in a tree or the prose, opens in place, on the change's side.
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
  if (!md.length) {
    return <p class="faint">No description.</p>;
  }
  return (
    <div
      class="md-parts"
      // Its paths are its own repo's, from that repo's top
      onClick={(e) =>
        void openRefAt(
          repo ? `${repo}/.` : ".",
          e,
          { entry, side: "head" },
          reviews.value.get(entry)
        )
      }
    >
      {md.map((p, i) =>
        "tree" in p ? (
          <div class="treecard" key={i}>
            <FlowTree tree={model(p.tree).tree} />
          </div>
        ) : (
          <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
        )
      )}
    </div>
  );
}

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
import { fill, name, reviews, route, src, toast } from "../../store";
import type { Anchor, Pr } from "../../types";
import { placeOf } from "../session/Mention";

/** What a page's corner says while it's open: what F notes with nothing picked. */
export const textInView = () => {
  const el = document.querySelector(".rmsg .prd-body[data-at]");
  return el ? placeOf(el) : undefined;
};
/** The message while the keys are in it, which the arrows scroll then in place of the page. */
export const textRead = () => document.querySelector(".rmsg:focus");

/**
 * A change's message: its PR's description, each repo's where it has PRs in several, none with no PR. Shut till it's asked for, by its
 * handle, its key, the box or a note's place in it (shared/from.ts#placeRoute), whose ask the route forgets at once, so each opens it again.
 */
export function useMessage(all: readonly Pr[]) {
  const prs = src.value.prBody ? all : [];
  const { mode } = route.value;
  const [told, tell] = useState(false);
  useEffect(() => {
    if (mode === "pr") {
      tell(true);
      fill({ mode: undefined });
    }
  }, [mode]);
  const open = told && prs.length > 0;
  /** Its key: opens it or closes it, or says there is none. */
  const flip = () =>
    prs.length ? tell(!open) : toast("This change has no PR message");
  return { prs, open, tell, flip };
}

/**
 * The change's message, at the bottom right of Review, the Wizard and Diff (ADR-159, ADR-170): a small handle there, beside what you read and over nothing of it, opens it
 * over the page's corner, and it closes to the same spot, by the handle, its key or Esc, never by itself, nor opens so. A part for each
 * repo the change has a PR in; a long one scrolls in its own room.
 */
export function Message({
  prs,
  entry,
  open,
  tell,
}: ReturnType<typeof useMessage> & { entry: string }) {
  useLayer(open, () => tell(false));
  return prs.length ? (
    <aside class="rcorner" aria-label="The change's message">
      <button
        type="button"
        class="iconbtn rtell"
        aria-expanded={open}
        aria-label={open ? "Close the message" : "Read the message"}
        {...tip(open ? "Close the message" : "What the PR says", "description")}
        onClick={() => tell(!open)}
      >
        {open ? <X size={15} /> : <Letter size={16} />}
      </button>
      {open && <Words prs={prs} entry={entry} />}
    </aside>
  ) : null;
}

function Words({ prs, entry }: { prs: readonly Pr[]; entry: string }) {
  const texts = usePrBodies(prs);
  // Opened, the arrows scroll it, till a press or a key goes on elsewhere
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => box.current!.focus({ preventScroll: true }), []);
  return (
    <div class="rmsg" tabIndex={-1} ref={box}>
      {prs.map((pr, i) => (
        <div
          class="prd-body prose mdv"
          key={pr.id}
          data-at={JSON.stringify({
            pr: pr.id,
            text: "description",
          } satisfies Anchor)}
        >
          {prs.length > 1 && (
            <h3>
              {/* The first one's title is the page's */}
              <PrRefs prs={[pr]} named /> {i > 0 && pr.title}
            </h3>
          )}
          <PrText text={texts[i]} entry={entry} repo={pr.repo} />
        </div>
      ))}
    </div>
  );
}

/**
 * PRs' descriptions as their authors wrote them, read from GitHub through the server (ADR-118): the copy it kept at once, the one read
 * behind it when it differs; undefined while one is read, null when it couldn't be.
 */
function usePrBodies(prs: readonly Pr[]) {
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
const PrText = ({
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

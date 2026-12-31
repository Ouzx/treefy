import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Tabs } from "../../shared/bits";
import { FlowTree } from "../../shared/FlowTree";
import { External, Letter, X } from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { prParts } from "../../shared/md";
import { covered, useLayer } from "../../shared/Modal";
import { openRefAt } from "../../shared/named";
import { PrRefs } from "../../shared/PrMark";
import { graphOf, refOf, routeTo, standingOf } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { model } from "../../shared/tree";
import { plural } from "../../shared/util";
import { fill, go, name, reviews, route, src, toast } from "../../store";
import type { Anchor, Pr } from "../../types";
import { CheckDot } from "../prs/Prs";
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
  const { mode, pr } = route.value;
  const [told, tell] = useState(false);
  /** The PR whose words are open: the first, till another's tab is pressed or a note goes to it. */
  const [at, turn] = useState<string>();
  useEffect(() => {
    if (mode === "pr") {
      tell(true);
      if (pr) {
        turn(pr);
      }
      fill({ mode: undefined, pr: undefined });
    }
  }, [mode]);
  const open = told && prs.length > 0;
  /** Its key: opens it or closes it, or says there is none. */
  const flip = () =>
    prs.length ? tell(!open) : toast("This change has no PR message");
  return { at, flip, open, prs, tell, turn };
}

/**
 * The change's message, at the bottom right of Review, the Wizard and Diff (ADR-159, ADR-170): a small handle there, beside what you read and over nothing of it, opens it
 * over the page's corner, and it closes to the same spot, by the handle, its key or Esc, never by itself, nor opens so. A tab for each
 * repo the change has a PR in, Q and E along them (ADR-178); a long one scrolls in its own room.
 */
export function Message({
  prs,
  entry,
  open,
  tell,
  at,
  turn,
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
      {open && <Words prs={prs} entry={entry} at={at} turn={turn} />}
    </aside>
  ) : null;
}

function Words({
  prs,
  entry,
  at,
  turn,
}: {
  prs: readonly Pr[];
  entry: string;
  at?: string;
  turn: (id: string) => void;
}) {
  const texts = usePrBodies(prs);
  const i = Math.max(
    0,
    prs.findIndex((p) => p.id === at)
  );
  const pr = prs[i]!;
  // Opened, the arrows scroll it, till a press or a key goes on elsewhere
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => box.current!.focus({ preventScroll: true }), []);
  // Another repo's is read from its top
  useLayoutEffect(() => {
    box.current!.scrollTop = 0;
  }, [pr.id]);
  // Before it's painted, so a key pressed as it opens is heard
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["prevTab", "nextTab"]);
      if (!k || prs.length < 2 || inField(e) || covered()) {
        return;
      }
      e.preventDefault();
      turn(prs[(i + (k === "nextTab" ? 1 : prs.length - 1)) % prs.length]!.id);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [prs, i, turn]);
  return (
    <div class="rmsg" tabIndex={-1} ref={box}>
      <div class="rm-top">
        {prs.length > 1 && (
          <Tabs
            label="The change's PRs"
            value={pr.id}
            options={prs.map((p) => ({
              label: <PrRefs prs={[p]} named />,
              value: p.id,
            }))}
            onChange={turn}
          />
        )}
        <Facts pr={pr} />
      </div>
      <div
        class="prd-body prose mdv"
        key={pr.id}
        data-at={JSON.stringify({
          pr: pr.id,
          text: "description",
        } satisfies Anchor)}
      >
        <PrText text={texts[i]} entry={entry} repo={pr.repo} />
      </div>
    </div>
  );
}

/** What's known of a PR without reading its words, in a line: how merging it stands, its checks, its size, what it's stacked on, and GitHub. */
function Facts({ pr }: { pr: Pr }) {
  const { tone, words } = standingOf(pr);
  const on = graphOf(pr)?.prs.find((p) => p.id === pr.parent);
  return (
    <div class="rm-facts">
      <span class={`psay ${tone}`}>
        {words[0]!.toUpperCase() + words.slice(1)}
      </span>
      <CheckDot c={pr.checks} />
      <span class="num" title={plural(pr.files.length, "file")}>
        +{pr.additions} −{pr.deletions}
      </span>
      {on && (
        <button
          type="button"
          class="linkish"
          title={on.title}
          onClick={() => go(routeTo(on))}
        >
          on {on.number ? refOf(on) : on.head}
        </button>
      )}
      <span class="spacer" />
      {pr.url && (
        <a href={pr.url} target="_blank" rel="noreferrer noopener">
          GitHub <External size={11} />
        </a>
      )}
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

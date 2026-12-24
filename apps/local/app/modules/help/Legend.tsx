import { STEP_HUES } from "@treefy/core";
import { toChildArray } from "preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { Badge, Pill, Seg } from "../../shared/bits";
import { CallMark, DOUBT } from "../../shared/calls";
import { KIND_ORDER, KINDS } from "../../shared/derive";
import { DOTS } from "../../shared/FlowTree";
import { holds, wordsOf } from "../../shared/found";
import {
  Alert,
  Check,
  Flag,
  Info,
  Message,
  PrIcon,
  Wand,
} from "../../shared/icons";
import { hit, inField } from "../../shared/keys";
import { Keys, tip } from "../../shared/Tip";
import { helpOpen, route } from "../../store";
import { tint } from "../graph/Graph";
import { SECTION } from "../overview/Overview";
import { LegendLine, LegendMark } from "../prs/GraphLegend";
import { placeOf, PLACES } from "./places";
import type { Place } from "./places";
import { helpTab } from "./Tour";

const row = (mark: ComponentChildren, words: ComponentChildren) => (
  <div class="dk">
    <span class="dkm">{mark}</span>
    <span>{words}</span>
  </div>
);
const dot = (k: string, children?: ComponentChildren) => (
  <span class={`tm ${k}`}>{children}</span>
);

/** Yours against your agent's, the chips of a tree, the flags: what reads the same on every page. */
function Everywhere() {
  return (
    <>
      <h4>Yours and your agent's</h4>
      <div class="dkpair">
        <div>
          <div class="dkh">Yours: your review</div>
          {row(<span class="ck todo" />, "Not reviewed")}
          {row(<span class="ck part" />, "Partly reviewed")}
          {row(
            <span class="ck done">
              <Check size={10} />
            </span>,
            "Reviewed"
          )}
        </div>
        <div>
          <div class="dkh agt">Your agent's: its calls</div>
          {row(<CallMark call="✓" />, "Fine to skim")}
          {row(<CallMark call="?" />, "Worth a look")}
          {row(<CallMark call="✗" />, "Wrong")}
          {row(<CallMark call={DOUBT} />, "Unsure here: a doubt")}
        </div>
      </div>
      <p class="dknote">
        Round and solid is your review: press it to mark it. Your agent's marks
        are a dashed square with its orchid spark, which nothing else in treefy
        has: fine to skim and unsure in orchid, worth a look amber, wrong red
        and solid, the glyph saying the call too. A call to weigh, never your
        review. Hover one to read it, press it to keep it open.
      </p>
      {row(
        <span class="dkl agt" />,
        "Code your agent's calls or doubts are on: its dashed edge down their lines, its mark at the first; hover their numbers to light them all and read it"
      )}
      <h4>In a tree</h4>
      {row(
        <span class="chip sec">§</span>,
        "Its section: press to read it under the node"
      )}
      {row(
        <span class="chip flag">
          <Flag size={11} /> 1
        </span>,
        "Its flags: what treefy asks about it"
      )}
      {row(<span class="chip link">2</span>, "The code changes it explains")}
      {row(
        <span class="cm has">
          <Message size={13} />
          <span>1</span>
        </span>,
        "Open notes in your review session"
      )}
      {row(
        <Pill mark="①" />,
        "A marker its doc's legend names: its name on hover"
      )}
      {row(
        <span class="s-coderef">code</span>,
        "Code a node names: press to open it"
      )}
      {row(
        <span class="s-wiki">doc</span>,
        "Another tree doc: press to read it"
      )}
      <h4>A branch in the change switcher</h4>
      {row(<span class="dkn">local</span>, "Here only: not on origin")}
      {row(
        <span class="dkn">origin</span>,
        "On origin only, after a sync: reviewed as origin has it, nothing checked out"
      )}
      {row(
        <span class="dkn">both ↑2 ↓1</span>,
        "Here and on origin: 2 commits ahead of origin's, 1 behind; both alone, the same"
      )}
      <h4>Flags: what treefy asks about a change</h4>
      {KIND_ORDER.map((k) =>
        row(
          <Badge tone={KINDS[k].tone}>1</Badge>,
          <>
            <b>{KINDS[k].title}</b>: {KINDS[k].about}
          </>
        )
      )}
      <h4>A PR, wherever it's named</h4>
      {(
        [
          ["ok", "open", "Open, with nothing in the way of merging it"],
          ["wait", "open", "Behind its base, or held by a check or a review"],
          ["bad", "open", "Conflicts with its base"],
          ["draft", "draft", "A draft"],
          ["merged", "merged", "Merged"],
          ["closed", "closed", "Closed, not merged"],
        ] as const
      ).map(([tone, state, words]) =>
        row(
          <span class={`prmk ${tone}`}>
            <PrIcon state={state} size={14} />
          </span>,
          words
        )
      )}
    </>
  );
}

/** A flow's dots, the root tree's, the lines and the cards. */
function ReviewPart() {
  return (
    <>
      <h4>A node's dot</h4>
      {row(dot("root"), DOTS.root)}
      {row(dot(""), DOTS.none)}
      {row(
        <span class="modern" style={{ "--o": STEP_HUES[1] }}>
          <span class="s-step">2</span>
          {dot("")}
        </span>,
        "A step's number, or an option's letter, and the dots of what's under it, in its own color"
      )}
      {row(dot("code"), DOTS.code)}
      {row(dot("chg"), DOTS.chg)}
      {row(dot("add"), DOTS.add)}
      {row(dot("del"), DOTS.del)}
      {row(dot("done", <Check size={9} />), DOTS.done)}
      {row(dot("shut"), "Its children folded: press the dot to unfold them")}
      <h4>In the root tree</h4>
      {row(dot("chg"), "The doc changed")}
      {row(dot("code"), "Same doc, but code its nodes name changed")}
      {row(dot("lit"), DOTS.lit)}
      {row(dot("warn"), DOTS.warn)}
      <h4>Lines</h4>
      {row(<span class="dkl add" />, "Added in this change")}
      {row(<span class="dkl del" />, "Removed in this change")}
      {row(<span class="dkl sel" />, "Picked")}
      {row(<span class="dkl linked" />, "Explains the change you picked")}
      {row(
        <span class="dkl hl" />,
        "A blue edge: the lines the picked node names; their numbers' tip says which"
      )}
      {row(
        <span class="dkl agt hl" />,
        "Your agent's edge and the blue one together: its outside, a gap, the blue inside it"
      )}
      <h4>Cards</h4>
      {row(
        <span class="chip link">→ node</span>,
        "The node that explains it: press to go there"
      )}
      {row(
        <span class="chip flag">
          <Alert size={11} />
        </span>,
        "No node explains it"
      )}
      {row(
        <Badge tone="red">must read</Badge>,
        "A must-read node explains it: read it, and check it on its own"
      )}
      {row(<Badge tone="amber">changed</Badge>, "Changed since your review")}
      {row(<span class="dkl done" />, "Reviewed: its header turns green")}
      {row(
        <Keys k="jump" />,
        "Over the cards: the next change or the one before, a notch each, into the next file as one runs out; Alt and W or S do the same"
      )}
      <h4>Read first</h4>
      {row(
        <span class="rfk rfk-m">must</span>,
        "Before the rest: your agent's ✗ and ? calls, its doubts and must-read changes, each with its mark; N goes to the next, and a setting lists them under the header"
      )}
    </>
  );
}

/** A step's number, the chapters, and whose tour it is. */
function WizardPart() {
  return (
    <>
      <h4>Steps</h4>
      {row(<span class="wn">1</span>, "A step to read")}
      {row(<span class="wn on">2</span>, "The step you're on")}
      {row(
        <span class="wn done">
          <Check size={11} />
        </span>,
        "Reviewed"
      )}
      {row(
        <CallMark call="?" />,
        "Your agent's calls on the step: the one that weighs most, its words on the step's title"
      )}
      <h4>Whose walk it is</h4>
      {row(
        <span class="wk agt">
          <Wand size={14} />
        </span>,
        "A tour from your agent: its steps in its order, then what it left out"
      )}
      {row(
        <span class="wk">
          <Wand size={14} />
        </span>,
        "No tour: treefy walks the changed nodes"
      )}
      <p class="dknote">
        Without a tour, steps come in chapters: what the pre-review calls wrong,
        then worth a look; doubts and must-read nodes; what it calls fine to
        skim; then the core, most changed first, docs alone, wiring and
        whitespace, and tests.
      </p>
    </>
  );
}

/** A PR's marker, what's around it and its lines, as the PR atlas draws them. */
function PrsPart() {
  const mk = (
    state: string,
    marks?: Parameters<typeof LegendMark>[0]["marks"]
  ) => <LegendMark prs state={state} marks={marks} />;
  return (
    <>
      <h4>A PR's marker: its state</h4>
      {row(mk("open"), "Open")}
      {row(mk("draft"), "Draft")}
      {row(mk("local"), "A branch with no PR yet")}
      {row(mk("merged"), "Merged")}
      {row(mk("closed"), "Closed")}
      {row(
        <span class="legend-hues">
          {[0, 1, 2].map((h) => (
            <i key={h} style={tint(h)} />
          ))}
        </span>,
        "Its line's color, as on a subway map: a PR starts a line, the PRs stacked on it go on in its color"
      )}
      <h4>Around it</h4>
      {row(mk("open", { checks: "pass" }), "Its checks pass")}
      {row(mk("open", { checks: "fail" }), "Its checks fail")}
      {row(mk("open", { checks: "pending" }), "Its checks are running")}
      {row(
        mk("open", { clash: true }),
        "It conflicts with its base or another branch"
      )}
      {row(mk("open", { restack: true }), "Its parent moved on: restack it")}
      {row(<b class="legend-news">name</b>, "Changed since you looked")}
      <h4>Lines</h4>
      {row(<LegendLine cls="g-edge stack hued" hue={0} />, "Stacked on it")}
      {row(<LegendLine cls="g-edge mention" />, "Names it")}
      {row(<LegendLine cls="g-edge link" />, "Your link between two PRs")}
      {row(
        <svg width="30" height="16" aria-hidden="true">
          <rect class="g-hub" x="1" y="2" width="28" height="12" rx="6" />
        </svg>,
        "The branch it merges into (Radial, Force, Islands)"
      )}
    </>
  );
}

/** Each file's marks in the list, a file's lines, its outline and a peek. */
function FilesPart() {
  return (
    <>
      <h4>The files</h4>
      {row(<span class="dot green" />, "Changed in this review")}
      {row(<span class="dkn">2</span>, "How many nodes name it")}
      {row(<span class="dkn faint">a.ts</span>, "No tree doc names it: shaded")}
      <h4>A file's lines</h4>
      {row(
        <span class="dkl cov" />,
        "A blue bar: lines a node covers; hover one for which"
      )}
      {row(<span class="dkn chg">12</span>, "A line this change touches")}
      {row(<span class="dkl target" />, "The lines a link opened it at")}
      {row(
        <span class="dkl blame" />,
        "Blame: who last changed each line; the warmer its edge, the newer its commit"
      )}
      <h4>Its outline</h4>
      {row(
        <span class="sym-k f">ƒ</span>,
        "A function; C a class, v a variable, T a type, # a heading"
      )}
      {row(<span class="ol-dot" />, "The change touches it")}
      {row(<span class="chip link">node</span>, "A node that names it")}
      <h4>Peek and search</h4>
      {row(
        <span class="dkl hit" />,
        "Where the name is defined or used; the picked one edged"
      )}
      {row(<span class="dkw">name</span>, "The name, lit in its lines")}
    </>
  );
}

/** A doc's marker, its lines, the sky's, and a doc's own badges. */
function DocsPart() {
  const mk = (state: string) => <LegendMark prs={false} state={state} />;
  return (
    <>
      <h4>A doc's marker</h4>
      {row(mk("root"), "The root tree")}
      {row(mk("chg"), "Changed")}
      {row(mk("lit"), "On the way to a change")}
      {row(mk("plain"), "Untouched")}
      <h4>Lines</h4>
      {row(<LegendLine cls="g-edge tree" />, "Attached under it")}
      {row(<LegendLine cls="g-edge cross" />, "A cross-link")}
      <h4>In Radial and Force</h4>
      {row(<LegendLine cls="a-edge lit" />, "The path to a change")}
      {row(<LegendLine cls="a-edge cross" />, "A cross-link")}
      {row(
        <span class="dkdots">
          <span class="dot green" />
          <span class="dot red" />
          <span class="dot amber" />
        </span>,
        "Its nodes: added, removed, flagged"
      )}
      {row(
        <svg width="14" height="14" aria-hidden="true">
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="var(--red)"
            stroke-dasharray="3 3"
          />
        </svg>,
        "The root can't reach it"
      )}
      <h4>A doc</h4>
      {row(
        <Badge tone="purple">root</Badge>,
        "The root tree, every doc hangs under it"
      )}
      {row(
        <Badge tone="purple">no node</Badge>,
        "A section whose heading names no node"
      )}
      {row(
        <Badge tone="blue">code</Badge>,
        "How many places in the code its nodes name"
      )}
    </>
  );
}

/** Whose turn each change is, and where work stands. */
function OverviewPart() {
  const turn = (k: keyof typeof SECTION, color: string) =>
    row(
      <span class="ix-dot" style={{ "--ix": `var(--${color})` }} />,
      `${SECTION[k].title}: ${SECTION[k].about}`
    );
  return (
    <>
      <h4>What's next: whose turn</h4>
      {turn("yours", "accent")}
      {turn("agent", "amber")}
      {turn("merge", "green")}
      {turn("writing", "fg-3")}
      {turn("merged", "purple")}
      <h4>Where work stands</h4>
      {row(
        <span class="ix-dot" style={{ "--ix": "var(--accent)" }} />,
        "Each branch a lane from where it left the base, its tip in its turn's color"
      )}
      {row(
        <span class="dkring" />,
        "A dashed ring that turns: changes not committed yet"
      )}
      <h4>A change's row</h4>
      {row(<Badge tone="blue">flows</Badge>, "The flows it changes")}
      {row(
        <Badge>
          <span class="plus">+</span>
          <span class="minus">−</span>
        </Badge>,
        "Lines added and removed"
      )}
      {row(
        <Badge tone="green">
          <Check size={11} />
        </Badge>,
        "Clean: no flags"
      )}
    </>
  );
}

const PARTS: Record<Place, () => ComponentChildren> = {
  all: Everywhere,
  review: ReviewPart,
  wizard: WizardPart,
  prs: PrsPart,
  files: FilesPart,
  docs: DocsPart,
  overview: OverviewPart,
};

/** A part's rows as a search leaves them, under their headings: what's drawn is read before it is, its words with it. */
function rowsOf(place: Place, typed: readonly string[]) {
  const out: { title: string; rows: ComponentChildren[] }[] = [];
  const read = (c: ComponentChildren) => {
    for (const x of toChildArray(c)) {
      if (typeof x !== "object") {
        continue;
      }
      const { class: cls, children } = x.props as {
        class?: string;
        children?: ComponentChildren;
      };
      if (x.type === "h4") {
        out.push({ title: wordsOf(children), rows: [] });
      } else if (cls === "dk") {
        const at = out.at(-1)!;
        if (holds(`${at.title} ${wordsOf(children)}`, typed)) {
          at.rows.push(x);
        }
      } else {
        read(children);
      }
    }
  };
  read(PARTS[place]());
  return out.filter((g) => g.rows.length);
}

/** What Help's search finds in the legend: each place's rows, under the place and what they're of. */
export const legendFound = (typed: readonly string[]) =>
  PLACES.flatMap(({ value, label }) =>
    rowsOf(value, typed).map((g) => ({ ...g, title: `${label}: ${g.title}` }))
  );

/** One place's part of the legend. */
const Part = ({ place }: { place: Place }) => {
  const P = PARTS[place];
  return (
    <div class="lgd">
      <P />
    </div>
  );
};

/** Help opened at its Legend tab, at the page's part, the popover closed: from the popover, and the box. */
export function openLegend() {
  document.querySelector<HTMLElement>("#dotkey")?.hidePopover();
  helpTab.value = "legend";
  helpOpen.value = true;
}

/**
 * The top bar's legend button, beside Help's (ADR-141): its popover holds the page's part and everywhere's, side by side, and opens
 * the whole legend in Help. H opens it on any page.
 */
export function LegendButton() {
  const place = placeOf(route.value.view);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // On every page; open, the key shuts it again; with a dialog or another
      // popover up, the key is theirs
      if (e.defaultPrevented || !hit(e, "legend") || inField(e)) {
        return;
      }
      if (pop.current?.matches(":popover-open")) {
        e.preventDefault();
        return pop.current.hidePopover();
      }
      if (document.querySelector(".scrim, :popover-open")) {
        return;
      }
      e.preventDefault();
      pop.current?.showPopover();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const label = PLACES.find((p) => p.value === place)!.label;
  return (
    <>
      <button
        type="button"
        class="iconbtn roomy lgdbtn"
        popovertarget="dotkey"
        aria-label="Legend: what this page's marks and colors mean"
        {...tip("Legend: what this page's marks and colors mean", "legend")}
      >
        <Info />
      </button>
      <div
        id="dotkey"
        ref={pop}
        popover="auto"
        role="dialog"
        aria-label="Legend"
        class="dotkey"
      >
        <div class="dkcols">
          {place !== "all" && (
            <section>
              <h3>{label}</h3>
              <Part place={place} />
            </section>
          )}
          <section>
            <h3>Everywhere</h3>
            <Part place="all" />
          </section>
        </div>
        <div class="dkfoot">
          <button type="button" class="linkish" onClick={openLegend}>
            Every page's legend, in Help
          </button>
          <Keys k="help" />
        </div>
      </div>
    </>
  );
}

/** Help's Legend tab: a tab per place, as Tours has a tab per tour, opening at the page you're on. */
export function LegendTab() {
  const [at, setAt] = useState<Place>(() => placeOf(route.value.view));
  return (
    <div class="mb">
      <p class="faint tours-intro">
        treefy reads a change by its flows, so its marks are new: yours, your
        agent's, the flows' and the code's. Here is what each means, page by
        page; <Keys k="legend" /> shows the page's own anywhere.
      </p>
      <div class="tours-pick">
        <Seg value={at} onChange={setAt} options={[...PLACES]} />
      </div>
      <Part key={at} place={at} />
    </div>
  );
}

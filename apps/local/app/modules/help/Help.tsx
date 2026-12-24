import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Tabs } from "../../shared/bits";
import { holds, typedIn } from "../../shared/found";
import { Question } from "../../shared/icons";
import { caps, findKeys, HELP } from "../../shared/keys";
import { light, literal } from "../../shared/lit";
import { Modal } from "../../shared/Modal";
import { SearchField } from "../../shared/SearchField";
import { Keyed, Keys } from "../../shared/Tip";
import { helpOpen } from "../../store";
import { legendFound, LegendTab } from "./Legend";
import { canTour, helpTab, startAt, toursFound, ToursTab } from "./Tour";

/** The box's prefixes, which narrow what it finds, as written in it. */
const BOX: [string, string][] = [
  ["Commands, each with its key", ">"],
  ["Symbols in this file", "@"],
  ["Symbols anywhere", "#"],
  ["A line", ":"],
  ["History: contents:, message:, path:", "contents:"],
  ["The next kind of search; Shift for the one before", "Tab"],
];

/**
 * `?`: the legend, first, at the page you're on; the keys; and the tours where the app can take one, each a tab. It opens on the
 * legend unless asked for the tours (openTours), in its search, which goes over all three: type at once, and what's found shows in
 * the tabs' place.
 */
export function Help() {
  const tab = canTour() || helpTab.value !== "tours" ? helpTab.value : "legend";
  // Closed however it closes, it opens on the legend next time
  useEffect(() => () => void (helpTab.value = "legend"), []);
  const [q, setQ] = useState("");
  const typed = typedIn(q);
  return (
    <Modal
      icon={<Question />}
      title="Help"
      onClose={(outside) =>
        q && !outside ? setQ("") : (helpOpen.value = false)
      }
    >
      <SearchField label="Search the help" value={q} onInput={setQ} />
      <Tabs
        label="Help"
        value={typed.length ? undefined : tab}
        onChange={(t) => {
          setQ("");
          helpTab.value = t;
        }}
        options={[
          { value: "legend", label: "Legend" },
          { value: "keys", label: "Shortcuts" },
          ...(canTour() ? [{ value: "tours" as const, label: "Tours" }] : []),
        ]}
      />
      {typed.length ? (
        <Found q={q} typed={typed} />
      ) : tab === "tours" ? (
        <ToursTab />
      ) : tab === "keys" ? (
        <KeysTab />
      ) : (
        <LegendTab />
      )}
    </Modal>
  );
}

const KeyRow = ({
  label,
  children,
}: {
  label: string;
  children: preact.ComponentChildren;
}) => (
  <div class="krow">
    <span>{label}</span>
    {children}
  </div>
);
/** Every key, place by place. */
const KeyRows = ({ of }: { of: typeof HELP }) =>
  of.map(([title, rows]) => (
    <Fragment key={title}>
      <h4>{title}</h4>
      {rows.map(([label, keys]) => (
        <KeyRow key={label} label={label}>
          <Keys k={keys} />
        </KeyRow>
      ))}
    </Fragment>
  ));
/** The box's prefixes, as the keys are listed. */
const BoxRows = ({ of }: { of: typeof BOX }) =>
  of.length > 0 && (
    <>
      <h4>The box</h4>
      {of.map(([label, chord]) => (
        <KeyRow key={label} label={label}>
          <Keys chord={chord} />
        </KeyRow>
      ))}
    </>
  );

/** The keys a search finds: by the start of its words, a key's caps among them; with none, by a word with a letter or two left out. */
function keysFound(q: string, typed: readonly string[]) {
  const by = findKeys(q);
  return by.length
    ? by
    : HELP.flatMap(([place, rows]): typeof HELP => {
        const its = rows.filter(([label]) => holds(`${place} ${label}`, typed));
        return its.length ? [[place, its]] : [];
      });
}

/** What the search finds in all of Help: the keys, by what they do or by their caps; the legend's marks; the tours' steps. */
function Found({ q, typed }: { q: string; typed: readonly string[] }) {
  const keys = keysFound(q, typed);
  const box = BOX.filter(([label, chord]) =>
    holds(`the box ${label} ${caps(chord).join(" ")}`, typed)
  );
  const legend = legendFound(typed);
  const tours = canTour() ? toursFound(typed) : [];
  const body = useRef<HTMLDivElement>(null);
  const words = typed.join(" ");
  useLayoutEffect(() => {
    body.current!.scrollTop = 0;
  }, [words]);
  useEffect(() => {
    light(
      "set-all",
      new RegExp(typed.map((w) => literal(w).source).join("|"), "gi"),
      ".hfound :is(h4, .krow > span:first-child, .dk > span, .tours b)"
    );
    return () => light("set-all", undefined);
  }, [words]);
  return (
    <div class="mb hfound" ref={body}>
      {!(keys.length || box.length || legend.length || tours.length) && (
        <p class="faint">Nothing in Help says “{q.trim()}”.</p>
      )}
      <KeyRows of={keys} />
      <BoxRows of={box} />
      {legend.map((g) => (
        <Fragment key={g.title}>
          <h4>{g.title}</h4>
          {g.rows}
        </Fragment>
      ))}
      {tours.length > 0 && (
        <>
          <h4>Tours</h4>
          <ol class="tours">
            {tours.map((s) => (
              <li key={`${s.k}:${s.i}`}>
                <button type="button" onClick={() => startAt(s.k, s.i)}>
                  <span class="tour-n">{s.i + 1}</span>
                  <span>
                    <b>{s.title}</b>
                    <span class="faint">{s.tour}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/** Every key, place by place, the ones that move the same way everywhere first. */
const KeysTab = () => (
  <div class="mb">
    <p class="kmotions">
      <strong>Tree motions</strong>{" "}
      <Keyed text="go the same way on every page and in every dialog: [[up]] [[down]] the list at hand, [[out]] [[in]] out and in, [[prevTab]] [[nextTab]] the tabs, [[act]] marks, [[scrollUp]] and [[scrollDown]] scroll the right side, what you read. Pressed twice, [[markNode]] marks a whole node and [[unmarkNode]] unmarks it; [[nextNode]] and [[prevNode]] go on or back, marking nothing." />
    </p>
    <KeyRows of={HELP} />
    <BoxRows of={BOX} />
  </div>
);

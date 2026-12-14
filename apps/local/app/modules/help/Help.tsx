import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { Tabs } from "../../shared/bits";
import { Question } from "../../shared/icons";
import { caps, findKeys, hit, inField } from "../../shared/keys";
import { Modal, onTop } from "../../shared/Modal";
import { Keyed, Keys } from "../../shared/Tip";
import { helpOpen } from "../../store";
import { LegendTab } from "./Legend";
import { canTour, helpTab, ToursTab } from "./Tour";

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
 * legend unless asked for the tours (openTours).
 */
export function Help() {
  const tab = canTour() || helpTab.value !== "tours" ? helpTab.value : "legend";
  // Closed however it closes, it opens on the legend next time
  useEffect(() => () => void (helpTab.value = "legend"), []);
  return (
    <Modal
      icon={<Question />}
      title="Help"
      onClose={() => (helpOpen.value = false)}
    >
      <Tabs
        label="Help"
        value={tab}
        onChange={(t) => (helpTab.value = t)}
        options={[
          { value: "legend", label: "Legend" },
          { value: "keys", label: "Shortcuts" },
          ...(canTour() ? [{ value: "tours" as const, label: "Tours" }] : []),
        ]}
      />
      {tab === "tours" ? (
        <ToursTab />
      ) : tab === "keys" ? (
        <KeysTab />
      ) : (
        <LegendTab />
      )}
    </Modal>
  );
}

/**
 * Every key, place by place, and a search over them: what they do, where, and their caps, every word typed. Its field waits for the
 * box's key, as /, or a click, so till then Q and E switch Help's tabs.
 */
function KeysTab() {
  const [q, setQ] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!inField(e) && hit(e, "box") && onTop(field.current)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        field.current?.focus();
      }
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, []);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = findKeys(q);
  const boxRows = BOX.filter(([label, chord]) => {
    const tokens = [
      ...`the box ${label}`.toLowerCase().split(/[^\p{L}\p{N}]+/u),
      ...caps(chord).map((x) => x.toLowerCase()),
    ];
    return words.every((w) => tokens.some((t) => t.startsWith(w)));
  });
  return (
    <>
      <div class="ksearch">
        <input
          class="input"
          type="search"
          placeholder="Search the keys: what they do, or the keys"
          aria-label="Search the keys"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          ref={field}
        />
        <Keys chord="/" />
      </div>
      <div class="mb">
        {!q.trim() && (
          <p class="kmotions">
            <strong>Tree motions</strong>{" "}
            <Keyed text="go the same way on every page and in every dialog: [[up]] [[down]] the list at hand, [[out]] [[in]] out and in, [[prevTab]] [[nextTab]] the tabs, [[act]] marks, [[scrollUp]] [[scrollDown]] scroll the right side, what you read, [[sideUp]] [[sideDown]] the side they're on. Pressed twice, [[markNode]] marks a whole node and [[unmarkNode]] unmarks it; [[nextNode]] and [[prevNode]] go on or back, marking nothing." />
          </p>
        )}
        {!found.length && !boxRows.length && (
          <p class="faint">No key does “{q.trim()}”.</p>
        )}
        {found.map(([title, rows]) => (
          <Fragment key={title}>
            <h4>{title}</h4>
            {rows.map(([label, keys]) => (
              <div class="krow" key={label}>
                <span>{label}</span>
                <Keys k={keys} />
              </div>
            ))}
          </Fragment>
        ))}
        {boxRows.length > 0 && <h4>The box</h4>}
        {boxRows.map(([label, chord]) => (
          <div class="krow" key={label}>
            <span>{label}</span>
            <Keys chord={chord} />
          </div>
        ))}
      </div>
    </>
  );
}

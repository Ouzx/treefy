import { symbolLines } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { Spans } from "../../shared/bits";
import { flagWords, KINDS } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { nodeCalls } from "../../shared/first";
import { CheckButton } from "../../shared/FlowTree";
import { paint, useTokens } from "../../shared/highlight";
import { External, Flag as FlagIcon, PathIcon } from "../../shared/icons";
import type { State } from "../../shared/marks";
import { ancestors, places, rootOf } from "../../shared/tree";
import { plural, splitPath } from "../../shared/util";
import { active, go, name, prereviews, route, src } from "../../store";
import { linked, NotHere } from "../settings/LinkedRepos";
import { Section } from "./FlowPane";

/** A node's flags, each once: the notes that head its section, in the section's frame. Its agent's calls are its mark's (CallPop). */
function nodeNotes(v: DocView, id: string) {
  const flags = new Map(
    (v.flags.get(id) ?? []).map((f) => [flagWords(f, v.m.names), f] as const)
  );
  if (!flags.size) {
    return null;
  }
  return (
    <div class="nnotes">
      {[...flags].map(([words, f]) => (
        <div
          class="flagline"
          key={words}
          data-at={JSON.stringify({
            doc: v.doc.path,
            node: v.m.names.get(id) ?? id,
            quote: `${KINDS[f.kind].title}: ${words}`,
          })}
        >
          <FlagIcon size={14} />
          <span>
            <b>{KINDS[f.kind].title}:</b> {words}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The node picked, as one card: where it sits, what its line and notes say, your agent's calls behind their mark and the node's own
 * check at its right (the root's its flow's), then its flags, its section, and the code it names when no change backs it; each part
 * ruled off from the next.
 */
export function NodeCard({
  v,
  id,
  has,
  bare,
  check: mine,
  sel,
  onPick,
}: {
  v: DocView;
  id: string;
  has: boolean;
  bare?: boolean;
  /** What the keys act on: no change of it is picked. */
  sel?: boolean;
  /** A press on it picks it, so Space marks the node. */
  onPick?: () => void;
  /** Its own check: its code's changes, else its own lines; the root's, its flow's. None in the Wizard, whose step has its own. */
  check?: { state: State; share: number; onCheck: () => void };
}) {
  const n = v.m.byId.get(id);
  const s = v.sections.get(id);
  const flags = v.flags.get(id) ?? [];
  const calls = nodeCalls(
    prereviews.value.get(active.value ?? ""),
    v.doc.path,
    v.m.names.get(id) ?? id
  );
  const notes = nodeNotes(v, id);
  const crumbs = ancestors(id).map((a) => v.m.names.get(a) ?? a);
  const named = useMemo(() => {
    const seen = new Map<
      string,
      { path: string; line?: number; symbol?: string }
    >();
    for (const pl of n ? places(n) : []) {
      seen.set(`${pl.path}#${pl.symbol ?? pl.line ?? ""}`, pl);
    }
    return [...seen.values()];
  }, [n]);
  if (!n) {
    return null;
  }
  const empty = !has && !named.length && !s && !flags.length && !calls.length;
  return (
    <div
      class={`nodecard ${sel ? "sel" : ""}`}
      data-at={JSON.stringify({
        doc: v.doc.path,
        node: v.m.names.get(id) ?? id,
      })}
      onClick={(e) =>
        !(e.target as Element).closest("button, a, input") &&
        getSelection()?.isCollapsed !== false &&
        onPick?.()
      }
    >
      {(!bare || mine) && (
        <div class="nch">
          {!bare && crumbs.length > 0 && (
            <div class="crumbs">{crumbs.join(" › ")} ›</div>
          )}
          <div class="ncrow">
            {!bare && (
              <div class="nt">
                {/* Its leader dots, padded in the doc to line up with its siblings', read as the tree's rows read them: a dot */}
                <Spans
                  spans={n.spans.map((x) =>
                    x.kind === "leader" ? { ...x, text: " · " } : x
                  )}
                />
              </div>
            )}
            {mine && (
              <span class="ncside">
                {calls.length > 0 && <CallPop calls={calls} />}
                <CheckButton
                  state={mine.state}
                  share={mine.share}
                  onClick={mine.onCheck}
                  label={
                    id === rootOf(v.m.order) ? "the whole flow" : "this node"
                  }
                />
              </span>
            )}
          </div>
          {!bare && n.notes.length > 0 && (
            <div class="nn">
              {n.notes.map((x, i) => (
                <div
                  key={i}
                  class={x.diff === "+" ? "add" : x.diff === "-" ? "del" : ""}
                >
                  <Spans spans={x.spans} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {notes}
      {s && (
        <Section
          key={`${v.doc.path}#${id}`}
          heading={s.heading}
          lines={s.lines}
          change={s.change}
        />
      )}
      {!has && named.length > 0 && (
        <div class="named">
          <div class="nh">
            The code it names
            {v.doc.status === "unchanged" && !v.links.length
              ? ""
              : ", unchanged here"}
          </div>
          {named.map((pl) => (
            <NamedCode
              key={`${pl.path}#${pl.symbol ?? pl.line ?? ""}`}
              place={pl}
            />
          ))}
        </div>
      )}
      {!bare && empty && (
        <div class="ncnone faint">
          This node names no code and has no section.
        </div>
      )}
    </div>
  );
}

const texts = new Map<string, Promise<string | undefined>>();
/** A file as the change leaves it, else as the working tree holds it; read once. */
function readHead(path: string) {
  const entry = route.value.entry ?? "";
  const key = `${name.value}|${entry}|${path}`;
  let t = texts.get(key);
  if (!t) {
    t = (
      entry
        ? src.value.file(name.value, path, { entry, side: "head" })
        : Promise.resolve(undefined)
    )
      .then((x) => x ?? src.value.file(name.value, path))
      .catch(() => undefined)
      // One not there is asked again, as a repo it's in gets linked
      .then((x) => (x === undefined && texts.delete(key), x));
    texts.set(key, t);
  }
  return t;
}

/** The lines a code reference names: its symbol's, a few around its line, or the file's start; colored as its whole file is. */
export function NamedCode({
  place,
}: {
  place: { path: string; line?: number; symbol?: string };
}) {
  const [text, setText] = useState<string | undefined | null>(null);
  useEffect(() => {
    let live = true;
    setText(null);
    void readHead(place.path).then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [place.path, linked.value]);
  const lines = text?.split("\n") ?? [];
  const range =
    text == null
      ? undefined
      : place.symbol
        ? symbolLines(text, place.symbol)
        : place.line
          ? [
              Math.max(1, place.line - 3),
              Math.min(lines.length, place.line + 14),
            ]
          : [1, Math.min(lines.length, 24)];
  const [a, b] = (range ?? [1, 0]) as [number, number];
  const cap = Math.min(b, a + 59);
  // Colored as its whole file, so a method reads as its class's (ADR-123): as Files colors it, so either colors it for both
  const toks = useTokens(place.path, text?.replace(/\n$/, ""), a - 1);
  return (
    <div class="chg named-code">
      <div class="ch">
        <div class="chin">
          <PathIcon path={place.path} size={14} />
          <span class="fp">
            <span class="dir">{splitPath(place.path).dir}</span>
            {splitPath(place.path).name}
          </span>
          <span class="where">
            {place.symbol
              ? `#${place.symbol}`
              : place.line
                ? `line ${place.line}`
                : ""}
          </span>
          <span class="spacer" />
          <button
            type="button"
            class="iconbtn"
            style={{ width: "24px", height: "24px" }}
            title="Open the whole file"
            onClick={() =>
              go({
                view: "files",
                file: place.path,
                line: place.line,
                symbol: place.symbol,
                entry: route.value.entry,
                side: "head",
              })
            }
          >
            <External size={13} />
          </button>
        </div>
      </div>
      {text === null ? (
        <div
          class="faint"
          style={{ padding: "8px 16px", fontSize: "var(--text-md)" }}
        >
          Reading…
        </div>
      ) : text === undefined || !range ? (
        <div
          class="faint"
          style={{ padding: "8px 16px", fontSize: "var(--text-md)" }}
        >
          {text === undefined ? (
            <NotHere path={place.path} />
          ) : (
            `No ${place.symbol} in this file.`
          )}
        </div>
      ) : (
        <div class="lines">
          {lines.slice(a - 1, cap).map((l, i) => (
            <div key={i} class="cl one">
              <span class="ln">{a + i}</span>
              <span
                class="src"
                dangerouslySetInnerHTML={{
                  __html: paint(toks[a - 1 + i] ?? [{ text: l }]),
                }}
              />
            </div>
          ))}
          {cap < b && <div class="more">{plural(b - cap, "more line")}</div>}
        </div>
      )}
    </div>
  );
}

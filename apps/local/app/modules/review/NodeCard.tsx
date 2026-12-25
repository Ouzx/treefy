import { docDiff, resolveLink, symbolLines, treeDoc } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { docView } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { paint, useTokens } from "../../shared/highlight";
import { PathIcon } from "../../shared/icons";
import type { Units } from "../../shared/marks";
import { fileNamed, openRefAt, repoFiles } from "../../shared/named";
import { useText } from "../../shared/text";
import { plural, splitPath } from "../../shared/util";
import { active, project, reviews, route } from "../../store";
import { links, NotHere } from "../settings/LinkedRepos";
import { hadOf, pairAt } from "./one";
import type { One } from "./one";
import { linesOf, prose, refsOf, short } from "./prose";
import type { News } from "./since";

/** What a node says: the doc's nodes it stands for, how it changed, and what its words are to you since your last check. */
type Says = Pick<One, "key" | "kind" | "pairs" | "had">;

/** A node of a doc by itself, its line before the change with it where the change reworded or moved it. */
function saysOf(v: DocView, id: string, u: Units, news?: News): Says {
  const pair = pairAt(v, id);
  const had = pair && hadOf(pair, u, news);
  return {
    key: `${v.doc.path}#${id}`,
    kind:
      had || (pair?.was && pair.now)
        ? "chg"
        : pair?.was
          ? "del"
          : v.m.byId.get(id)?.diff === "+"
            ? "add"
            : "",
    pairs: pair ? [pair] : [],
    ...(had && { had: [had] }),
  };
}

/** A doc as a review reads it, its sections with it: the review's, else, for one the change leaves alone, once its text is read. */
function useWhole(
  v: DocView | undefined,
  review: Review | undefined
): DocView | undefined {
  const own = v && review?.docs.some((d) => d.path === v.doc.path);
  const text = useText(own ? undefined : v?.doc.path);
  return useMemo(() => {
    const td = !own && text ? treeDoc(text) : undefined;
    return v && review && td
      ? docView(review, { ...v.doc, ...docDiff(td, td) })
      : v;
  }, [v, own, text, review]);
}

/** The tree doc a link in another names, as its repo's docs write it. */
const docNamed = (cat: Catalog, from: string, link: string) => {
  const [repo = ""] = Object.keys(project.value?.inner ?? {})
    .map((r) => `${r}/`)
    .filter((r) => from.startsWith(r))
    .sort((a, b) => b.length - a.length);
  const path = resolveLink(
    cat.flows.map((f) => f.path),
    link,
    repo
  );
  return cat.flows.find((f) => f.path === path);
};

/**
 * What a node says, to read: its line after its name, its notes and its section as one text, the words the change added and took away
 * marked in place, what it left alone folded between them. A reference is a word: pressed, what it names opens right there, over the
 * page (shared/named.ts#peek). With no change of its own code under it (`has`), the code it names, last; with one, only what it names anew or no longer that isn't there.
 */
export function NodeWords({ says, has }: { says: Says; has: boolean }) {
  const review = reviews.value.get(active.value ?? "");
  const main = (says.pairs[0]?.now ?? says.pairs[0]?.was)?.v;
  const whole = useWhole(main, review);
  const cat = project.value?.catalog;
  const o = useMemo(() => {
    const full = <T extends { v: DocView } | undefined>(p: T): T =>
      p && whole && p.v === main ? { ...p, v: whole } : p;
    return {
      ...says,
      pairs: says.pairs.map((p) => ({ now: full(p.now), was: full(p.was) })),
    };
  }, [says, whole]);
  const doc = main?.doc.path ?? "";
  const text = useMemo(
    () => prose(linesOf(o), (to) => cat && docNamed(cat, doc, to)),
    [o, cat]
  );
  const listed = repoFiles();
  const named = useMemo(() => {
    const all = refsOf(o).map((r) => ({
      ...r,
      at: fileNamed(doc, r.path, review),
    }));
    // Its changes under it show its code; not that the change has it name a file they aren't in, or one no longer
    const under = new Set(
      review?.links.flatMap((l) =>
        o.pairs.some((p) =>
          [p.now, p.was].some((x) => x?.v.doc.path === l.doc && x.id === l.node)
        )
          ? [l.file]
          : []
      )
    );
    const shows = has
      ? all.filter((r) => r.op === "-" || (r.op === "+" && !under.has(r.at)))
      : all;
    return [
      ...new Map(
        shows.map((r) => [`${r.at}#${r.symbol ?? r.line ?? ""}`, r])
      ).values(),
    ];
  }, [o, has, review, listed]);
  if (!text.length && !named.length) {
    return null;
  }
  return (
    <div
      class="says prose"
      key={says.key}
      onClick={(e) =>
        void openRefAt(doc, e, { entry: active.value, side: "head" }, review)
      }
    >
      {text.map(({ html, more }, i) =>
        more ? (
          <details key={i}>
            <summary>{more} more lines</summary>
            <div dangerouslySetInnerHTML={{ __html: html }} />
          </details>
        ) : (
          <div key={i} dangerouslySetInnerHTML={{ __html: html }} />
        )
      )}
      {named.length > 0 && (
        <p class="saysof">
          Its code:{" "}
          {named.map((r, i) => {
            const word = (
              <button
                type="button"
                class="hereref"
                data-path={r.path}
                data-line={r.line}
                data-symbol={r.symbol}
              >
                {short(r)}
              </button>
            );
            return (
              <span key={`${r.path}#${r.symbol ?? r.line ?? ""}`}>
                {i > 0 && ", "}
                {r.op === "+" ? (
                  <ins>{word}</ins>
                ) : r.op === "-" ? (
                  <del>{word}</del>
                ) : (
                  word
                )}
              </span>
            );
          })}
        </p>
      )}
    </div>
  );
}

/** A node's words under a title drawn elsewhere: a Wizard step's, whose tree and heading name it. */
export function NodeCard({
  v,
  id,
  u,
  news,
  has,
  sel,
}: {
  v: DocView;
  id: string;
  u: Units;
  news?: News;
  has: boolean;
  /** What the keys act on: no change of it is picked. */
  sel?: boolean;
}) {
  const says = useMemo(() => saysOf(v, id, u, news), [v, id, u, news]);
  return (
    <div
      class={`nodecard ${sel ? "sel" : ""}`}
      data-at={JSON.stringify({
        doc: v.doc.path,
        node: v.m.names.get(id) ?? id,
      })}
    >
      <NodeWords says={says} has={has} />
    </div>
  );
}

/**
 * The lines a code reference names, in the file as the change leaves it, else as the working tree holds it: its symbol's, a few
 * around its line, or the file's start; colored as its whole file is. A symbol of one line is its name alone, no card, and not said again
 * where its node says it (`named`). `whole`, a function is all there, as an algorithm's cases are read beside it.
 */
export function NamedCode({
  place,
  whole = false,
  named = whole,
}: {
  place: { path: string; line?: number; symbol?: string };
  whole?: boolean;
  named?: boolean;
}) {
  const entry = route.value.entry;
  const text = useText(
    place.path,
    entry === undefined ? undefined : { entry, side: "head" },
    { orTree: true, links: links.value }
  );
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
  const cap = Math.min(b, a + (whole ? 799 : 59));
  // Colored as its whole file, so a method reads as its class's (ADR-123): as Files colors it, so either colors it for both
  const toks = useTokens(place.path, text?.replace(/\n$/, ""), a - 1);
  if (place.symbol && (text === null || (range && a === b))) {
    return text === null || named ? null : (
      <p class="saysof">
        Its code: <span title={place.path}>{place.symbol}</span>
      </p>
    );
  }
  return (
    <div class="chg named-code">
      <div class="ch">
        <PathIcon path={place.path} size={14} />
        <span class="fp" title={place.path}>
          <span class="dir">{splitPath(place.path).dir}</span>
          <span>{splitPath(place.path).name}</span>
        </span>
        <span class="where">
          {place.symbol
            ? `#${place.symbol}`
            : place.line
              ? `line ${place.line}`
              : ""}
        </span>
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
            <div key={i} class="cl one" data-pos={a + i} data-line={a + i}>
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

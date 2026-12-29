import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";

import { PathIcon } from "../../shared/icons";
import type { Peeked } from "../../shared/named";
import { splitPath } from "../../shared/util";
import { fileNow, readFile } from "../../store";
import type { Anchor } from "../../types";

export type Word = Extract<Peeked, { word: string }>;
export type Doc = Extract<Peeked, { doc: string }>;
export type Git = Extract<Peeked, { git: string }>;
export type File = Exclude<Peeked, Word | Doc | Git>;
export type At = Peeked["at"];

/** A place it shows, as a note names it: in a linked repo, under its name. */
export const noted = (s: File | Doc): Anchor => {
  const under = s.at?.repo ? `${s.at.repo}/` : "";
  return "doc" in s
    ? { doc: under + s.doc, ...(s.node && { node: s.node }) }
    : {
        file: under + s.path,
        ...(s.symbol && { symbol: s.symbol }),
        ...(s.line && { lines: [s.line, s.line] }),
      };
};

export interface Frame {
  way: string;
  lead: ComponentChildren;
  end: ComponentChildren;
}
/** A step: its head, one line, and what it shows under it. */
export const Step = ({
  title,
  way,
  lead,
  end,
  children,
}: Frame & { title: ComponentChildren; children: ComponentChildren }) => (
  <>
    <div class="pk-h">
      {lead}
      {title}
      <span class="spacer" />
      {end}
    </div>
    <div class={`pk-b ${way}`}>{children}</div>
  </>
);

/** A file by its name, its folder quieter before it, and the symbol of it that's shown. */
export const FileName = ({
  path,
  symbol,
}: {
  path: string;
  symbol?: string;
}) => (
  <span class="pk-f" title={path}>
    <PathIcon path={path} size={14} />
    <span class="dir">{splitPath(path).dir}</span>
    <b>{splitPath(path).name}</b>
    {symbol && <span class="pk-s">{symbol}</span>}
  </span>
);

/**
 * A file's text as it is now: what was read before at once, then what the file holds, as a place's lines are found in that. On a side
 * of a review that hasn't it, the working tree's; null while it's first read, undefined where there is none.
 */
export function useNow(path: string, at: At) {
  const [text, setText] = useState<string | null | undefined>(
    () => fileNow(path, at) ?? null
  );
  useEffect(() => {
    let live = true;
    void (async () => {
      const got =
        (await readFile(path, at, true)) ??
        (at ? await readFile(path, undefined, true) : undefined);
      if (live) {
        setText(got);
      }
    })();
    return () => {
      live = false;
    };
  }, [path]);
  return text;
}

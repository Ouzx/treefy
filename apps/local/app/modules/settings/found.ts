import { cloneElement, toChildArray } from "preact";
import type { ComponentChildren, VNode } from "preact";

import { keyed, keyName } from "../../shared/keys";

/** What a row's parts hold their words in: a text with keys in it, a switch's or a slider's name, the options to pick. */
interface Words {
  label?: ComponentChildren;
  hint?: ComponentChildren;
  text?: string;
  "aria-label"?: string;
  options?: { label: ComponentChildren }[];
  children?: ComponentChildren;
}

/** The words of what a row draws, its options' and its keys' with them, before it's drawn. */
export const wordsOf = (c: ComponentChildren): string =>
  toChildArray(c)
    .map((x) => {
      if (typeof x !== "object") {
        return String(x);
      }
      const p = x.props as Words;
      const text = keyed(p.text ?? "").map((k) =>
        typeof k === "string" ? k : keyName(k.key)
      );
      const options = (p.options ?? []).map((o) => o.label);
      return [p.label, p.hint, p["aria-label"], text, options, p.children]
        .map(wordsOf)
        .join(" ");
    })
    .join(" ")
    .replaceAll(/\s+/g, " ")
    .trim();

/** What's typed, word by word. */
export const typedIn = (q: string) =>
  q.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether some words hold every word typed, in any order. */
export const holds = (words: string, typed: readonly string[]) => {
  const all = words.toLowerCase();
  return typed.every((w) => all.includes(w));
};

/**
 * A tab's groups as a search leaves them: the rows whose words, their group's title among them, hold every word typed, each group
 * left with one under its title. A part that draws its own rows finds its own; words beside them go.
 */
export function found(children: ComponentChildren, typed: readonly string[]) {
  let title: VNode | undefined;
  let group = "";
  return toChildArray(children).flatMap((c) => {
    if (typeof c !== "object") {
      return [];
    }
    if (c.type === "h4") {
      group = wordsOf(c);
      title = c;
      return [];
    }
    const { label } = c.props as Words;
    if (label === undefined) {
      return typeof c.type === "function" ? [c] : [];
    }
    if (!holds(`${group} ${wordsOf(c)}`, typed)) {
      return [];
    }
    // Kept as itself as the rows above it come and go, its switch and its focus with it
    const row = cloneElement(c, { key: `${group} ${wordsOf(label)}` });
    const under = title && cloneElement(title, { key: group });
    title = undefined;
    return under ? [under, row] : [row];
  });
}

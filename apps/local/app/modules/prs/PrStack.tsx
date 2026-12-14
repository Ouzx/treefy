import { Fragment } from "preact";
import { useEffect, useMemo } from "preact/hooks";

import { ChevronRight } from "../../shared/icons";
import { inField, which } from "../../shared/keys";
import { stackOf } from "../../shared/prs";
import { Keys } from "../../shared/Tip";
import { go, name } from "../../store";
import type { Pr } from "../../types";
import { CheckDot, graph, readPrs, WORD } from "./Prs";

/** Opens a PR of a stack: its review when its branch is here, else its card in the PR atlas. */
const openPr = (p: Pr) =>
  go(p.entry ? { view: "review", entry: p.entry } : { view: "prs", pr: p.id });

/** The stack over a stacked branch's review, from the bottom up, each with its state and checks, this one lit; Shift+J opens the one above, Shift+K the one below. */
export function PrStack({ entry }: { entry?: string }) {
  const g = graph.value?.at === name.value ? graph.value.g : undefined;
  useEffect(() => {
    if (!g) {
      readPrs().catch(() => {});
    }
  }, [g]);
  const chain = useMemo(
    () => (g && entry ? stackOf(g.prs, entry) : undefined),
    [g, entry]
  );
  const at = chain?.findIndex((p) => p.entry === entry) ?? -1;
  useEffect(() => {
    if (!chain) {
      return;
    }
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["stackUp", "stackDown"]);
      if (!k || inField(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const next = chain[at + (k === "stackUp" ? 1 : -1)];
      if (!next) {
        return;
      }
      e.preventDefault();
      openPr(next);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [chain, at]);
  if (!chain) {
    return null;
  }
  return (
    <nav
      class="pstack"
      aria-label="The stack this branch is in, from the bottom up"
    >
      <span class="faint">Stack</span>
      <span class="mono faint">{chain[0]!.base}</span>
      {chain.map((p, i) => (
        <Fragment key={p.id}>
          <ChevronRight size={12} class="pstk-sep" />
          <button
            type="button"
            class={`pstk ${i === at ? "on" : ""}`}
            aria-current={i === at ? "page" : undefined}
            title={`${p.number ? `#${p.number} ` : ""}${p.title}: ${WORD[p.state]}${i === at ? "" : p.entry ? "; press to review it" : "; press to see it in the PR atlas"}`}
            onClick={() => openPr(p)}
          >
            <span class={`pdot ${p.state}`} />
            <span class="pstk-n">{p.number ? `#${p.number}` : p.head}</span>
            {p.number ? <span class="pstk-t">{p.title}</span> : null}
            {p.restack && <span class="ptag behind">restack</span>}
            <CheckDot c={p.checks} />
          </button>
        </Fragment>
      ))}
      <span class="pstk-keys faint">
        <Keys k="stackDown" /> down <Keys k="stackUp" /> up
      </span>
    </nav>
  );
}

import { Fragment } from "preact";
import { useEffect, useMemo } from "preact/hooks";

import { ChevronRight } from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { inField, which } from "../../shared/keys";
import { graphs, routeTo, stackOf } from "../../shared/prs";
import { Keys } from "../../shared/Tip";
import { go } from "../../store";
import { CheckDot, readPrs, WORD } from "./Prs";

/** The stack over a stacked branch's review, from the bottom up, each with its state and checks, this one lit, the longest of its repos'; Shift+J opens the one above, Shift+K the one below. */
export function PrStack({ entry }: { entry?: string }) {
  const all = graphs.value;
  const none = !all.length;
  useEffect(() => {
    if (none) {
      readPrs().catch(() => {});
    }
  }, [none]);
  const chain = useMemo(
    () =>
      entry
        ? all
            .flatMap((g) => [stackOf(g.prs, entry) ?? []])
            .sort((a, b) => b.length - a.length)
            .find((c) => c.length)
        : undefined,
    [all, entry]
  );
  const at = chain?.findIndex((p) => reviewOf(p) === entry) ?? -1;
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
      go(routeTo(next));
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
            title={`${p.number ? `#${p.number} ` : ""}${p.title}: ${WORD[p.state]}${i === at ? "" : reviewOf(p) ? "; press to review it" : "; press to see it in the PR atlas"}`}
            onClick={() => go(routeTo(p))}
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

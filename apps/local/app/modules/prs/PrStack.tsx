import { Fragment } from "preact";
import { useEffect, useMemo } from "preact/hooks";

import { ChevronRight } from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { PrMark } from "../../shared/PrMark";
import { graphs, routeTo, stackIn } from "../../shared/prs";
import { go } from "../../store";
import { readPrs } from "./Prs";

/** The stack a stacked branch is in, in its review's header, from the bottom up, each with how its merging stands, this one lit; the longest of its repos'. */
export function PrStack({ entry }: { entry?: string }) {
  const all = graphs.value;
  const none = !all.length;
  useEffect(() => {
    if (none) {
      readPrs().catch(() => {});
    }
  }, [none]);
  const chain = useMemo(
    () => (entry ? stackIn(all, entry) : undefined),
    [all, entry]
  );
  if (!chain) {
    return null;
  }
  return (
    <nav
      class="pstack"
      aria-label="The stack this branch is in, from the bottom up"
    >
      <span class="mono faint">{chain[0]!.base}</span>
      {chain.map((p) => {
        const on = reviewOf(p) === entry;
        return (
          <Fragment key={p.id}>
            <ChevronRight size={12} class="pstk-sep" />
            <button
              type="button"
              class={`pstk ${on ? "on" : ""}`}
              aria-current={on ? "page" : undefined}
              title={p.title}
              onClick={() => go(routeTo(p))}
            >
              <PrMark prs={[p]} size={13} />
              <span class="pstk-n">{p.number ? `#${p.number}` : p.head}</span>
              {/* The one open says its title over this */}
              {p.number && !on ? <span class="pstk-t">{p.title}</span> : null}
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}

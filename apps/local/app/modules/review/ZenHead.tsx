import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { EntryIcon, Ring } from "../../shared/bits";
import { ChevronRight } from "../../shared/icons";
import { PrRefs } from "../../shared/PrMark";
import { prsHere } from "../../shared/prs";
import type { Entry } from "../../types";
import { what } from "./Review";

/**
 * A view's header, over the panes it's drawn just before (ADR-135). In zen with a slim header it's one line, the change's title, where
 * you are in it and its progress, and the header itself lies over what you read while the pointer or the keys are in it
 * (modules/shell/zen.ts#watchZen); else it's the header alone. A view gets both by wrapping its header in it.
 */
export function ZenHead({
  review,
  entry,
  where,
  done,
  total,
  children,
}: {
  review: Review;
  entry?: Entry;
  /** The file you're in. */
  where?: string;
  done: number;
  total: number;
  children: ComponentChildren;
}) {
  const full = useRef<HTMLDivElement>(null);
  // The header's height, for the bars held under it once it's back (zen-head.css)
  useLayoutEffect(() => {
    const el = full.current!;
    const view = el.parentElement!.parentElement!;
    const sized = new ResizeObserver(() =>
      view.style.setProperty("--zh", `${el.offsetHeight}px`)
    );
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  const prs = entry && prsHere().get(entry.id);
  return (
    <div class="zhead">
      <div class="zline" aria-hidden="true">
        {!prs && <EntryIcon entry={entry} size={14} />}
        <span class="zl-t">
          {prs ? (
            <>
              <span class="faint">
                <PrRefs prs={prs} />
              </span>{" "}
              {prs[0]!.title}
            </>
          ) : (
            (entry?.label ?? what(review))
          )}
        </span>
        {where && (
          <>
            <ChevronRight size={12} />
            <span class="zl-w">{where}</span>
          </>
        )}
        <span class="spacer" />
        <span class="progress">
          <Ring done={done} total={total} />
          <span class="num">
            {done}/{total}
          </span>
        </span>
      </div>
      <div class="zfull" ref={full}>
        {children}
      </div>
    </div>
  );
}

import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { EntryIcon, Ring } from "../../shared/bits";
import { Alert, ChevronRight } from "../../shared/icons";
import { PrRefs } from "../../shared/PrMark";
import { openIn, prsHere } from "../../shared/prs";
import { project } from "../../store";
import type { Entry } from "../../types";
import { what } from "./Review";

/**
 * A view's header, over the panes it's drawn just before (ADR-135). In zen with a slim header it's one line, the change's title, where
 * you are in it, its open flags and its progress, and the header itself lies over what you read while the pointer or the keys are in it
 * (modules/shell/zen.ts#watchZen); else it's the header alone. A view gets both by wrapping its header in it.
 */
export function ZenHead({
  review,
  entry,
  title,
  where,
  done,
  total,
  children,
}: {
  review: Review;
  entry?: Entry;
  /** The change's name in the line, when it has a better one than its PR's or its branch's: its task's. */
  title?: string;
  /** The flow or the file you're in. */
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
  // A repo with no tree docs has no node to miss
  const flags = project.value?.catalog.flows.length
    ? openIn(entry?.id ?? "", review).length
    : 0;
  return (
    <div class="zhead">
      <div class="zline" aria-hidden="true">
        {!(prs && !title) && <EntryIcon entry={entry} size={14} />}
        <span class="zl-t">
          {title ??
            (prs ? (
              <>
                <span class="faint">
                  <PrRefs prs={prs} />
                </span>{" "}
                {prs[0]!.title}
              </>
            ) : (
              (entry?.label ?? what(review))
            ))}
        </span>
        {where && (
          <>
            <ChevronRight size={12} />
            <span class="zl-w">{where}</span>
          </>
        )}
        <span class="spacer" />
        {flags > 0 && (
          <span class="zl-f num">
            <Alert size={13} /> {flags}
          </span>
        )}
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

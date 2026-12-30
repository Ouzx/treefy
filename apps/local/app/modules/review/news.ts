import type { Review } from "@treefy/core";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";

import type { DocView } from "../../shared/derive";
import { units } from "../../shared/marks";
import { toast } from "../../store";

/** How long nobody can have read what just came: to see it, and to press for it. In milliseconds. */
const GLANCE = 600;
/** The marks of what the change on screen got as it was read again, each with when: news by the clock, whatever page is open by then. */
let news = new Map<string, number>();
const isNews = (k: string) =>
  performance.now() - (news.get(k) ?? -Infinity) < GLANCE;

/** What there is to review in the change on screen; what it gets as it's read again is news for a moment (tooNew). */
export function useUnits(review: Review, views: DocView[]) {
  const u = useMemo(() => units(review, views), [review, views]);
  const was = useRef(u);
  useLayoutEffect(() => {
    if (was.current === u) {
      return;
    }
    const before = new Set(was.current.all);
    was.current = u;
    const now = performance.now();
    news = new Map([...news].filter(([k]) => isNews(k)));
    for (const k of u.all) {
      if (!before.has(k)) {
        news.set(k, now);
      }
    }
  }, [u]);
  return u;
}

/** Whether a press that would mark these, or approve it all, came as some of it did: it was made for what was there before, so it does nothing, and says why. */
export function tooNew(keys?: readonly string[]) {
  const is = (keys ?? [...news.keys()]).some(isNews);
  if (is) {
    toast(`This just changed: read it, then ${keys ? "mark" : "approve"} it`);
  }
  return is;
}

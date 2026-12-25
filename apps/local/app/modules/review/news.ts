import type { Review } from "@treefy/core";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";

import type { DocView } from "../../shared/derive";
import { units } from "../../shared/marks";
import { toast } from "../../store";

/** How long nobody can have read what just came: to see it, and to press for it. In milliseconds. */
const GLANCE = 600;
/** The marks of what the change on screen got this moment, read again as its agent works. */
let news: ReadonlySet<string> = new Set();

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
    news = new Set(u.all.filter((k) => !before.has(k)));
    const t = setTimeout(() => (news = new Set()), GLANCE);
    return () => clearTimeout(t);
  }, [u]);
  return u;
}

/** Whether a press that would mark these, or approve it all, came as some of it did: it was made for what was there before, so it does nothing, and says why. */
export function tooNew(keys?: readonly string[]) {
  const is = keys ? keys.some((k) => news.has(k)) : news.size > 0;
  if (is) {
    toast(`This just changed: read it, then ${keys ? "mark" : "approve"} it`);
  }
  return is;
}

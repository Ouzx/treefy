import { Arrow, ArrowLeft } from "../../shared/icons";

// Every list in the app shows this many at first, then a page of PER (round 13)
const FIRST = 5;
const PER = 10;

/**
 * A list shown a page at a time: 5 rows on the first page, then 10 a page; a page past the end shows the last, as a list that
 * shrank under it does. The rows shown, the page, how many pages, and where the page starts in the list.
 */
export function pageOf<T>(items: T[], page: number, first = FIRST) {
  const pages =
    items.length > first ? 1 + Math.ceil((items.length - first) / PER) : 1;
  const at = Math.max(0, Math.min(page, pages - 1));
  const from = at ? first + (at - 1) * PER : 0;
  return {
    rows: items.slice(from, at ? from + PER : first),
    page: at,
    pages,
    from,
  };
}

/** Plain previous and next under a list shown a page at a time, and which of its rows show; none while it fits one page. */
export function Pager({
  at,
  total,
  go,
}: {
  at: ReturnType<typeof pageOf>;
  total: number;
  go: (page: number) => void;
}) {
  if (at.pages < 2) {
    return null;
  }
  return (
    <nav class="pager" aria-label="Pages">
      <button
        type="button"
        class="btn ghost small"
        disabled={at.page === 0}
        onClick={() => go(at.page - 1)}
      >
        <ArrowLeft size={13} /> Previous
      </button>
      <span key={at.page} class="pager-at num">
        {at.from + 1}–{at.from + at.rows.length} of {total}
      </span>
      <button
        type="button"
        class="btn ghost small"
        disabled={at.page === at.pages - 1}
        onClick={() => go(at.page + 1)}
      >
        Next <Arrow size={13} />
      </button>
    </nav>
  );
}

import { Arrow, ArrowLeft } from "../../shared/icons";

/**
 * A list shown a page at a time: `first` rows on the first page, then `per` a page; a page past the end shows the last, as a list
 * that shrank under it does. The rows shown, the page, how many pages, and where the page starts in the list.
 */
export function pageOf<T>(
  items: T[],
  page: number,
  first: number,
  per: number
) {
  const pages =
    items.length > first ? 1 + Math.ceil((items.length - first) / per) : 1;
  const at = Math.max(0, Math.min(page, pages - 1));
  const from = at ? first + (at - 1) * per : 0;
  return {
    rows: items.slice(from, at ? from + per : first),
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

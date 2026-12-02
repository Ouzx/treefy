import type { Locale } from "@orkide/i18n";
import { SEARCH_MAX_PAGE, SEARCH_PAGE_SIZE } from "@orkide/validators/search";
import type { SearchHit, SearchPage } from "@orkide/validators/search";

import { toIso } from "../../shared/documents.ts";
import * as repository from "./search.repository.ts";
import { MATCH_END, MATCH_START } from "./search.repository.ts";

/** Words of the query, at most eight; anything else (quotes, operators) is dropped. */
const MAX_TERMS = 8;

/**
 * Turns what a reader typed into an FTS5 expression: every word must appear (in any order), the
 * last one as a prefix so results follow typing. Quoting each word keeps FTS5 syntax out of it.
 */
export const toMatch = (query: string): string | null => {
  const words = (query.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, MAX_TERMS);
  return words.length === 0
    ? null
    : `${words.map((word) => `"${word}"`).join(" ")}*`;
};

/** Markdown marks that read as noise in a passage of plain text. */
const MARKS = /(?:\*{1,3}|`+|^#{1,6} |\n#{1,6} |\n)/gu;

/** Splits a marked snippet into plain text and matched words. */
const toSnippet = (snippet: string): SearchHit["snippet"] =>
  snippet
    .replaceAll(MARKS, " ")
    .split(MATCH_START)
    .flatMap((part, index) => {
      const [matched = "", rest = ""] =
        index === 0 ? ["", part] : part.split(MATCH_END);
      return [
        { match: true, text: matched },
        { match: false, text: rest },
      ];
    })
    .filter((segment) => segment.text.length > 0);

export const search = async (
  query: string,
  locale: Locale,
  page: number
): Promise<SearchPage> => {
  const match = toMatch(query);
  if (!match) {
    return { items: [], nextPage: null };
  }
  const rows = await repository.search(
    match,
    locale,
    SEARCH_PAGE_SIZE + 1,
    (page - 1) * SEARCH_PAGE_SIZE
  );
  return {
    items: rows.slice(0, SEARCH_PAGE_SIZE).map((row) => ({
      kind: row.kind,
      publishedAt: toIso(
        row.publishedAt === null ? null : new Date(row.publishedAt)
      ),
      slug: row.slug,
      snippet: toSnippet(row.snippet),
      summary: row.summary,
      title: row.title,
    })),
    nextPage:
      rows.length > SEARCH_PAGE_SIZE && page < SEARCH_MAX_PAGE
        ? page + 1
        : null,
  };
};

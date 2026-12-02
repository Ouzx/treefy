import { db } from "@orkide/db";
import type { Locale } from "@orkide/i18n";
import { sql } from "drizzle-orm";

/** Marks around the matched words in a snippet: control characters no document contains. */
export const MATCH_START = "\u0002";
export const MATCH_END = "\u0003";

interface HitRow {
  readonly kind: "post" | "project";
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly publishedAt: number | null;
  readonly snippet: string;
}

/**
 * Published posts and projects in `locale` matching an FTS5 `match` expression, best first: a hit
 * in the title outweighs one in the summary, which outweighs one in the body. Reads `limit` rows
 * from `offset`; the search index holds drafts too, which the status join filters out.
 */
export const search = (
  match: string,
  locale: Locale,
  limit: number,
  offset: number
) =>
  db.all<HitRow>(sql`
    SELECT s.kind,
      coalesce(pt.slug, jt.slug) AS slug,
      coalesce(pt.title, jt.title) AS title,
      coalesce(pt.summary, jt.summary) AS summary,
      coalesce(p.published_at, j.published_at) AS publishedAt,
      snippet(search_index, -1, ${MATCH_START}, ${MATCH_END}, '…', 24) AS snippet
    FROM search_index s
    LEFT JOIN post p ON s.kind = 'post' AND p.id = s.document_id
    LEFT JOIN post_translation pt ON pt.post_id = p.id AND pt.locale = s.locale
    LEFT JOIN project j ON s.kind = 'project' AND j.id = s.document_id
    LEFT JOIN project_translation jt ON jt.project_id = j.id AND jt.locale = s.locale
    WHERE search_index MATCH ${match}
      AND s.locale = ${locale}
      AND coalesce(p.status, j.status) = 'published'
    ORDER BY bm25(search_index, 0, 0, 0, 10, 4, 1)
    LIMIT ${limit} OFFSET ${offset}
  `);

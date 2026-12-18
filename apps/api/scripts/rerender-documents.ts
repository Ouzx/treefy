/**
 * Re-derives every stored body (`html`, `markdown`, `reading_time_minutes`) from its Tiptap JSON,
 * for when the renderer changes (syntax highlighting, ADR-038). Only rows whose output changed
 * are written, and only if the row was not saved again since it was read (`updated_at` unchanged),
 * so an admin edit made while the script runs is never overwritten. Run it from apps/api:
 *
 *   node scripts/rerender-documents.ts --local    # the local database (`.cloudflare/state`)
 *   node scripts/rerender-documents.ts --remote   # production, then purge `posts` and `projects`
 */
import { renderDocument } from "@orkide/content/render";

import { query } from "./d1.ts";

const target = process.argv.at(2);
if (target !== "--local" && target !== "--remote") {
  process.stderr.write(
    "Usage: node scripts/rerender-documents.ts --local|--remote\n"
  );
  process.exit(1);
}

interface Row {
  readonly id: string;
  readonly locale: string;
  readonly content: string;
  readonly html: string;
  readonly markdown: string;
  readonly reading_time_minutes: number;
  readonly updated_at: number;
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const statements = (["post", "project"] as const).flatMap((kind) => {
  const table = `${kind}_translation`;
  const [rows = []] = query(
    [
      `SELECT ${kind}_id AS id, locale, content, html, markdown, reading_time_minutes, updated_at FROM ${table}`,
    ],
    [target]
  ) as unknown as [Row[]];
  return rows.flatMap((row) => {
    const next = renderDocument(JSON.parse(row.content));
    const unchanged =
      next.html === row.html &&
      next.markdown === row.markdown &&
      next.readingTimeMinutes === row.reading_time_minutes;
    return unchanged
      ? []
      : [
          `UPDATE ${table} SET html = ${quote(next.html)}, markdown = ${quote(next.markdown)}, reading_time_minutes = ${next.readingTimeMinutes} WHERE ${kind}_id = ${quote(row.id)} AND locale = ${quote(row.locale)} AND updated_at = ${row.updated_at} RETURNING 1 AS written;`,
        ];
  });
});

if (statements.length === 0) {
  process.stdout.write("Every translation is up to date.\n");
  process.exit(0);
}
// Each guarded update returns a row only if it wrote one.
const written = query(statements, [target]).filter(
  (rows) => rows.length > 0
).length;
process.stdout.write(
  `Re-rendered ${written} translation(s); skipped ${statements.length - written} saved meanwhile.\n`
);

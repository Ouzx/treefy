/**
 * Re-derives every stored body (`html`, `markdown`, `reading_time_minutes`) from its Tiptap JSON,
 * for when the renderer changes (syntax highlighting, ADR-038). Only rows whose output changed
 * are written. Run it from apps/api after the change is merged:
 *
 *   node scripts/rerender-documents.ts --local    # the Miniflare database
 *   node scripts/rerender-documents.ts --remote   # production, then purge `posts` and `projects`
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { renderDocument } from "@orkide/content/render";

const target = process.argv.at(2);
if (target !== "--local" && target !== "--remote") {
  process.stderr.write(
    "Usage: node scripts/rerender-documents.ts --local|--remote\n"
  );
  process.exit(1);
}

const wrangler = (...args: string[]) =>
  execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", target, ...args],
    {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf-8",
      maxBuffer: 512 * 1024 * 1024,
    }
  );

interface Row {
  readonly id: string;
  readonly locale: string;
  readonly content: string;
  readonly html: string;
  readonly markdown: string;
  readonly reading_time_minutes: number;
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const statements = (["post", "project"] as const).flatMap((kind) => {
  const table = `${kind}_translation`;
  const [result] = JSON.parse(
    wrangler(
      "--json",
      "--command",
      `SELECT ${kind}_id AS id, locale, content, html, markdown, reading_time_minutes FROM ${table}`
    )
  ) as [{ results: Row[] }];
  return result.results.flatMap((row) => {
    const next = renderDocument(JSON.parse(row.content));
    const unchanged =
      next.html === row.html &&
      next.markdown === row.markdown &&
      next.readingTimeMinutes === row.reading_time_minutes;
    return unchanged
      ? []
      : [
          `UPDATE ${table} SET html = ${quote(next.html)}, markdown = ${quote(next.markdown)}, reading_time_minutes = ${next.readingTimeMinutes} WHERE ${kind}_id = ${quote(row.id)} AND locale = ${quote(row.locale)};`,
        ];
  });
});

if (statements.length > 0) {
  const folder = mkdtempSync(path.join(tmpdir(), "rerender-"));
  const file = path.join(folder, "rerender.sql");
  writeFileSync(file, statements.join("\n"));
  wrangler("--file", file);
  rmSync(folder, { recursive: true });
}
process.stdout.write(`Re-rendered ${statements.length} translation(s).\n`);

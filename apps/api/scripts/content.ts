/**
 * Content as Markdown files with front matter, in and out of D1 (ADR-042). Run it from apps/api,
 * or as `pnpm content:import <dir>` / `pnpm content:export <dir>` from the repository root:
 *
 *   node scripts/content.ts import <dir> [--remote]   # Markdown files → posts and projects
 *   node scripts/content.ts export <dir> [--remote] [--force]   # posts and projects → Markdown files
 *
 * The local Miniflare database is the default. Import validates every document with the API's own
 * input schemas and renders it with `renderDocument`; a document is a draft unless its front
 * matter says otherwise. It is idempotent by slug and language, and never overwrites a translation
 * saved after the last import or export to that database: `<dir>/.content-state.json` keeps the
 * `updated_at` each one had then, and every write is guarded on it. Export likewise never
 * overwrites a file edited since the last import or export wrote or read it (its SHA-256 is kept
 * there too), unless `--force`, and leaves out a document whose table merges cells, which
 * Markdown cannot hold.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  fromMarkdown,
  hasMergedCells,
  renderDocument,
  toMarkdown,
} from "@orkide/content/render";
import { generateId } from "@orkide/db/columns";
import type { RichTextDocument, RichTextNode } from "@orkide/db/rich-text";
import {
  postInputSchema,
  projectInputSchema,
} from "@orkide/validators/content";

import { parseWranglerJson } from "./wrangler-json.ts";

const [command, folder, ...flags] = process.argv.slice(2);
if (
  (command !== "import" && command !== "export") ||
  !folder ||
  flags.some(
    (flag) =>
      flag !== "--remote" && (flag !== "--force" || command !== "export")
  )
) {
  process.stderr.write(
    "Usage: node scripts/content.ts import|export <dir> [--remote] [--force]\n"
  );
  process.exit(1);
}
const target = flags.includes("--remote") ? "--remote" : "--local";
// `pnpm content:import <dir>` runs here, in apps/api; the folder is relative to where it was typed.
const root = path.resolve(process.env.INIT_CWD ?? process.cwd(), folder);

const wrangler = (...args: string[]) =>
  execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", target, "--json", ...args],
    {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf-8",
      maxBuffer: 512 * 1024 * 1024,
    }
  );

/** Rows of each `;`-separated SELECT, in order. */
const select = (sql: string) =>
  (parseWranglerJson(wrangler("--command", sql)) as { results: Row[] }[]).map(
    (result) => result.results
  );

type Row = Record<string, string | number | null>;

const kinds = ["post", "project"] as const;
type Kind = (typeof kinds)[number];

/**
 * What `.content-state.json` keeps: per database, each translation's `updated_at`; per file, the
 * SHA-256 of what was last exported to it or imported from it.
 */
interface State {
  files?: Record<string, string>;
  local?: Record<string, number>;
  remote?: Record<string, number>;
}
const statePath = path.join(root, ".content-state.json");
const database = target === "--remote" ? "remote" : "local";
const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const readState = (): State =>
  existsSync(statePath)
    ? (JSON.parse(readFileSync(statePath, "utf-8")) as State)
    : {};
const stateKey = (kind: Kind, id: string, locale: string) =>
  `${kind}:${id}:${locale}`;

// Front matter: `key: value` lines, each value JSON (a string, number, boolean, null or list) or
// bare text. Export writes JSON, which YAML reads too.
const FRONT_MATTER =
  /^---\r?\n(?<head>[\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)(?<body>[\s\S]*)$/u;

const parseValue = (raw: string): unknown => {
  const value = raw.trim();
  if (value === "") {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return /^\[.*\]$/u.test(value)
      ? value
          .slice(1, -1)
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : value;
  }
};

const parseFile = (source: string) => {
  const match = FRONT_MATTER.exec(source);
  if (!match?.groups) {
    throw new Error("no front matter (--- … ---) at the top");
  }
  const fields: Record<string, unknown> = {};
  for (const line of (match.groups.head ?? "").split(/\r?\n/u)) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) {
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 1) {
      throw new Error(`front matter line without a key: ${line}`);
    }
    fields[line.slice(0, colon).trim()] = parseValue(line.slice(colon + 1));
  }
  return { body: match.groups.body ?? "", fields };
};

const text = (value: unknown) =>
  value === null || value === undefined ? undefined : String(value);

const quote = (value: unknown): string => {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "1" : "0";
  }
  return `'${String(value).replaceAll("'", "''")}'`;
};

const runStatements = (statements: string[]) => {
  const temporary = mkdtempSync(path.join(tmpdir(), "content-"));
  const file = path.join(temporary, "content.sql");
  writeFileSync(file, statements.join("\n"));
  try {
    return parseWranglerJson(wrangler("--file", file)) as {
      results: unknown[];
    }[];
  } finally {
    rmSync(temporary, { recursive: true });
  }
};

// Lookups: every term, project, series, media file and translation, in one round trip.
const [
  categoryRows,
  tagRows,
  seriesRows,
  mediaRows,
  postRows,
  postTranslationRows,
  postTagRows,
  projectRows,
  projectTranslationRows,
  projectTagRows,
] = select(
  [
    "SELECT category_id AS id, locale, slug FROM category_translation",
    "SELECT tag_id AS id, locale, slug FROM tag_translation",
    "SELECT series_id AS id, locale, slug FROM series_translation",
    "SELECT id, key, width, height FROM media",
    "SELECT * FROM post",
    `SELECT post_id AS id, locale, slug, title, summary, content, seo_title, seo_description, updated_at FROM post_translation`,
    "SELECT post_id AS id, tag_id FROM post_tag",
    "SELECT * FROM project",
    `SELECT project_id AS id, locale, slug, title, summary, content, seo_title, seo_description, updated_at FROM project_translation`,
    "SELECT project_id AS id, tag_id FROM project_tag",
  ].join(";\n")
) as Row[][] as [
  Row[],
  Row[],
  Row[],
  Row[],
  Row[],
  Row[],
  Row[],
  Row[],
  Row[],
  Row[],
];

const translationsOf: Record<Kind, Row[]> = {
  post: postTranslationRows,
  project: projectTranslationRows,
};

/** A term's (or project's) id by its slug in a language; a slug that matches nothing throws. */
const idBySlug = (
  rows: Row[],
  what: string,
  locale: string,
  slug: unknown
): string | null | undefined => {
  if (slug === undefined) {
    return undefined;
  }
  if (slug === null || slug === "") {
    return null;
  }
  const row = rows.find((each) => each.locale === locale && each.slug === slug);
  if (!row) {
    throw new Error(`no ${what} "${String(slug)}" in ${locale}`);
  }
  return String(row.id);
};

/** A slug by an id in a language, for export; `null` when it has no translation there. */
const slugById = (rows: Row[], id: unknown, locale: unknown) =>
  id === null
    ? null
    : (rows.find((each) => each.id === id && each.locale === locale)?.slug ??
      null);

/** Images that point at the media route get their media id and size back. */
const withMedia = (nodes: readonly RichTextNode[]): RichTextNode[] =>
  nodes.map((node) => {
    const file = /^\/api\/media\/(?<file>[^?#]+)/u.exec(
      String(node.attrs?.src ?? "")
    )?.groups?.file;
    const media =
      node.type === "image" && file
        ? mediaRows.find((row) => row.key === `media/${file}`)
        : undefined;
    return {
      ...node,
      ...(media
        ? {
            attrs: {
              ...node.attrs,
              height: media.height,
              mediaId: media.id,
              width: media.width,
            },
          }
        : {}),
      ...(node.content ? { content: withMedia(node.content) } : {}),
    };
  });

/** One file: one translation of a document. */
interface Entry {
  readonly file: string;
  readonly locale: string;
  readonly fields: Record<string, unknown>;
  readonly body: string;
}

interface Imported {
  readonly kind: Kind;
  readonly entries: Entry[];
}

/** The files under the folder, grouped by document: a shared id, or the slug already stored. */
const readDocuments = () => {
  const documents = new Map<string, Imported>();
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .flatMap((entry) =>
      entry.isFile() && entry.name.endsWith(".md")
        ? [path.join(entry.parentPath, entry.name)]
        : []
    )
    .toSorted();
  for (const file of files) {
    const name = path.relative(root, file);
    try {
      const { body, fields } = parseFile(readFileSync(file, "utf-8"));
      const kind = fields.type;
      if (kind !== "post" && kind !== "project") {
        throw new Error("`type` must be post or project");
      }
      const locale = String(fields.locale ?? "");
      const stored = translationsOf[kind].find(
        (row) => row.locale === locale && row.slug === fields.slug
      );
      const id = text(fields.id) ?? (stored ? String(stored.id) : generateId());
      if (stored && String(stored.id) !== id) {
        throw new Error(
          `slug "${String(fields.slug)}" belongs to another ${kind}`
        );
      }
      const document = documents.get(id) ?? { entries: [], kind };
      document.entries.push({ body, fields, file: name, locale });
      documents.set(id, document);
    } catch (error) {
      process.stdout.write(`✗ ${name}: ${(error as Error).message}\n`);
    }
  }
  return documents;
};

/** A file's own document fields, with references resolved in its language. */
const fieldsOf = (kind: Kind, own: Record<string, unknown>, locale: string) => {
  const shared = {
    coverMediaId: own.cover,
    publishedAt: own.publishedAt,
    scheduledAt: own.scheduledAt,
    status: own.status,
    tagIds: Array.isArray(own.tags)
      ? own.tags.map((slug) => idBySlug(tagRows, "tag", locale, slug))
      : undefined,
  };
  return kind === "post"
    ? {
        ...shared,
        categoryId: idBySlug(categoryRows, "category", locale, own.category),
        projectId: idBySlug(
          projectTranslationRows,
          "project",
          locale,
          own.project
        ),
        seriesId: idBySlug(seriesRows, "series", locale, own.series),
        seriesPosition: own.seriesPosition,
      }
    : {
        ...shared,
        completedAt: own.completedAt,
        featured: own.featured,
        position: own.position,
        repositoryUrl: own.repositoryUrl,
        startedAt: own.startedAt,
        websiteUrl: own.websiteUrl,
      };
};

/** The document as the API would accept it: every file's fields (the first to name one wins). */
const validate = ({ kind, entries }: Imported) => {
  const fields: Record<string, unknown> = {};
  for (const { fields: own, locale } of entries) {
    for (const [key, value] of Object.entries(fieldsOf(kind, own, locale))) {
      fields[key] ??= value;
    }
  }
  const translations = entries.map(({ body, fields: own, locale }) => ({
    content: {
      content: withMedia(fromMarkdown(body).content),
      type: "doc",
    } as RichTextDocument,
    locale,
    seoDescription: text(own.seoDescription) ?? null,
    seoTitle: text(own.seoTitle) ?? null,
    slug: text(own.slug) ?? "",
    summary: text(own.summary) ?? "",
    title: text(own.title) ?? "",
  }));
  if (
    fields.publishedAt !== null &&
    fields.publishedAt !== undefined &&
    !Number.isFinite(new Date(String(fields.publishedAt)).getTime())
  ) {
    throw new Error(`publishedAt: ${String(fields.publishedAt)} is not a date`);
  }
  // Drafts by default.
  const input = { status: "draft", ...fields, translations };
  const parsed =
    kind === "post"
      ? postInputSchema.safeParse(input)
      : projectInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")
    );
  }
  return { fields, input: parsed.data };
};

const storedTranslation = (kind: Kind, id: string, locale: string) =>
  translationsOf[kind].find((row) => row.id === id && row.locale === locale);

/** Why a stored translation must not be written, or `undefined` when it may be. */
const guardFails = (
  kind: Kind,
  id: string,
  locale: string,
  known: Record<string, number>
) => {
  const stored = storedTranslation(kind, id, locale);
  const seen = known[stateKey(kind, id, locale)];
  if (!stored || seen === Number(stored.updated_at)) {
    return;
  }
  return seen === undefined
    ? "not imported from here before"
    : "edited after the last import";
};

const time = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(String(value)).getTime();

/** The document row's own columns, from its validated fields. */
const documentRow = (
  kind: Kind,
  { fields, input }: ReturnType<typeof validate>,
  now: number
) => ({
  ...(kind === "post"
    ? {
        category_id: fields.categoryId ?? null,
        project_id: fields.projectId ?? null,
        series_id: fields.seriesId ?? null,
        series_position: fields.seriesId ? (fields.seriesPosition ?? 1) : null,
      }
    : {
        completed_at: time(fields.completedAt),
        featured: Boolean(fields.featured),
        position: fields.position ?? 0,
        repository_url: fields.repositoryUrl ?? null,
        started_at: time(fields.startedAt),
        website_url: fields.websiteUrl ?? null,
      }),
  cover_media_id: input.coverMediaId ?? null,
  scheduled_at:
    input.status === "scheduled"
      ? time(input.scheduledAt?.toISOString())
      : null,
  status: input.status ?? "draft",
  updated_at: now,
});

const assignments = (values: Record<string, unknown>) =>
  Object.entries(values)
    .map(([key, value]) => `${key} = ${quote(value)}`)
    .join(", ");

/**
 * The SQL that writes one document: its row and tags (a stored document's only behind a
 * translation's guard, so a new translation alone leaves them be), then each writable translation,
 * guarded on the `updated_at` the last import saw. Returns the statements and, per translation, the
 * index of its statement among them.
 */
const documentStatements = (
  kind: Kind,
  id: string,
  validated: ReturnType<typeof validate>,
  writable: ReadonlySet<string>,
  now: number
) => {
  const { fields, input } = validated;
  const column = `${kind}_id`;
  const exists = (kind === "post" ? postRows : projectRows).some(
    (row) => row.id === id
  );
  const guarded = [...writable]
    .map((locale) => storedTranslation(kind, id, locale))
    .find((row) => row !== undefined);
  const guard = guarded
    ? ` AND EXISTS (SELECT 1 FROM ${kind}_translation WHERE ${column} = ${quote(id)} AND locale = ${quote(guarded.locale)} AND updated_at = ${guarded.updated_at})`
    : "";
  const row = documentRow(kind, validated, now);
  // A published document keeps its first publication date unless the file names one.
  let published = "NULL";
  if (input.status === "published") {
    published = fields.publishedAt
      ? quote(time(fields.publishedAt))
      : `COALESCE(${exists ? "published_at" : "NULL"}, ${now})`;
  }
  const statements: string[] = [];
  const ownFields = !exists || guarded !== undefined;
  if (!exists) {
    statements.push(
      `INSERT INTO ${kind} (id, ${Object.keys(row).join(", ")}, published_at) VALUES (${quote(id)}, ${Object.values(row).map(quote).join(", ")}, ${published});`
    );
  } else if (ownFields) {
    statements.push(
      `UPDATE ${kind} SET ${assignments(row)}, published_at = ${published} WHERE id = ${quote(id)}${guard};`,
      `DELETE FROM ${kind}_tag WHERE ${column} = ${quote(id)}${guard};`
    );
  }
  for (const tag of ownFields ? new Set(input.tagIds) : []) {
    statements.push(
      `INSERT INTO ${kind}_tag (${column}, tag_id) SELECT ${quote(id)}, ${quote(tag)} WHERE 1${guard};`
    );
  }
  const indexes = new Map<string, number>();
  for (const translation of input.translations) {
    if (!writable.has(translation.locale)) {
      continue;
    }
    const rendered = renderDocument(translation.content);
    const values = {
      content: JSON.stringify(translation.content),
      html: rendered.html,
      markdown: rendered.markdown,
      reading_time_minutes: rendered.readingTimeMinutes,
      seo_description: translation.seoDescription ?? null,
      seo_title: translation.seoTitle ?? null,
      slug: translation.slug,
      summary: translation.summary,
      title: translation.title,
      updated_at: now,
    };
    const stored = storedTranslation(kind, id, translation.locale);
    indexes.set(translation.locale, statements.length);
    statements.push(
      stored
        ? `UPDATE ${kind}_translation SET ${assignments(values)} WHERE ${column} = ${quote(id)} AND locale = ${quote(translation.locale)} AND updated_at = ${stored.updated_at} RETURNING 1 AS written;`
        : `INSERT INTO ${kind}_translation (${column}, locale, ${Object.keys(values).join(", ")}) VALUES (${quote(id)}, ${quote(translation.locale)}, ${Object.values(values).map(quote).join(", ")}) RETURNING 1 AS written;`
    );
  }
  return { indexes, statements };
};

const importFiles = () => {
  const state = readState();
  const known = { ...state[database] };
  const hashes = { ...state.files };
  const now = Date.now();
  const statements: string[] = [];
  /** Statement index → the translation it writes, to record what was written. */
  const written = new Map<number, { key: string; file: string }>();
  let skipped = 0;

  for (const [id, document] of readDocuments()) {
    const { kind, entries } = document;
    try {
      const validated = validate(document);
      const writable = new Set<string>();
      for (const { file, locale } of entries) {
        const reason = guardFails(kind, id, locale, known);
        if (reason) {
          skipped += 1;
          process.stdout.write(`- ${file}: skipped, ${reason}\n`);
        } else {
          writable.add(locale);
        }
      }
      if (writable.size > 0) {
        const own = documentStatements(kind, id, validated, writable, now);
        for (const { file, locale } of entries) {
          const index = own.indexes.get(locale);
          if (index !== undefined) {
            written.set(statements.length + index, {
              file,
              key: stateKey(kind, id, locale),
            });
          }
        }
        statements.push(...own.statements);
      }
    } catch (error) {
      skipped += entries.length;
      const files = entries.map((entry) => entry.file).join(", ");
      process.stdout.write(`✗ ${files}: ${(error as Error).message}\n`);
    }
  }

  if (statements.length === 0) {
    process.stdout.write(`Nothing to write; ${skipped} file(s) skipped.\n`);
    return;
  }
  const results = runStatements(statements);
  // The local runtime answers per statement; the remote import may only answer with a summary.
  const perStatement = results.length === statements.length;
  let imported = 0;
  for (const [index, { key, file }] of written) {
    if (perStatement && (results[index]?.results.length ?? 0) === 0) {
      skipped += 1;
      process.stdout.write(`- ${file}: skipped, saved while importing\n`);
    } else {
      known[key] = now;
      // The file now matches its row, so a later export may overwrite it.
      hashes[file] = sha256(readFileSync(path.join(root, file), "utf-8"));
      imported += 1;
      process.stdout.write(`✓ ${file}\n`);
    }
  }
  writeFileSync(
    statePath,
    `${JSON.stringify({ ...state, [database]: known, files: hashes }, null, 2)}\n`
  );
  process.stdout.write(
    `Imported ${imported}, skipped ${skipped}. On a deployed site, purge \`posts\` and \`projects\` (save any post and any project).\n`
  );
};

/** One front matter line; JSON values, which YAML reads as written. */
const line = (key: string, value: unknown) =>
  value === undefined ? [] : [`${key}: ${JSON.stringify(value)}`];

const iso = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(Number(value)).toISOString();

const exportFiles = () => {
  const state = readState();
  const known = { ...state[database] };
  const hashes = { ...state.files };
  const force = flags.includes("--force");
  let count = 0;
  let skipped = 0;
  for (const kind of kinds) {
    const documents = kind === "post" ? postRows : projectRows;
    const tags = kind === "post" ? postTagRows : projectTagRows;
    mkdirSync(path.join(root, `${kind}s`), { recursive: true });
    for (const translation of translationsOf[kind]) {
      const document = documents.find((row) => row.id === translation.id);
      if (!document) {
        continue;
      }
      const { locale } = translation;
      const front = [
        ...line("type", kind),
        ...line("id", document.id),
        ...line("locale", locale),
        ...line("slug", translation.slug),
        ...line("title", translation.title),
        ...line("summary", translation.summary),
        ...line("seoTitle", translation.seo_title),
        ...line("seoDescription", translation.seo_description),
        ...line("status", document.status),
        ...line("publishedAt", iso(document.published_at)),
        ...line("scheduledAt", iso(document.scheduled_at)),
        ...line("cover", document.cover_media_id),
        ...line(
          "tags",
          tags.flatMap((row) => {
            const slug =
              row.id === document.id
                ? slugById(tagRows, row.tag_id, locale)
                : null;
            return slug === null ? [] : [slug];
          })
        ),
        ...(kind === "post"
          ? [
              ...line(
                "category",
                slugById(categoryRows, document.category_id, locale)
              ),
              ...line(
                "project",
                slugById(projectTranslationRows, document.project_id, locale)
              ),
              ...line(
                "series",
                slugById(seriesRows, document.series_id, locale)
              ),
              ...line("seriesPosition", document.series_position),
            ]
          : [
              ...line("featured", Boolean(document.featured)),
              ...line("position", document.position),
              ...line("websiteUrl", document.website_url),
              ...line("repositoryUrl", document.repository_url),
              ...line("startedAt", iso(document.started_at)),
              ...line("completedAt", iso(document.completed_at)),
            ]),
      ];
      const content = JSON.parse(
        String(translation.content)
      ) as RichTextDocument;
      const file = `${kind}s/${translation.slug}.${locale}.md`;
      if (hasMergedCells(content)) {
        skipped += 1;
        process.stdout.write(
          `✗ ${file}: a table merges cells, which Markdown cannot hold; it stays in the database only\n`
        );
        continue;
      }
      const output = `---\n${front.join("\n")}\n---\n${toMarkdown(content)}\n`;
      const onDisk = existsSync(path.join(root, file))
        ? readFileSync(path.join(root, file), "utf-8")
        : undefined;
      if (
        !force &&
        onDisk !== undefined &&
        onDisk !== output &&
        hashes[file] !== sha256(onDisk)
      ) {
        skipped += 1;
        process.stdout.write(
          `- ${file}: skipped, edited since the last export or import (import it, or --force)\n`
        );
        continue;
      }
      writeFileSync(path.join(root, file), output);
      hashes[file] = sha256(output);
      // The files now match the rows: importing them again (edited or not) may update them.
      known[stateKey(kind, String(document.id), String(locale))] = Number(
        translation.updated_at
      );
      count += 1;
    }
  }
  writeFileSync(
    statePath,
    `${JSON.stringify({ ...state, [database]: known, files: hashes }, null, 2)}\n`
  );
  process.stdout.write(
    `Exported ${count} translation(s) to ${root}${skipped ? `; skipped ${skipped}` : ""}.\n`
  );
};

if (command === "import") {
  importFiles();
} else {
  exportFiles();
}

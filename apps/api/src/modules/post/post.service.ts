import type { Locale } from "@orkide/i18n";
import type {
  PostDetail,
  PostInput,
  PostRecord,
  PostSummary,
  ProjectCard,
} from "@orkide/validators/content";

import { purge } from "../../core/cache.ts";
import { ApiError } from "../../core/errors.ts";
import { decodeCursor, paginate } from "../../shared/cursor.ts";
import {
  pickTranslation,
  renderTranslations,
  toAlternates,
  toIso,
  toMedia,
  toPublication,
  toRecordTranslations,
  toTerm,
  toTerms,
} from "../../shared/documents.ts";
import * as repository from "./post.repository.ts";

type PublishedRow = Awaited<
  ReturnType<typeof repository.listPublished>
>[number];
type DetailRow = NonNullable<
  Awaited<ReturnType<typeof repository.findPublishedBySlug>>
>;
type AdminRow = NonNullable<Awaited<ReturnType<typeof repository.findById>>>;

const toSummary = (
  row: PublishedRow | DetailRow,
  locale: Locale
): PostSummary | null => {
  const translation = pickTranslation(row.translations, locale);
  if (!translation) {
    return null;
  }
  return {
    alternates: toAlternates(row.translations),
    category: row.category ? toTerm(row.category, locale) : null,
    cover: row.cover ? toMedia(row.cover, locale) : null,
    id: row.id,
    locale,
    publishedAt: toIso(row.publishedAt),
    readingTimeMinutes: translation.readingTimeMinutes,
    slug: translation.slug,
    summary: translation.summary,
    tags: toTerms(row.tags, locale),
    title: translation.title,
  };
};

/** The project a post is about, when it is published in the reader's locale. */
const toProjectCard = (
  project: DetailRow["project"],
  locale: Locale
): ProjectCard | null => {
  const translation = project?.translations[0];
  return project?.status === "published" && translation
    ? {
        cover: project.cover ? toMedia(project.cover, locale) : null,
        slug: translation.slug,
        summary: translation.summary,
        title: translation.title,
      }
    : null;
};

const toRecord = (row: AdminRow): PostRecord => ({
  categoryId: row.categoryId,
  coverMediaId: row.coverMediaId,
  createdAt: row.createdAt.toISOString(),
  id: row.id,
  projectId: row.projectId,
  publishedAt: toIso(row.publishedAt),
  scheduledAt: toIso(row.scheduledAt),
  status: row.status,
  tagIds: row.tags.map((tag) => tag.id),
  translations: toRecordTranslations(row.translations),
  updatedAt: row.updatedAt.toISOString(),
});

export interface ListParams {
  readonly locale: Locale;
  readonly limit: number;
  readonly cursor?: string;
  readonly category?: string;
  readonly tag?: string;
  readonly project?: string;
}

/** Published posts for readers (shared-cached by the route, purged on every write). */
export const listPublished = async ({ cursor, ...params }: ListParams) => {
  const rows = await repository.listPublished({
    ...params,
    cursor: cursor === undefined ? undefined : decodeCursor(cursor),
  });
  const page = paginate(rows, params.limit);
  return {
    items: page.items
      .map((row) => toSummary(row, params.locale))
      .filter((item) => item !== null),
    nextCursor: page.nextCursor,
  };
};

export const getPublished = async (
  locale: Locale,
  slug: string
): Promise<PostDetail> => {
  const row = await repository.findPublishedBySlug(locale, slug);
  const summary = row ? toSummary(row, locale) : null;
  const translation = row
    ? pickTranslation(row.translations, locale)
    : undefined;
  if (!(row && summary && translation)) {
    throw new ApiError("not_found");
  }
  return {
    ...summary,
    attachments: row.attachments.map((media) => toMedia(media, locale)),
    author: row.author,
    html: row.body.html,
    markdown: row.body.markdown,
    project: toProjectCard(row.project, locale),
    seoDescription: translation.seoDescription,
    seoTitle: translation.seoTitle,
    updatedAt: translation.updatedAt.toISOString(),
  };
};

export const listAll = async (): Promise<PostRecord[]> => {
  const rows = await repository.listAll();
  return rows.map(toRecord);
};

export const getById = async (id: string): Promise<PostRecord> => {
  const row = await repository.findById(id);
  if (!row) {
    throw new ApiError("not_found");
  }
  return toRecord(row);
};

const toWrite = (input: PostInput, previous?: PostRecord) => ({
  ...toPublication(input, previous),
  categoryId: input.categoryId ?? null,
  coverMediaId: input.coverMediaId ?? null,
  projectId: input.projectId ?? null,
  tagIds: input.tagIds,
  translations: renderTranslations(input.translations),
});

export const create = async (
  input: PostInput,
  authorId: string
): Promise<PostRecord> => {
  const id = await repository.create({ ...toWrite(input), authorId });
  await purge("posts");
  return getById(id);
};

export const update = async (
  id: string,
  input: PostInput
): Promise<PostRecord> => {
  const previous = await getById(id);
  await repository.update(id, toWrite(input, previous));
  await purge("posts");
  return getById(id);
};

export const remove = async (id: string): Promise<void> => {
  if (!(await repository.remove(id))) {
    throw new ApiError("not_found");
  }
  await purge("posts");
};

/** Cron: publishes due scheduled posts and invalidates the public cache when anything changed. */
export const publishDue = async (now: Date): Promise<number> => {
  const published = await repository.publishDue(now);
  if (published > 0) {
    await purge("posts");
  }
  return published;
};

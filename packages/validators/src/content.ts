import { models } from "@orkide/db/models";
import { z } from "zod";

import {
  alternateSchema,
  idSchema,
  isoDateSchema,
  localeSchema,
  safeRichTextDocumentSchema,
  slugSchema,
  uniqueLocales,
} from "./common.ts";
import { TEXT_MAX } from "./limits.ts";
import { mediaSchema } from "./media.ts";
import { termSchema } from "./taxonomy.ts";

/**
 * Editable fields of a translated document. Derived columns (`html`, `markdown`,
 * `readingTimeMinutes`) are computed on save and never accepted from clients.
 */
const documentTranslationInputSchema = models.insert.postTranslation
  .pick({ seoDescription: true, seoTitle: true })
  .extend({
    content: safeRichTextDocumentSchema,
    locale: localeSchema,
    seoDescription: z.string().trim().max(TEXT_MAX.seoDescription).nullish(),
    seoTitle: z.string().trim().max(TEXT_MAX.seoTitle).nullish(),
    slug: slugSchema,
    summary: z.string().trim().min(1).max(TEXT_MAX.summary),
    title: z.string().trim().min(1).max(TEXT_MAX.title),
  });

const translationsSchema = z
  .array(documentTranslationInputSchema)
  .min(1)
  .refine(uniqueLocales, "Each locale can only be translated once.");

const scheduleRefinement = <
  T extends { status?: string; scheduledAt?: Date | null },
>(
  input: T
) =>
  input.status !== "scheduled" ||
  (input.scheduledAt !== null && input.scheduledAt !== undefined);

const SCHEDULE_ISSUE = {
  message: "Scheduled content needs a publication date.",
  path: ["scheduledAt"],
};

/** Timestamps an admin record carries on the wire. */
const recordTimestamps = {
  createdAt: isoDateSchema,
  id: idSchema,
  publishedAt: isoDateSchema.nullable(),
  scheduledAt: isoDateSchema.nullable(),
  updatedAt: isoDateSchema,
};

// Unrefined bases: zod forbids `.extend()` on refined objects, so inputs refine and records extend.
const postFieldsSchema = models.insert.post.pick({ status: true }).extend({
  categoryId: idSchema.nullish(),
  coverMediaId: idSchema.nullish(),
  /** The project the post is about. */
  projectId: idSchema.nullish(),
  scheduledAt: z.coerce.date().nullish(),
  /** The series the post is a part of, and its place in it (parts are read in this order). */
  seriesId: idSchema.nullish(),
  seriesPosition: z.number().int().min(1).max(999).nullish(),
  tagIds: z.array(idSchema).max(20).default([]),
  translations: translationsSchema,
});

const projectFieldsSchema = models.insert.project
  .pick({ featured: true, position: true, status: true })
  .extend({
    completedAt: z.coerce.date().nullish(),
    coverMediaId: idSchema.nullish(),
    repositoryUrl: z.url({ protocol: /^https$/u }).nullish(),
    scheduledAt: z.coerce.date().nullish(),
    startedAt: z.coerce.date().nullish(),
    tagIds: z.array(idSchema).max(20).default([]),
    translations: translationsSchema,
    websiteUrl: z.url({ protocol: /^https$/u }).nullish(),
  });

export const postInputSchema = postFieldsSchema.refine(
  scheduleRefinement,
  SCHEDULE_ISSUE
);
export const projectInputSchema = projectFieldsSchema.refine(
  scheduleRefinement,
  SCHEDULE_ISSUE
);

/** Full editable state of a post, as loaded by the admin editor. */
export const postRecordSchema = postFieldsSchema.extend({
  ...recordTimestamps,
  categoryId: idSchema.nullable(),
  coverMediaId: idSchema.nullable(),
  projectId: idSchema.nullable(),
  seriesId: idSchema.nullable(),
  seriesPosition: z.number().int().nullable(),
  status: models.select.post.shape.status,
});

/** Full editable state of a project, as loaded by the admin editor. */
export const projectRecordSchema = projectFieldsSchema.extend({
  ...recordTimestamps,
  completedAt: isoDateSchema.nullable(),
  coverMediaId: idSchema.nullable(),
  featured: z.boolean(),
  position: z.number().int(),
  repositoryUrl: z.string().nullable(),
  startedAt: isoDateSchema.nullable(),
  status: models.select.project.shape.status,
  websiteUrl: z.string().nullable(),
});

/** Reader-facing card shared by post and project listings. */
export const documentSummarySchema = z.object({
  alternates: z.array(alternateSchema),
  cover: mediaSchema.nullable(),
  id: idSchema,
  locale: localeSchema,
  publishedAt: isoDateSchema.nullable(),
  readingTimeMinutes: z.number().int().positive(),
  slug: slugSchema,
  summary: z.string(),
  tags: z.array(termSchema),
  title: z.string(),
});

export const documentDetailSchema = documentSummarySchema.extend({
  html: z.string(),
  /** The same content as Markdown, for `.md` alternates, feeds and AI agents. */
  markdown: z.string(),
  /** URL of the drawn link-preview image (1200×630); `null` until it is drawn. */
  preview: z.string().nullable(),
  seoDescription: z.string().nullable(),
  seoTitle: z.string().nullable(),
  updatedAt: isoDateSchema,
});

/** The project a post is about, as the post's page links to it. */
export const projectCardSchema = documentSummarySchema.pick({
  cover: true,
  slug: true,
  summary: true,
  title: true,
});

/** A published part of a series, numbered from 1 in reading order. */
export const seriesPartSchema = z.object({
  position: z.number().int().positive(),
  slug: slugSchema,
  title: z.string(),
});

/** The series a post is a part of: where the post stands and every published part, in one language. */
export const postSeriesSchema = seriesPartSchema.extend({
  parts: z.array(seriesPartSchema),
  total: z.number().int().positive(),
});

export const postSummarySchema = documentSummarySchema.extend({
  category: termSchema.nullable(),
});
export const postDetailSchema = documentDetailSchema.extend({
  attachments: z.array(mediaSchema),
  author: z
    .object({ image: z.string().nullable(), name: z.string() })
    .nullable(),
  category: termSchema.nullable(),
  /** The published project the post is about, in the same locale; `null` when there is none. */
  project: projectCardSchema.nullable(),
  /** The series the post is a part of (`position` is this post's), in the same locale; else `null`. */
  series: postSeriesSchema.nullable(),
});

export const projectSummarySchema = documentSummarySchema.extend({
  featured: z.boolean(),
  repositoryUrl: z.string().nullable(),
  websiteUrl: z.string().nullable(),
});
export const projectDetailSchema = documentDetailSchema.extend({
  completedAt: isoDateSchema.nullable(),
  featured: z.boolean(),
  repositoryUrl: z.string().nullable(),
  startedAt: isoDateSchema.nullable(),
  websiteUrl: z.string().nullable(),
});

/** Public listing filters. */
export const postListQuerySchema = z.object({
  category: slugSchema.optional(),
  /** Posts about the project with this localized slug. */
  project: slugSchema.optional(),
  tag: slugSchema.optional(),
});

export type PostInput = z.infer<typeof postInputSchema>;
export type PostRecord = z.infer<typeof postRecordSchema>;
export type ProjectRecord = z.infer<typeof projectRecordSchema>;
export type DocumentTranslationInput = z.infer<
  typeof documentTranslationInputSchema
>;
export type ProjectInput = z.infer<typeof projectInputSchema>;
export type PostSummary = z.infer<typeof postSummarySchema>;
export type PostDetail = z.infer<typeof postDetailSchema>;
export type ProjectCard = z.infer<typeof projectCardSchema>;
export type PostSeries = z.infer<typeof postSeriesSchema>;
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

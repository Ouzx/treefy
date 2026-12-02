import {
  index,
  integer,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import {
  id,
  locale,
  ref,
  slug,
  defineTable,
  timestamp,
  timestamps,
} from "../columns.ts";
import type { RichTextDocument } from "../rich-text.ts";
import { user } from "./auth.ts";
import { media } from "./media.ts";
import { category, series, tag } from "./taxonomy.ts";

/** Lifecycle of publishable content. `scheduled` rows are published by a cron trigger. */
export const publicationStatuses = [
  "draft",
  "scheduled",
  "published",
  "archived",
] as const;

const publication = () => ({
  status: text({ enum: publicationStatuses }).notNull().default("draft"),
  publishedAt: timestamp(),
  scheduledAt: timestamp(),
});

/**
 * Per-locale document body. `content` (Tiptap JSON) is the source of truth;
 * `html` and `markdown` are derived on save for rendering and for AI-readable alternates.
 */
const document = () => ({
  locale: locale(),
  slug: slug(),
  title: text().notNull(),
  summary: text().notNull(),
  content: text({ mode: "json" }).$type<RichTextDocument>().notNull(),
  html: text().notNull(),
  markdown: text().notNull(),
  readingTimeMinutes: integer().notNull().default(1),
  seoTitle: text(),
  seoDescription: text(),
  ...timestamps(),
});

export const project = defineTable(
  "project",
  {
    id: id(),
    coverMediaId: ref().references(() => media.id, { onDelete: "set null" }),
    websiteUrl: text(),
    repositoryUrl: text(),
    featured: integer({ mode: "boolean" }).notNull().default(false),
    position: integer().notNull().default(0),
    startedAt: timestamp(),
    completedAt: timestamp(),
    ...publication(),
    ...timestamps(),
  },
  (table) => [
    index("project_status_position_idx").on(table.status, table.position),
  ]
);

export const post = defineTable(
  "post",
  {
    id: id(),
    authorId: ref().references(() => user.id, { onDelete: "set null" }),
    categoryId: ref().references(() => category.id, { onDelete: "set null" }),
    coverMediaId: ref().references(() => media.id, { onDelete: "set null" }),
    /** The project this post is about, if any. */
    projectId: ref().references(() => project.id, { onDelete: "set null" }),
    /** The series the post is a part of, if any, and its place in it (1 is the first part). */
    seriesId: ref().references(() => series.id, { onDelete: "set null" }),
    seriesPosition: integer(),
    ...publication(),
    ...timestamps(),
  },
  (table) => [
    index("post_status_published_idx").on(table.status, table.publishedAt),
    index("post_category_idx").on(table.categoryId),
    index("post_project_idx").on(table.projectId),
    index("post_series_idx").on(table.seriesId, table.seriesPosition),
  ]
);

export const postTranslation = defineTable(
  "post_translation",
  {
    postId: ref()
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    ...document(),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.locale] }),
    uniqueIndex("post_translation_slug_idx").on(table.locale, table.slug),
  ]
);

export const postTag = defineTable(
  "post_tag",
  {
    postId: ref()
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    tagId: ref()
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.tagId] }),
    index("post_tag_tag_idx").on(table.tagId),
  ]
);

/** Files attached to a post (downloads, galleries), in display order. */
export const postAttachment = defineTable(
  "post_attachment",
  {
    postId: ref()
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    mediaId: ref()
      .notNull()
      .references(() => media.id, { onDelete: "cascade" }),
    position: integer().notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.postId, table.mediaId] })]
);

export const projectTranslation = defineTable(
  "project_translation",
  {
    projectId: ref()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    ...document(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.locale] }),
    uniqueIndex("project_translation_slug_idx").on(table.locale, table.slug),
  ]
);

export const projectTag = defineTable(
  "project_tag",
  {
    projectId: ref()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    tagId: ref()
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.tagId] }),
    index("project_tag_tag_idx").on(table.tagId),
  ]
);

/**
 * Editable site content: one section (`key`) in one locale, as JSON validated by that section's
 * schema (`@orkide/validators/site`). A section without a row shows the content the site ships.
 */
export const siteBlock = defineTable(
  "site_block",
  {
    id: id(),
    locale: locale(),
    key: text().notNull(),
    data: text({ mode: "json" }).$type<unknown>().notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("site_block_locale_key_idx").on(table.locale, table.key),
  ]
);

/**
 * The link-preview image drawn for one translation of a published post or project (ADR-047).
 * `documentId` is the post's or project's id (UUIDv7, unique across both). A row without a `key` is
 * queued and not drawn yet; `hash` digests the card that was drawn, so an unchanged card is never
 * drawn twice. `key` is the content-addressed R2 object, served like any uploaded image.
 */
export const linkPreview = defineTable(
  "link_preview",
  {
    documentId: ref().notNull(),
    locale: locale(),
    hash: text(),
    key: text(),
    ...timestamps(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.locale] })]
);

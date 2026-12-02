import { db, generateId } from "@orkide/db";
import {
  category,
  categoryTranslation,
  series,
  seriesTranslation,
  tag,
  tagTranslation,
} from "@orkide/db/schema";
import type {
  CategoryInput,
  SeriesInput,
  TagInput,
} from "@orkide/validators/taxonomy";
import { eq } from "drizzle-orm";

export const listCategories = () =>
  db.query.category.findMany({
    columns: { id: true, parentId: true, position: true },
    orderBy: (table, { asc }) => [asc(table.position), asc(table.createdAt)],
    with: { translations: { columns: { categoryId: false } } },
  });

export const listTags = () =>
  db.query.tag.findMany({
    columns: { id: true },
    orderBy: (table, { asc }) => [asc(table.createdAt)],
    with: { translations: { columns: { tagId: false } } },
  });

export const createCategory = async ({
  translations,
  parentId,
  position,
}: CategoryInput): Promise<string> => {
  const id = generateId();
  await db.batch([
    db.insert(category).values({ id, parentId: parentId ?? null, position }),
    db
      .insert(categoryTranslation)
      .values(
        translations.map((translation) => ({ ...translation, categoryId: id }))
      ),
  ]);
  return id;
};

export const updateCategory = async (
  id: string,
  { translations, parentId, position }: CategoryInput
) => {
  await db.batch([
    db
      .update(category)
      .set({ parentId: parentId ?? null, position })
      .where(eq(category.id, id)),
    db
      .delete(categoryTranslation)
      .where(eq(categoryTranslation.categoryId, id)),
    db
      .insert(categoryTranslation)
      .values(
        translations.map((translation) => ({ ...translation, categoryId: id }))
      ),
  ]);
};

export const removeCategory = async (id: string): Promise<boolean> => {
  const deleted = await db
    .delete(category)
    .where(eq(category.id, id))
    .returning({ id: category.id });
  return deleted.length > 0;
};

export const createTag = async ({
  translations,
}: TagInput): Promise<string> => {
  const id = generateId();
  await db.batch([
    db.insert(tag).values({ id }),
    db
      .insert(tagTranslation)
      .values(
        translations.map((translation) => ({ ...translation, tagId: id }))
      ),
  ]);
  return id;
};

export const updateTag = async (id: string, { translations }: TagInput) => {
  await db.batch([
    db.update(tag).set({ updatedAt: new Date() }).where(eq(tag.id, id)),
    db.delete(tagTranslation).where(eq(tagTranslation.tagId, id)),
    db
      .insert(tagTranslation)
      .values(
        translations.map((translation) => ({ ...translation, tagId: id }))
      ),
  ]);
};

export const removeTag = async (id: string): Promise<boolean> => {
  const deleted = await db
    .delete(tag)
    .where(eq(tag.id, id))
    .returning({ id: tag.id });
  return deleted.length > 0;
};

export const listSeries = () =>
  db.query.series.findMany({
    columns: { id: true },
    orderBy: (table, { asc }) => [asc(table.createdAt)],
    with: { translations: { columns: { seriesId: false } } },
  });

export const createSeries = async ({
  translations,
}: SeriesInput): Promise<string> => {
  const id = generateId();
  await db.batch([
    db.insert(series).values({ id }),
    db
      .insert(seriesTranslation)
      .values(
        translations.map((translation) => ({ ...translation, seriesId: id }))
      ),
  ]);
  return id;
};

export const updateSeries = async (
  id: string,
  { translations }: SeriesInput
) => {
  await db.batch([
    db.update(series).set({ updatedAt: new Date() }).where(eq(series.id, id)),
    db.delete(seriesTranslation).where(eq(seriesTranslation.seriesId, id)),
    db
      .insert(seriesTranslation)
      .values(
        translations.map((translation) => ({ ...translation, seriesId: id }))
      ),
  ]);
};

/** Deletes a series; its posts stay, outside any series. */
export const removeSeries = async (id: string): Promise<boolean> => {
  const deleted = await db
    .delete(series)
    .where(eq(series.id, id))
    .returning({ id: series.id });
  return deleted.length > 0;
};

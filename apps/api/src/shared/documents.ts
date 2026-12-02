import { renderDocument } from "@orkide/content/render";
import type { Locale } from "@orkide/i18n";
import type {
  DocumentTranslationInput,
  PostInput,
} from "@orkide/validators/content";
import type { Media } from "@orkide/validators/media";
import type { Term } from "@orkide/validators/taxonomy";

import { ApiError } from "../core/errors.ts";

/**
 * The wire schema accepts any node shape; the renderer knows the editor's node and mark types and
 * throws on anything else. That is a client error, so it becomes a 422 rather than a 500.
 */
const renderContent = (
  content: DocumentTranslationInput["content"],
  index: number
) => {
  try {
    return renderDocument(content);
  } catch (error) {
    throw new ApiError("validation_failed", {
      cause: error,
      issues: [
        {
          message: error instanceof Error ? error.message : String(error),
          path: ["translations", index, "content"],
        },
      ],
    });
  }
};

/** Adds the derived representations (HTML, Markdown, reading time) to translation inputs. */
export const renderTranslations = (
  translations: readonly DocumentTranslationInput[]
) =>
  translations.map((translation, index) => ({
    ...translation,
    ...renderContent(translation.content, index),
    seoDescription: translation.seoDescription ?? null,
    seoTitle: translation.seoTitle ?? null,
  }));

/** The editable fields of each translation, as an admin record carries them. */
export const toRecordTranslations = (
  translations: readonly DocumentTranslationInput[]
) =>
  translations.map(
    ({ content, locale, seoDescription, seoTitle, slug, summary, title }) => ({
      content,
      locale,
      seoDescription,
      seoTitle,
      slug,
      summary,
      title,
    })
  );

/** Publishing (or scheduling) is a separate permission from editing. */
export const isPublishing = (status: PostInput["status"]): boolean =>
  status === "published" || status === "scheduled";

/**
 * Normalizes publication fields: publishing stamps `publishedAt` once (re-saving keeps the
 * original date), scheduling keeps `scheduledAt`, and other states clear the schedule.
 */
export const toPublication = (
  input: Pick<PostInput, "scheduledAt" | "status">,
  previous?: { readonly publishedAt: string | null }
) => ({
  publishedAt:
    input.status === "published"
      ? new Date(previous?.publishedAt ?? Date.now())
      : null,
  scheduledAt:
    input.status === "scheduled" ? (input.scheduledAt ?? null) : null,
  status: input.status ?? "draft",
});

interface Translated {
  readonly locale: Locale;
}

/** Which document a reader page shows: a published one by its slug, or any one by id (a preview). */
export type DetailMatch = { readonly slug: string } | { readonly id: string };

/** Picks the translation for `locale`; documents without one are not served in that locale. */
export const pickTranslation = <T extends Translated>(
  translations: readonly T[],
  locale: Locale
): T | undefined =>
  translations.find((translation) => translation.locale === locale);

/** Every locale the document is available in, for `hreflang` links and the language switcher. */
export const toAlternates = (
  translations: readonly (Translated & { slug: string })[]
) => translations.map(({ locale, slug }) => ({ locale, slug }));

interface TermRow {
  readonly id: string;
  readonly translations: readonly (Translated & {
    name: string;
    slug: string;
  })[];
}

export const toTerm = (row: TermRow, locale: Locale): Term | null => {
  const translation = pickTranslation(row.translations, locale);
  return translation
    ? { id: row.id, name: translation.name, slug: translation.slug }
    : null;
};

export const toTerms = (rows: readonly TermRow[], locale: Locale): Term[] =>
  rows
    .map((row) => toTerm(row, locale))
    .filter((term): term is Term => term !== null);

interface MediaRow {
  readonly id: string;
  readonly key: string;
  readonly mimeType: string;
  readonly size: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly placeholder: string | null;
  readonly translations: readonly (Translated & {
    alt: string;
    caption: string | null;
  })[];
}

/** Public URL of a stored object; served (and transformed for images) by the media module. */
export const mediaUrl = (key: string): `/api/media/${string}` =>
  `/api/media/${key.replace(/^media\//u, "")}`;

/** URL of a document's drawn link preview in the requested locale, once it exists. */
export const toPreview = (
  previews: readonly { readonly key: string | null }[]
): string | null => {
  const key = previews[0]?.key;
  return key ? mediaUrl(key) : null;
};

export const toMedia = (row: MediaRow, locale: Locale): Media => {
  const translation = pickTranslation(row.translations, locale);
  return {
    alt: translation?.alt ?? "",
    caption: translation?.caption ?? null,
    height: row.height,
    id: row.id,
    mimeType: row.mimeType,
    placeholder: row.placeholder,
    size: row.size,
    url: mediaUrl(row.key),
    width: row.width,
  };
};

export const toIso = (date: Date | null): string | null =>
  date?.toISOString() ?? null;

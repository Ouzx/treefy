import type { Locale } from "@orkide/i18n";
import { baseLocale } from "@orkide/i18n";
import { m } from "@orkide/i18n/messages";
import { localizeHref } from "@orkide/i18n/runtime";

/**
 * The languages the site serves: English only (ADR-037). Turkish stays in the content, the admin
 * and the messages, so it can come back by adding it here and dropping the middleware's move.
 */
export const siteLocales: readonly Locale[] = [baseLocale];

/** Localized path of the same page in each served locale (for `hreflang`). */
export type Alternates = Partial<Record<Locale, string>>;

/** Alternates of a page whose path is identical across locales (only the prefix changes). */
export const pageAlternates = (path: string): Alternates =>
  Object.fromEntries(
    siteLocales.map((locale) => [locale, localizeHref(path, { locale })])
  );

/** Alternates of a document or term whose slug is translated per locale. */
export const documentAlternates = (
  section: `/${string}`,
  alternates: readonly { locale: Locale; slug: string }[]
): Alternates =>
  Object.fromEntries(
    alternates.flatMap(({ locale, slug }) =>
      siteLocales.includes(locale)
        ? [[locale, localizeHref(`${section}/${slug}`, { locale })]]
        : []
    )
  );

/** BCP 47 tag used for `<html lang>`, `og:locale` and `Intl` formatting. */
export const languageTag = {
  en: "en-US",
  tr: "tr-TR",
} as const satisfies Record<Locale, string>;

export const formatDate = (
  iso: string,
  locale: Locale,
  dateStyle: "long" | "medium" = "long"
): string =>
  new Intl.DateTimeFormat(languageTag[locale], { dateStyle }).format(
    new Date(iso)
  );

/** Each locale's name, written in that locale ("English", "Türkçe"). */
export const localeName = (locale: Locale): string =>
  ({
    en: () => m.locale_name_en({}, { locale }),
    tr: () => m.locale_name_tr({}, { locale }),
  })[locale]();

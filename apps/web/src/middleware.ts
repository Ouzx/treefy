import { baseLocale } from "@orkide/i18n";
import { localizeHref } from "@orkide/i18n/runtime";
import { paraglideMiddleware } from "@orkide/i18n/server";
import { defineMiddleware } from "astro:middleware";

import { markdownAlternate } from "@/shared/lib/markdown.ts";

/**
 * Routing (Paraglide), English only and unprefixed (ADR-037):
 * - A Turkish address (`/tr`, `/tr/portfolyo/x`) moves for good to the same path in English:
 *   Turkish stays in the messages and the content but is not served. The move depends on the URL
 *   alone, so it may be shared-cached.
 * - Every other page renders from its de-localized path, a pure function of its URL — safe to cache.
 *
 * Agents that ask for `text/markdown` get the Markdown alternate of a document page.
 */
export const onRequest = defineMiddleware((context, next) =>
  paraglideMiddleware(context.request, ({ request: delocalized, locale }) => {
    if (locale !== baseLocale) {
      const { pathname, search } = new URL(delocalized.url);
      return new Response(null, {
        headers: {
          "cache-control": "public, max-age=86400",
          location: `${localizeHref(pathname, { locale: baseLocale })}${search}`,
        },
        status: 301,
      });
    }
    context.locals.locale = locale;
    return next(markdownAlternate(delocalized) ?? delocalized);
  })
);

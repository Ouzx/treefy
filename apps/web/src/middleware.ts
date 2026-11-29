import { baseLocale } from "@orkide/i18n";
import { localizeHref } from "@orkide/i18n/runtime";
import { paraglideMiddleware } from "@orkide/i18n/server";
import { defineMiddleware } from "astro:middleware";

/**
 * Routing (Paraglide), English only and unprefixed (ADR-037):
 * - A Turkish address (`/tr`, `/tr/lisans`) moves for good to the same path in English:
 *   Turkish stays in the messages but is not served. The move depends on the URL alone, so it
 *   may be shared-cached.
 * - Every other page renders from its de-localized path, a pure function of its URL — safe to cache.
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
    return next(delocalized);
  })
);

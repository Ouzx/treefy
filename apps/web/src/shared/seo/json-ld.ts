import type { Locale } from "@orkide/i18n";
import { m } from "@orkide/i18n/messages";
import type { Graph } from "schema-dts";

import { languageTag } from "@/shared/lib/i18n.ts";
import { owner, project, siteUrl } from "@/shared/site.ts";

/** The landing page's graph: the site, and treefy as free software by its author. */
export const graph = (locale: Locale): Graph => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      description: m.home_description({}, { locale }),
      inLanguage: languageTag[locale],
      name: m.site_name({}, { locale }),
      url: siteUrl.origin,
    },
    {
      "@type": "SoftwareApplication",
      applicationCategory: "DeveloperApplication",
      author: { "@type": "Person", name: owner.name, url: owner.github },
      description: m.home_description({}, { locale }),
      license: "https://opensource.org/license/mit",
      name: "treefy",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      operatingSystem: "Linux, macOS, Windows",
      sameAs: [project.repo],
      url: siteUrl.origin,
    },
  ],
});

/** JSON-LD for a `<script>` element: content can never close it. */
export const serializeJsonLd = (value: Graph): string =>
  JSON.stringify(value).replaceAll("<", "\\u003c");

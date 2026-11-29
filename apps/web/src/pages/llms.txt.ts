import { baseLocale } from "@orkide/i18n";
import { m } from "@orkide/i18n/messages";
import type { APIRoute } from "astro";

import { cachePage } from "@/shared/lib/cache.ts";
import { absoluteUrl, project } from "@/shared/site.ts";

const options = { locale: baseLocale } as const;

/** `/llms.txt` (https://llmstxt.org): what treefy is, and where its pages, source and releases are. */
export const GET: APIRoute = (context) => {
  cachePage(context);
  const body = [
    `# ${m.site_name({}, options)}`,
    "",
    `> ${m.home_description({}, options)}`,
    "",
    m.hero_lead({}, options),
    "",
    `- [${m.site_name({}, options)}](${absoluteUrl("/")}): ${m.site_tagline({}, options)}`,
    `- [${m.license_title({}, options)}](${absoluteUrl("/license")}): ${m.license_description({}, options)}`,
    `- [GitHub](${project.repo}): ${m.hero_source({}, options)}`,
    `- [${m.footer_releases({}, options)}](${project.releases}): ${m.download_text({}, options)}`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
};

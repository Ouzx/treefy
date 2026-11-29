import { createRoute, z } from "@hono/zod-openapi";
import { localeSchema } from "@orkide/validators/common";
import { previewSampleSchema } from "@orkide/validators/preview";

import { PREVIEW_CSP_HEADER } from "../../client.ts";
import { shareable } from "../../core/cache.ts";
import { createRouter } from "../../core/factory.ts";
import { problems } from "../../core/responses.ts";
import * as service from "./preview.service.ts";

const read = createRoute({
  description:
    "The web Worker serves it at `/try/<sample>`, with the policy as its CSP, and counts the open. Cached for every visitor, purged when a snapshot is uploaded.",
  method: "get",
  middleware: [shareable("previews")] as const,
  path: "/previews/{sample}",
  request: {
    params: z.object({
      sample: previewSampleSchema.openapi({
        param: { in: "path", name: "sample" },
      }),
    }),
    query: z.object({ locale: localeSchema }),
  },
  responses: {
    200: {
      content: { "text/html": { schema: z.string() } },
      description: "The snapshot page",
    },
    ...problems(404, 422),
  },
  summary: "Read a sample repo's snapshot page",
  tags: ["Preview"],
});

export const previewRoutes = createRouter().openapi(read, async (c) => {
  const { csp, html } = await service.page(c.req.valid("param").sample);
  return c.html(html, 200, { [PREVIEW_CSP_HEADER]: csp });
});

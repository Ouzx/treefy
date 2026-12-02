import { createRoute } from "@hono/zod-openapi";
import { searchPageSchema, searchQuerySchema } from "@orkide/validators/search";

import { shareable } from "../../core/cache.ts";
import { createRouter } from "../../core/factory.ts";
import { json, localeQuery, problems } from "../../core/responses.ts";
import * as service from "./search.service.ts";

const SearchPage = searchPageSchema.openapi("SearchPage");

const search = createRoute({
  method: "get",
  // A result shows posts and projects, so a write to either purges it. Every query is its own
  // cache entry; misses cost one FTS query and count against the visitor's API rate limit.
  middleware: [shareable("posts", "projects")] as const,
  path: "/search",
  request: { query: searchQuerySchema.extend(localeQuery.shape) },
  responses: {
    200: json(SearchPage, "Published posts and projects matching the query"),
    ...problems(422, 429),
  },
  summary: "Search published posts and projects",
  tags: ["Search"],
});

export const searchRoutes = createRouter().openapi(search, async (c) => {
  const { page, q } = c.req.valid("query");
  return c.json(await service.search(q, c.var.language, page), 200);
});

import { z } from "zod";

import { documentSummarySchema } from "./content.ts";

/** Results per page, and the deepest page served: a search is read from the top. */
export const SEARCH_PAGE_SIZE = 10;
export const SEARCH_MAX_PAGE = 10;

export const searchQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(SEARCH_MAX_PAGE).default(1),
  q: z.string().trim().min(2).max(100),
});

/**
 * A published post or project matching the query, in the requested locale. `snippet` is the best
 * passage, split into plain text and the words that matched, so a client never renders markup.
 */
export const searchHitSchema = documentSummarySchema
  .pick({ publishedAt: true, slug: true, summary: true, title: true })
  .extend({
    kind: z.enum(["post", "project"]),
    snippet: z.array(z.object({ match: z.boolean(), text: z.string() })),
  });

export const searchPageSchema = z.object({
  items: z.array(searchHitSchema),
  nextPage: z.number().int().nullable(),
});

export type SearchHit = z.infer<typeof searchHitSchema>;
export type SearchPage = z.infer<typeof searchPageSchema>;

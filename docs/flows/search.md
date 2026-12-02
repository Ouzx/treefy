# Search

```tree
Legend: ① must read
Search: every translation of a post or project is kept in a full-text index by the database itself; treefy keeps Orkide's search module unmounted, since its site has no documents to link a hit to (ADR-056)
├── 1. ① Indexed → an FTS5 table, one row per translation (title, summary, Markdown body), filled by triggers on every insert, update and delete of a translation (Orkide's ADR-046) → packages/db/migrations/20261202015933_search/migration.sql
│   ├── Every writer → the services, the scheduling cron, SQL imports and the re-render script all write translations, so all of them keep the index without knowing it
│   ├── Drafts included → status is not indexed; publishing, unpublishing and scheduling change no translation and need no trigger
│   └── Not in Drizzle → the virtual table is hand-written SQL in a custom migration's folder; the schema and snapshots never see it ← see [[docs/flows/database]]
├── 2. Not mounted → Orkide's `GET /api/search` route is kept but not routed in treefy's API, so the site serves no public read of published content → apps/api/src/modules/search/search.routes.ts#searchRoutes
│   ├── Validated → two to a hundred characters, a page from 1 to 10 → packages/validators/src/search.ts#searchQuerySchema
│   ├── Words → letters and digits only, each one quoted, the last one a prefix, so no FTS5 syntax reaches the database → apps/api/src/modules/search/search.service.ts#toMatch
│   └── Throttled → the API's per-visitor rate limit; the page's render passes the visitor's address along ← see [[docs/flows/api-request]]
├── 3. ① Ranked → only published documents, in the asked locale, a title match above a summary match above a body match → apps/api/src/modules/search/search.repository.ts#search
│   └── Snippet → the best passage, its matched words between two control characters, then split into text and matches so no markup is ever sent → apps/api/src/modules/search/search.service.ts#search
├── 4. Cached → per URL under the `posts` and `projects` tags, so every write purges it ← see [[docs/flows/http-cache]]
└── 5. Not shown → treefy's site has no documents, so `/search` redirects to the landing page and no header link points there → apps/web/src/pages/search.astro
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/search/search.service.ts`
- `apps/api/src/modules/search/search.repository.ts`
- `apps/web/src/pages/search.astro`

## Indexed

The tokenizer is `unicode61` with diacritics removed, so `sehir` finds `şehir`; Turkish dotless `ı` stays its own letter. The body is the derived Markdown ([[docs/flows/rich-text]]), so link targets are searchable too. A trigger's delete matches the translation by its unindexed columns, which scans the index: fine for a blog's hundreds of rows, worth a rowid mapping past tens of thousands.

Tests empty every table before each test but the index's shadow tables, which only FTS5 may write (`apps/api/test/setup.ts`).

## Cached

A query is part of the URL, as a listing's cursor is, so the result page and the API response are cached per query like any listing (Orkide's ADR-046). A visitor who sends new queries misses the cache each time and is held back by the API's rate limit, as with a cursor.

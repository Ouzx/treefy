# Types are derived

```tree
Types: a table is declared once, and every type, validator, route and client call is derived from it, never written by hand
├── 1. Table → a Drizzle table with the shared column helpers: UUIDv7 ids, millisecond timestamps, a locale and a slug ← see [[docs/flows/database]] → packages/db/src/columns.ts
├── 2. Models → Zod schemas generated from every table, as insert, select and update → packages/db/src/models.ts#models
├── 3. validators → refine the models with `.pick`, `.omit` and `.extend` for the wire; `z.infer` gives the types → packages/validators/package.json
│   ├── Base before refine → Zod forbids `.extend()` on a refined object, so a base stays unrefined and the edge refines → packages/validators/src/content.ts#postInputSchema
│   ├── Shared pieces → ids, slugs, locales, dates, pagination, safe rich-text links → packages/validators/src/common.ts#slugSchema
│   ├── Limits → the allowed upload types, text lengths and widths, with no imports so a bundle never pulls the models → packages/validators/src/limits.ts#TEXT_MAX
│   └── Per area → posts and projects, taxonomy, media, contact, site, stats ← see [[docs/flows/publishing]]
│       ├── Content → packages/validators/src/content.ts
│       ├── Taxonomy → packages/validators/src/taxonomy.ts
│       ├── Media → packages/validators/src/media.ts
│       ├── Contact → packages/validators/src/contact.ts
│       ├── Site → packages/validators/src/site.ts
│       └── Stats → packages/validators/src/stats.ts
├── 4. Routes → `createRoute` declares input and output with those schemas; the handler is typed from them ← see [[docs/flows/api-request]] → apps/api/src/core/responses.ts#json
├── 5. Client → the API's route types become a Hono client, exported as a declaration so consumers never compile the API
│   ├── The type → apps/api/src/client.ts#hcWithType
│   ├── The factory → packages/api-client/src/index.ts#createApiClient
│   └── The contract test → a type test that stops compiling when a route changes shape → packages/api-client/src/contract.test-d.ts
└── 6. Used → the admin's browser calls read it; the public pages make no API call of their own
    └── Browser → same origin, so the session cookie rides along ← see [[docs/flows/admin]] → apps/web/src/modules/admin/api.ts#api
```

Whole files, for a change outside the symbols the nodes name:

- `packages/db/src/models.ts`
- `packages/validators/src/content.ts`
- `packages/validators/src/common.ts`
- `packages/validators/src/limits.ts`
- `apps/api/src/core/responses.ts`
- `apps/api/src/client.ts`
- `packages/api-client/src/index.ts`
- `apps/web/src/modules/admin/api.ts`

## Models

`models.insert.post`, `models.select.user.shape.email` and `models.update.post.pick({ status: true })` reuse a column's own type. Platform-agnostic: safe on Workers, browsers and React Native. Generated tables (`packages/db/src/schema/auth.ts`) are included.

## validators

Derived columns (`html`, `markdown`, `readingTimeMinutes`) are computed on save and never accepted from a client. A scheduled document must carry a date (`scheduleRefinement`).

## Client

`packages/api-client` re-exports the cache-tag types and the purge header from the API, so the web Worker needs no import of the API's internals. The `types` task emits the declaration the package points at (`apps/api/tsconfig.types.json`).

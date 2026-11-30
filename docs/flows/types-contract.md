# Types are derived

```tree
Types: a table is declared once, and every type, validator, route and client call is derived from it, never written by hand
├── 1. table → a Drizzle table with the shared column helpers: UUIDv7 ids, millisecond timestamps, a locale and a slug ← see [[docs/flows/database]] → packages/db/src/columns.ts
├── 2. models → Zod schemas generated from every table, as insert, select and update → packages/db/src/models.ts#models
├── 3. validators → refine the models with `.pick`, `.omit` and `.extend` for the wire; `z.infer` gives the types → packages/validators/package.json
│   ├── base before refine → Zod forbids `.extend()` on a refined object, so a base stays unrefined and the edge refines → packages/validators/src/content.ts#postInputSchema
│   ├── shared pieces → ids, slugs, locales, dates, pagination, safe rich-text links → packages/validators/src/common.ts#slugSchema
│   ├── limits → the allowed upload types, text lengths and widths, with no imports so a bundle never pulls the models → packages/validators/src/limits.ts#TEXT_MAX
│   └── per area → posts and projects, taxonomy, media, contact, site, stats ← see [[docs/flows/publishing]]
│       ├── content → packages/validators/src/content.ts
│       ├── taxonomy → packages/validators/src/taxonomy.ts
│       ├── media → packages/validators/src/media.ts
│       ├── contact → packages/validators/src/contact.ts
│       ├── site → packages/validators/src/site.ts
│       └── stats → packages/validators/src/stats.ts
├── 4. routes → `createRoute` declares input and output with those schemas; the handler is typed from them ← see [[docs/flows/api-request]] → apps/api/src/core/responses.ts#json
├── 5. client → the API's route types become a Hono client, exported as a declaration so consumers never compile the API
│   ├── the type → apps/api/src/client.ts#hcWithType
│   ├── the factory → packages/api-client/src/index.ts#createApiClient
│   └── the contract test → a type test that stops compiling when a route changes shape → packages/api-client/src/contract.test-d.ts
└── 6. used → the web app's server calls and the admin's browser calls share it
    ├── server → over the Service Binding ← see [[docs/flows/reading-content]] → apps/web/src/shared/lib/api.ts#api
    └── browser → same origin, so the session cookie rides along ← see [[docs/flows/admin]] → apps/web/src/modules/admin/api.ts#api
```

Whole files, for a change outside the symbols the nodes name:

- `packages/db/src/models.ts`
- `packages/validators/src/content.ts`
- `packages/validators/src/common.ts`
- `packages/validators/src/limits.ts`
- `apps/api/src/core/responses.ts`
- `apps/api/src/client.ts`
- `packages/api-client/src/index.ts`
- `apps/web/src/shared/lib/api.ts`
- `apps/web/src/modules/admin/api.ts`

## models

`models.insert.post`, `models.select.user.shape.email` and `models.update.post.pick({ status: true })` reuse a column's own type. Platform-agnostic: safe on Workers, browsers and React Native. Generated tables (`packages/db/src/schema/auth.ts`) are included.

## validators

Derived columns (`html`, `markdown`, `readingTimeMinutes`) are computed on save and never accepted from a client. A scheduled document must carry a date (`scheduleRefinement`).

## client

`packages/api-client` re-exports the cache-tag types and the purge header from the API, so the web Worker needs no import of the API's internals. The `types` task emits the declaration the package points at (`apps/api/tsconfig.types.json`).

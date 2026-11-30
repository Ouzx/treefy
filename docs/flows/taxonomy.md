# Categories and tags

```tree
Taxonomy: categories (one per document, nestable) and tags (many), each translated; kept in the API for a product with a blog, though treefy's site shows none (ADR-040)
├── 1. Saved → create, replace and delete, each guarded by its permission ← see [[docs/flows/api-request]] → apps/api/src/modules/taxonomy/taxonomy.routes.ts#taxonomyRoutes
│   ├── Validated → names, slugs and unique locales; a category may have a parent and a position → packages/validators/src/taxonomy.ts#categoryInputSchema
│   ├── Written → the term and its translations in one batch → apps/api/src/modules/taxonomy/taxonomy.repository.ts#createCategory
│   ├── A tag → apps/api/src/modules/taxonomy/taxonomy.repository.ts#createTag
│   └── Purged → terms are embedded in post and project payloads, so a change purges `taxonomy`, `posts` and `projects` ← see [[docs/flows/http-cache]] → apps/api/src/modules/taxonomy/taxonomy.service.ts
├── 2. Listed → the service lists the terms in a language, each with its slug in every language; no public route serves it any more → apps/api/src/modules/taxonomy/taxonomy.service.ts#listPublic
└── 3. Stored → category and tag tables, each with a translation table unique per language and slug ← see [[docs/flows/database]] → packages/db/src/schema/taxonomy.ts
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/taxonomy/taxonomy.routes.ts`
- `packages/validators/src/taxonomy.ts`
- `apps/api/src/modules/taxonomy/taxonomy.repository.ts`
- `apps/api/src/modules/taxonomy/taxonomy.service.ts`

## Stored

A category's parent is a self-reference (`parentId`); deleting a term deletes its translations and its links to documents, never the documents.

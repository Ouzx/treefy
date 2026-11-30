# Categories and tags

```tree
Taxonomy: categories (one per document, nestable) and tags (many), each translated; kept in the API for a product with a blog, though treefy's site shows none (ADR-040)
├── 1. saved → create, replace and delete, each guarded by its permission ← see [[docs/flows/api-request]] → apps/api/src/modules/taxonomy/taxonomy.routes.ts#taxonomyRoutes
│   ├── validated → names, slugs and unique locales; a category may have a parent and a position → packages/validators/src/taxonomy.ts#categoryInputSchema
│   ├── written → the term and its translations in one batch → apps/api/src/modules/taxonomy/taxonomy.repository.ts#createCategory
│   ├── a tag → apps/api/src/modules/taxonomy/taxonomy.repository.ts#createTag
│   └── purged → terms are embedded in post and project payloads, so a change purges `taxonomy`, `posts` and `projects` ← see [[docs/flows/http-cache]] → apps/api/src/modules/taxonomy/taxonomy.service.ts
├── 2. listed → the service lists the terms in a language, each with its slug in every language; no public route serves it any more → apps/api/src/modules/taxonomy/taxonomy.service.ts#listPublic
└── 3. stored → category and tag tables, each with a translation table unique per language and slug ← see [[docs/flows/database]] → packages/db/src/schema/taxonomy.ts
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/taxonomy/taxonomy.routes.ts`
- `packages/validators/src/taxonomy.ts`
- `apps/api/src/modules/taxonomy/taxonomy.repository.ts`
- `apps/api/src/modules/taxonomy/taxonomy.service.ts`

## stored

A category's parent is a self-reference (`parentId`); deleting a term deletes its translations and its links to documents, never the documents.

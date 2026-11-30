# The site's own words

```tree
Site content: the home page's copy as sections the owner edits, saved per language over the text the site ships (ADR-030); kept in the API, though treefy's landing page takes its words from messages and no admin screen edits it (ADR-040)
├── 1. Shipped → each section's default text, per language, in code ← see [[docs/flows/types-contract]] → packages/validators/src/site-defaults.ts#siteDefaults
├── 2. Described → one schema per section is both the validator and, as JSON Schema, a form's description → packages/validators/src/site.ts#siteSchemas
│   ├── Keys → hero, stack, inside and derive, in the order the site shows them → packages/validators/src/site.ts#siteKeys
│   └── A product adds its own sections here, with their defaults
├── 3. Saved → `PUT /api/admin/site/{key}`, guarded by the `site` update permission; reading and resetting are routed beside it → apps/api/src/modules/site/site.routes.ts#siteRoutes
│   ├── Validated → the body is checked by that section's schema, stored, and `site` is purged ← see [[docs/flows/http-cache]] → apps/api/src/modules/site/site.service.ts#save
│   ├── The row → one per language and key, replaced on conflict → apps/api/src/modules/site/site.repository.ts#saveBlock
│   ├── The table → packages/db/src/schema/content.ts#siteBlock
│   └── Reset → deleting the row brings the shipped text back → apps/api/src/modules/site/site.service.ts#reset
├── 4. Read for editing → every section's saved or shipped content, when it was saved, and its schema → apps/api/src/modules/site/site.service.ts#readForEditing
└── 5. Read for pages → only the sections that were saved; a row that no longer matches its schema is skipped, so an old shape never breaks a page → apps/api/src/modules/site/site.service.ts#read
```

Whole files, for a change outside the symbols the nodes name:

- `packages/validators/src/site-defaults.ts`
- `packages/validators/src/site.ts`
- `apps/api/src/modules/site/site.routes.ts`
- `apps/api/src/modules/site/site.service.ts`
- `apps/api/src/modules/site/site.repository.ts`
- `packages/db/src/schema/content.ts`

## Shipped

The text lives in the validators package, not in Paraglide: interface chrome stays in messages ([[docs/flows/i18n]]), but copy the owner may change is content. A stored section that no longer validates (an older shape) shows the shipped text until it is saved again.

## Saved

Saving needs the `site` `update` permission; owners and editors have it, viewers can read.

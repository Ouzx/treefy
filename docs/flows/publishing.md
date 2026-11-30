# Publishing a post or a project

```tree
Publishing: an admin saves a document in one or more languages, the API validates and renders it, writes it atomically and purges what readers have cached
├── 1. edited → the admin's editor holds a draft: status, schedule, cover, category, tags, and one translation per language ← see [[docs/flows/admin]]
│   ├── post → apps/web/src/modules/admin/posts/post-editor-page.tsx
│   ├── project → also dates, links, featured and a position → apps/web/src/modules/admin/projects/project-editor-page.tsx
│   └── the form → shared by both → apps/web/src/modules/admin/components/document-form.tsx#newDraft
├── 2. sent → `POST /api/admin/posts` to create, `PUT /api/admin/posts/{id}` to replace, the same for projects ← see [[docs/flows/api-request]]
│   ├── guard → `create` or `update`, and `publish` too when the status is published or scheduled → apps/api/src/modules/post/post.routes.ts#postRoutes
│   └── the same rules for projects → apps/api/src/modules/project/project.routes.ts#projectRoutes
├── 3. validated → one translation per locale at least, no locale twice, slugs and lengths in range, a schedule needs a date → packages/validators/src/content.ts#postInputSchema
├── 4. prepared → the service derives what the client may not send
│   ├── rendered → each translation's HTML, Markdown and reading time; a node the renderer rejects is a 422 ← see [[docs/flows/rich-text]] → apps/api/src/shared/documents.ts#renderTranslations
│   ├── publication → publishing stamps `publishedAt` once and keeps it on re-save; scheduling keeps `scheduledAt`; other states clear the schedule → apps/api/src/shared/documents.ts#toPublication
│   └── permission → publishing and scheduling are a separate permission from editing → apps/api/src/shared/documents.ts#isPublishing
├── 5. written → the document, its translations and its tags in one D1 batch, which is one transaction → apps/api/src/modules/post/post.repository.ts#create
│   ├── replace → an update rewrites the translations and tags in the same batch → apps/api/src/modules/post/post.repository.ts#update
│   ├── a taken slug → a UNIQUE violation answers `conflict` ← see [[docs/flows/errors]]
│   └── projects → the same shape, with their own columns → apps/api/src/modules/project/project.repository.ts#create
├── 6. purged → the service calls `purge("posts")` (or `"projects"`) after every write, so readers see it at once ← see [[docs/flows/http-cache]] → apps/api/src/modules/post/post.service.ts#create
├── 7. read back → the saved record returns, so the editor shows what the server stored → apps/api/src/modules/post/post.service.ts#getById
├── 8. later → a scheduled document is published by the cron when its time comes ← see [[docs/flows/scheduled]] → apps/api/src/modules/post/post.service.ts#publishDue
└── 9. deleted → the row goes, its translations and tag links cascade, the cache is purged → apps/api/src/modules/post/post.service.ts#remove
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/admin/components/document-form.tsx`
- `apps/api/src/modules/post/post.routes.ts`
- `apps/api/src/modules/project/project.routes.ts`
- `packages/validators/src/content.ts`
- `apps/api/src/shared/documents.ts`
- `apps/api/src/modules/post/post.repository.ts`
- `apps/api/src/modules/project/project.repository.ts`
- `apps/api/src/modules/post/post.service.ts`

## validated

| Rule | Where |
| --- | --- |
| Each locale at most once, one at least | `uniqueLocales`, `.min(1)` on the translations |
| Title 140, summary 300, SEO title 70, SEO description 160 characters | `TEXT_MAX` in `packages/validators/src/limits.ts` |
| Slug: lowercase kebab-case, at most 96 | `slugSchema` |
| At most 20 tags | `tagIds` |
| Scheduled needs a date | `scheduleRefinement` |
| Project links must be https | `repositoryUrl`, `websiteUrl` |

## written

D1 has no interactive transactions, so a write that spans tables is a `db.batch([...])`, D1's atomic unit. A document's statuses are `draft`, `scheduled`, `published` and `archived` (`packages/db/src/schema/content.ts`).

A project also keeps `featured`, `position`, `startedAt`, `completedAt` and two links. The portfolio is small and curated, so readers get one ordered list ([[docs/flows/reading-content]]).

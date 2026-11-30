# Reading published content

```tree
Reading: a page asks the API for published documents in its language, and gets an answer every visitor shares, cached until a write purges it
├── 1. asked → the web Worker renders a page and calls the API over the Service Binding ← see [[docs/flows/pages]] → apps/web/src/shared/lib/api.ts#api
│   ├── list → the blog's index with a cursor and an optional category or tag → apps/web/src/modules/blog/blog.data.ts#listPosts
│   ├── one → a post or project by its slug in this language, `undefined` on a 404 → apps/web/src/modules/blog/blog.data.ts#getPost
│   ├── projects → the whole portfolio, featured and hand-ordered first → apps/web/src/modules/portfolio/portfolio.data.ts#listProjects
│   └── a project by slug → apps/web/src/modules/portfolio/portfolio.data.ts#getProject
├── 2. routed → `GET /api/posts`, `/api/posts/{slug}`, `/api/projects`, `/api/projects/{slug}`, shared-cacheable under a tag ← see [[docs/flows/http-cache]]
│   ├── posts → apps/api/src/modules/post/post.routes.ts#postRoutes
│   └── projects → apps/api/src/modules/project/project.routes.ts#projectRoutes
├── 3. queried → only published documents that have a translation in the asked language, newest first
│   ├── order → publication date then id, both descending, so no two rows tie → apps/api/src/modules/post/post.repository.ts#listPublished
│   ├── page → one more row than asked tells whether another page exists, with no COUNT → apps/api/src/shared/cursor.ts#paginate
│   ├── cursor → an opaque URL-safe token of the last row's date and id; a bad one is a 400 → apps/api/src/shared/cursor.ts#decodeCursor
│   ├── one document → its body is read in the same round trip → apps/api/src/modules/post/post.repository.ts#findPublishedBySlug
│   └── projects → apps/api/src/modules/project/project.repository.ts#listPublished
├── 4. shaped → one translation is picked; a document without one is not served in that language
│   ├── translation → apps/api/src/shared/documents.ts#pickTranslation
│   ├── alternates → every language it exists in, for `hreflang` and the language switcher → apps/api/src/shared/documents.ts#toAlternates
│   ├── terms and media → in the same language; a media URL points at the media route → apps/api/src/shared/documents.ts#toMedia
│   └── the service → apps/api/src/modules/post/post.service.ts#listPublished
├── 5. only with an explicit language → a request with `?locale=` is shared-cacheable; one that leaves it to negotiation stays private ← see [[docs/flows/i18n]] → apps/api/src/core/cache.ts#shareable
└── 6. answered → a page of summaries and the next cursor, or one document's detail with its HTML and Markdown ← see [[docs/flows/types-contract]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/lib/api.ts`
- `apps/web/src/modules/blog/blog.data.ts`
- `apps/web/src/modules/portfolio/portfolio.data.ts`
- `apps/api/src/modules/post/post.routes.ts`
- `apps/api/src/modules/project/project.routes.ts`
- `apps/api/src/modules/post/post.repository.ts`
- `apps/api/src/shared/cursor.ts`
- `apps/api/src/modules/project/project.repository.ts`
- `apps/api/src/shared/documents.ts`
- `apps/api/src/modules/post/post.service.ts`
- `apps/api/src/core/cache.ts`

## asked

Calls whose URL the visitor chose (a slug, a cursor) carry the visitor's IP, so they count against that visitor's rate limit; calls with fixed URLs do not ([[docs/flows/http-cache]]). `orNotFound` turns a 404 into `undefined` and rethrows anything else.

## queried

Localized terms and media are loaded in the requested language only (`localized(locale)` in each repository). Listing queries omit the heavy columns (`content`, `html`, `markdown`).

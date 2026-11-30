# The HTTP cache and its purge

```tree
Legend: ① must read
① HTTP cache: nothing is stored unless a route says so; shared responses carry tags, and every write purges the tags it touched in both Workers
├── 1. Default → every API response is `private, no-store` until a handler marks it otherwise → apps/api/src/core/cache.ts#noStoreByDefault
├── 2. Opted in → a reader route that is identical for every visitor says so with its tags (treefy's only public readers are the site's content and the previews) ← see [[docs/try]] → apps/api/src/core/cache.ts#shareable
│   ├── Tags → `posts`, `previews`, `projects`, `site`, `taxonomy` → apps/api/src/client.ts#CacheTag
│   ├── Lifetime → a minute in the browser, a day in the shared cache, refreshed in the background
│   ├── A failed response → never marked shareable
│   └── No explicit `?locale=` → private, because a negotiated language makes it visitor-specific
├── 3. Pages → a rendered page is cached by the web Worker the same way, under the tags of the data it shows → apps/web/src/shared/lib/cache.ts#cachePage
│   ├── Lifetime → 5 minutes fresh, a day stale while revalidating; five minutes is the cadence of the publishing cron, which cannot purge this cache
│   ├── A page is a pure function of its URL → no cookies or per-visitor data in the HTML; preferences live in the browser ← see [[docs/landing]]
│   └── Provider → Astro's route cache over Workers Cache → apps/web/astro.config.ts
├── 4. A write → the service calls `purge` with the tags or paths it changed ← see [[docs/flows/publishing]] → apps/api/src/core/cache.ts#purge
│   ├── The API's own cache → purged in every data center; a failure throws, so a write never reports success over a stale cache
│   ├── The web Worker's cache → the response carries the targets in a header → apps/api/src/client.ts#PURGE_TAGS_HEADER
│   └── No tag → a deleted media file is purged by its path prefix ← see [[docs/flows/media]] → apps/api/src/client.ts#purgeOptions
├── 5. The web Worker → on the way back to the browser it reads and removes the header, and purges its own copies in the background (`waitUntil`), unchecked → apps/web/src/worker.ts
│   └── Why → Workers Cache is scoped per Worker, so the API cannot purge the pages
├── 6. Who writes → posts and projects, taxonomy (also posts and projects), media (posts, projects, and the file), site ← see [[docs/flows/site-content]], and a snapshot uploaded to the bucket (`previews`) ← see [[docs/publish-previews]]
└── 7. Rate limits → a server render whose URL the visitor chose counts against that visitor, the rest do not ← see [[docs/flows/api-request]]
    ├── Forwarding → the visitor's IP is copied onto the forwarded request, never invented → apps/web/src/shared/lib/forward.ts#forwardToApi
    └── A render for a visitor's slug → apps/web/src/shared/lib/forward.ts#asVisitor
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/core/cache.ts`
- `apps/api/src/client.ts`
- `apps/web/src/shared/lib/cache.ts`
- `apps/web/src/shared/lib/forward.ts`

## Opted in

The shared header is `public, max-age=60, s-maxage=86400, stale-while-revalidate=604800`. Cookies are not part of the cache key, so opting in is reserved for responses that are identical for every visitor. Tags go in `Cache-Tag`.

## A write

The local runtime (Miniflare) does not emulate Workers Cache, so there is nothing to purge there; the header is still set.

## Who writes

| Write | Purges |
| --- | --- |
| Post | `posts` |
| Project | `projects` |
| Category or tag | `taxonomy`, `posts`, `projects` |
| Media alt text or caption | `posts`, `projects` |
| Media delete | `posts`, `projects` and the file's path |
| Site section saved or reset | `site` |
| A snapshot uploaded or deleted in the bucket | `previews` |
| The cron, when it published something | `posts` or `projects` |

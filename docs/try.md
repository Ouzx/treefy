# A preview at /try

```tree
A preview: `/try/<sample>` opens a prebuilt snapshot of the app on a sample repo, under a policy computed from the snapshot, with a banner above it, and counted as it opens (ADR-041, ADR-050)
├── 1. Opened → a link on the landing, in a tab of its own, with no prefetch ← see [[docs/landing]]
│   ├── `/try` → the snapshot named `try`: the public samples, four small projects in one workspace
│   └── `/try/<sample>` → one repo's own page
├── 2. The web Worker → `/try/:sample?` checks the name, then asks the API for the page as the visitor ← see [[docs/flows/web-request]] → apps/web/src/worker.ts
│   ├── The name → a plain path segment, so a new sample needs no code → packages/validators/src/preview.ts#previewSampleSchema
│   └── Unknown → anything the API doesn't hold falls through to the site's 404
├── 3. The API → `GET /api/previews/{sample}` reads the snapshot from the media bucket and answers it with its policy → apps/api/src/modules/preview/preview.routes.ts#previewRoutes
│   ├── The object → an object named for the sample under the `previews` prefix, outside `media`, which `/api/media` serves → apps/api/src/modules/preview/preview.service.ts#page
│   ├── The policy → computed from the bytes served, so it can't drift from the page → apps/api/src/modules/preview/preview.service.ts#policy
│   ├── Its own header → the API's security middleware overwrites every CSP with a deny-all, so the policy travels in a header of its own → apps/api/src/client.ts#PREVIEW_CSP_HEADER
│   └── Cached → shared by every visitor under the `previews` tag ← see [[docs/flows/http-cache]]
├── 4. The banner → a demo on a sample, and a way to install treefy for your own repo; added as the page streams through, so no snapshot is rebuilt for it → apps/web/src/modules/preview/banner.ts#withBanner
│   ├── Allowed in → the policy gains the hashes of the banner's own style and script → apps/web/src/modules/preview/banner.ts#policy
│   └── It stays above the app's own bar, however far a page scrolls, and gives its height back to the app, closing for the rest of the tab's session
│         fixed, as the body is only a window tall and a sticky one would leave with it; by what the app measures the window with, so no page scrolls for it (apps/web/src/modules/preview/banner.ts, apps/local/app/shared/base.css)
├── 5. Served → the page with the policy as its CSP and `private, max-age=60`; this Worker never caches it, so every open is counted → apps/web/src/worker.ts
├── 6. Counted → a `preview_open` event with the sample's name, sent with the visitor's address, agent and country, so bots stay out ← see [[docs/downloads]]
└── 7. Changed → a new snapshot is an upload to the bucket; its notice purges the cached pages ← see [[docs/publish-previews]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/worker.ts`
- `apps/api/src/modules/preview/preview.service.ts`
- `apps/api/src/modules/preview/preview.routes.ts`
- `apps/api/src/client.ts`
- `apps/web/src/modules/preview/banner.ts`
- `packages/validators/src/preview.ts`

## The API

| Directive | Value |
| --- | --- |
| `default-src` | `'none'` |
| `script-src` | the page's inline scripts, by SHA-256 |
| `style-src` | its inline stylesheets, by SHA-256 |
| `style-src-attr` | `'unsafe-inline'`: the app writes positions as style attributes, which run no script |
| `img-src` | `data:` and `blob:` |
| `font-src` | `data:`: the app's stylesheet carries its fonts |
| `base-uri`, `form-action` | `'none'` |
| `frame-ancestors` | `'none'` |

A snapshot inlines everything, escaping `</script` and `</style` inside them, so each tag ends where the first closing tag after it does. The hashes are read in two plain scans, as one lazy regex over tens of megabytes overflows the engine's stack.

## Served

The sample is also read by the dev stack: the end-to-end seed puts a stand-in page in the local bucket (`apps/api/seed/preview.html`, `db:seed:e2e` in `apps/api/package.json`) as `hyper-sync` and `try`.

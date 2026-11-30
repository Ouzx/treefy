# The admin console

```tree
Admin: a private, client-side app at /admin where the owner and editors manage content, behind one server-side session check, and never cached
├── 1. entered → every admin URL lands on one Astro page that checks the session on the server before anything renders ← see [[docs/flows/auth]]
│   ├── the shell → the same tokens, fonts and theme script as the site, but no site chrome, no beacon, `noindex`, `private, no-store` → apps/web/src/modules/admin/AdminLayout.astro
│   └── the app → mounted client-only, with the user, language, base path and a link back to the site → apps/web/src/modules/admin/admin-app.tsx#AdminApp
├── 2. the app → a data cache, a router and toasts scoped to the signed-in user
│   ├── data → React Query, fresh for 30 seconds, refetched on focus; every failed write toasts the API's localized problem once ← see [[docs/flows/errors]]
│   ├── context → the user, the language, the base path and `can` for permission checks → apps/web/src/modules/admin/context.tsx#useAdmin
│   ├── the clients → Better Auth's browser client and the typed API client → apps/web/src/modules/admin/auth-client.ts#authClient
│   └── queries → one place per resource, invalidated by its first key segment → apps/web/src/modules/admin/api.ts#queries
├── 3. routes → a code-based tree whose loaders prime the data, so hovering a link fetches the next screen → apps/web/src/modules/admin/router.tsx#createAdminRouter
│   ├── guards → a URL the role cannot use redirects to the dashboard before it loads; `new` needs the create permission
│   └── chunks → the editor and the analytics are separate, loaded on demand
├── 4. the frame → navigation that shows only what the role may open, a user menu with account and sign-out, a sheet menu on small screens → apps/web/src/modules/admin/components/shell.tsx
├── 5. screens
│   ├── dashboard → today's numbers, quick actions and the latest work → apps/web/src/modules/admin/dashboard.tsx#Dashboard
│   ├── posts and projects → one list page, one table, a confirmed delete ← see [[docs/flows/publishing]] → apps/web/src/modules/admin/components/documents-page.tsx
│   ├── site → the home page's words ← see [[docs/flows/site-content]] → apps/web/src/modules/admin/site/site-page.tsx
│   ├── taxonomy → apps/web/src/modules/admin/taxonomy/taxonomy-page.tsx ← see [[docs/flows/taxonomy]]
│   ├── media → apps/web/src/modules/admin/media/media-page.tsx ← see [[docs/flows/media]]
│   ├── inbox → apps/web/src/modules/admin/inbox/inbox-page.tsx ← see [[docs/flows/contact]]
│   ├── stats → apps/web/src/modules/admin/stats/stats-page.tsx ← see [[docs/flows/analytics]]
│   └── account → the signed-in user's passkeys, added, listed and removed → apps/web/src/modules/admin/account/account-page.tsx#AccountPage
├── 6. the editor → one form for a post or a project, with a tab per language ← see [[docs/flows/rich-text]] → apps/web/src/modules/admin/components/document-form.tsx
│   ├── saved → the wire body is inferred from the API's own route types → apps/web/src/modules/admin/posts/post-editor-page.tsx
│   ├── field problems → the API's issues keyed by path, shown beside the field → apps/web/src/modules/admin/components/document-form.tsx#issuesFrom
│   └── the body → the Tiptap editor → apps/web/src/modules/admin/editor/rich-text-editor.tsx
└── 7. shared pieces → page frames, query boundaries and stat tiles
    ├── frames and boundaries → Suspense with a skeleton, an error boundary with a retry that also resets the query error → apps/web/src/modules/admin/components/page.tsx#QueryBoundary
    ├── status → apps/web/src/modules/admin/components/status-badge.tsx
    ├── tables → apps/web/src/modules/admin/components/document-table.tsx#DocumentTable
    └── confirmation → an icon button that asks first → apps/web/src/modules/admin/components/confirm-delete.tsx#ConfirmDelete
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/admin/admin-app.tsx`
- `apps/web/src/modules/admin/context.tsx`
- `apps/web/src/modules/admin/auth-client.ts`
- `apps/web/src/modules/admin/api.ts`
- `apps/web/src/modules/admin/router.tsx`
- `apps/web/src/modules/admin/dashboard.tsx`
- `apps/web/src/modules/admin/account/account-page.tsx`
- `apps/web/src/modules/admin/components/document-form.tsx`
- `apps/web/src/modules/admin/components/page.tsx`
- `apps/web/src/modules/admin/components/document-table.tsx`
- `apps/web/src/modules/admin/components/confirm-delete.tsx`

## the app

The router and the nav share one permission table with the API (`hasPermission`), so the UI only offers actions that will succeed; the API enforces it again on every request.

## routes

| Path | Needs |
| --- | --- |
| `/` | any role |
| `/site` | `site` read |
| `/posts`, `/posts/$id` | `post` read (create for `new`) |
| `/projects`, `/projects/$id` | `project` read (create for `new`) |
| `/taxonomy` | `taxonomy` read |
| `/media` | `media` read |
| `/inbox` | `message` read |
| `/stats` | `stats` read |
| `/account` | any role |

## screens

The traffic plot is `apps/web/src/modules/admin/stats/traffic-chart.tsx` and the live count `apps/web/src/modules/admin/stats/live-visitors.tsx`; the media thumbnails and helpers are `apps/web/src/modules/admin/media/media-utils.ts`. The project editor is `apps/web/src/modules/admin/projects/project-editor-page.tsx`.

## the editor

Media in a document is chosen from the library with the picker, so covers and images always point at stored files ([[docs/flows/media]]).

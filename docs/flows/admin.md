# The admin console

```tree
Admin: a private, client-side app at /admin where the owner reads the statistics, behind one server-side session check, and never cached; treefy's site has no content to manage (ADR-040)
├── 1. Entered → every admin URL lands on one Astro page that checks the session on the server before anything renders ← see [[docs/flows/auth]]
│   ├── The shell → the same tokens, fonts and theme script as the site, but no site chrome, no beacon, `noindex`, `private, no-store` → apps/web/src/modules/admin/AdminLayout.astro
│   └── The app → mounted client-only, with the user, language, base path and a link back to the site → apps/web/src/modules/admin/admin-app.tsx#AdminApp
├── 2. The app → a data cache, a router and toasts scoped to the signed-in user
│   ├── Data → React Query, fresh for 30 seconds, refetched on focus; every failed write toasts the API's localized problem once ← see [[docs/flows/errors]]
│   ├── Context → the user, the language, the base path and `can` for permission checks → apps/web/src/modules/admin/context.tsx#useAdmin
│   ├── The clients → Better Auth's browser client and the typed API client → apps/web/src/modules/admin/auth-client.ts#authClient
│   └── Queries → one place per resource, invalidated by its first key segment → apps/web/src/modules/admin/api.ts#queries
├── 3. Routes → one, the statistics page at `/`, which every role may read → apps/web/src/modules/admin/router.tsx#createAdminRouter
├── 4. The frame → navigation that shows only what the role may open, a user menu with sign-out and a link back to the site, a sheet menu on small screens → apps/web/src/modules/admin/components/shell.tsx
├── 5. The statistics → totals, the daily plot, top pages, named clicks and downloads, countries, field vitals, and the live count ← see [[docs/flows/analytics]], [[docs/downloads]]
│   ├── The page → apps/web/src/modules/admin/stats/stats-page.tsx
│   ├── The plot → graph paper, a hatched area, the busiest day in redline; the numbers as a table for screen readers → apps/web/src/modules/admin/stats/traffic-chart.tsx
│   └── The live count → apps/web/src/modules/admin/stats/live-visitors.tsx
└── 6. Shared pieces → page frames, query boundaries and stat tiles
    └── Frames and boundaries → Suspense with a skeleton, an error boundary with a retry that also resets the query error → apps/web/src/modules/admin/components/page.tsx#QueryBoundary
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/admin/admin-app.tsx`
- `apps/web/src/modules/admin/context.tsx`
- `apps/web/src/modules/admin/auth-client.ts`
- `apps/web/src/modules/admin/api.ts`
- `apps/web/src/modules/admin/router.tsx`
- `apps/web/src/modules/admin/components/page.tsx`

## The app

The router and the nav share one permission table with the API (`hasPermission`), so the UI only offers actions that will succeed; the API enforces it again on every request.

## Routes

| Path | Needs |
| --- | --- |
| `/` | `stats` read, which every role has |

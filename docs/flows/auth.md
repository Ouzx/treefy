# Sign-in and roles

```tree
Sign-in and roles: sign-up is closed, an allow-listed email becomes the owner, and one table of permissions guards the API and the admin alike (packages/auth/src/permissions.ts)
├── 1. signing in → the admin's sign-in page offers GitHub or a passkey → apps/web/src/modules/admin/sign-in.tsx#SignIn
│   ├── GitHub → OAuth through Better Auth at `/api/auth`; the first sign-in with an address in `ADMIN_EMAILS` creates the account
│   │   └── sign-up is closed → a new user needs a verified email that is on the allow-list, and becomes an `owner`; anyone else gets a 403 → packages/auth/src/server.ts#auth
│   ├── passkey → registered later from the Account page, then enough to sign in ← see [[docs/flows/admin]] → apps/web/src/modules/admin/account/account-page.tsx
│   └── the browser client → same origin, so no base URL → packages/auth/src/client.ts#createOrkideAuthClient
├── 2. configured once → sessions last 30 days and refresh daily, the cookie is signed and cached for 5 minutes, throttling is the edge's job → packages/auth/src/options.ts#createAuthOptions
│   └── the environment → the secret, the origin, the GitHub keys and the allow-list are validated when the module loads, so a missing one fails at boot → packages/auth/src/server.ts
├── 3. roles → three, built from one table of resources and actions → packages/auth/src/permissions.ts#statements
│   ├── owner → everything, users included
│   ├── editor → posts, projects, the site's words and taxonomy; uploads and edits media; reads stats; no deletes, no inbox, no users
│   └── viewer → reads, nothing else
├── 4. the page → every admin URL lands on one Astro page that asks the API who is signed in before rendering ← see [[docs/flows/admin]]
│   ├── anonymous → redirected to the sign-in page (303); a signed-in user on sign-in goes to the dashboard → `apps/web/src/pages/admin/[...path].astro`
│   ├── rate limited → a 429 page with `retry-after`, not a redirect to sign-in → apps/web/src/modules/admin/session.ts#resolveAdminSession
│   └── the check → over the Service Binding with the visitor's cookie; a 429 is retried twice with backoff → apps/web/src/modules/admin/session.server.ts#getAdminSession
├── 5. on every call → the API resolves the session, then a route's guard checks the role ← see [[docs/flows/api-request]]
│   ├── session → apps/api/src/core/middleware/auth.ts#session
│   ├── guard → a route lists the permissions it needs → apps/api/src/core/middleware/auth.ts#requirePermission
│   ├── in a handler → publishing is a separate permission from editing, asked after the body is read → apps/api/src/core/middleware/auth.ts#assertPermission
│   └── unauthorized or forbidden → 401 without a user, 403 without the permission ← see [[docs/flows/errors]]
├── 6. in the browser → the same table decides what the UI offers
│   ├── `can` → hides links and buttons the API would refuse → apps/web/src/modules/admin/context.tsx#createCan
│   └── route guards → a URL the role cannot use redirects to the dashboard before it loads ← see [[docs/flows/admin]] → apps/web/src/modules/admin/router.tsx#createAdminRouter
└── 7. the schema → Better Auth's tables are generated, not written
    ├── generate → `pnpm auth:generate` runs the CLI against a mirror of the options, then strips the old relations block → packages/auth/scripts/generate-schema.ts
    ├── the mirror → the options with placeholder secrets → packages/auth/auth.cli.ts
    └── the result → packages/db/src/schema/auth.ts
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/admin/sign-in.tsx`
- `packages/auth/src/server.ts`
- `packages/auth/src/client.ts`
- `packages/auth/src/options.ts`
- `packages/auth/src/permissions.ts`
- `apps/web/src/modules/admin/session.ts`
- `apps/web/src/modules/admin/session.server.ts`
- `apps/api/src/core/middleware/auth.ts`
- `apps/web/src/modules/admin/context.tsx`
- `apps/web/src/modules/admin/router.tsx`

## roles

| Resource | owner | editor | viewer |
| --- | --- | --- | --- |
| post, project | read, create, update, publish, delete | read, create, update, publish | read |
| taxonomy | read, create, update, delete | read, create, update | read |
| media | read, upload, update, delete | read, upload, update | read |
| site | read, update | read, update | read |
| stats | read | read | read |
| message (inbox) | read, update, delete | none | none |
| user | everything | none | none |

`hasPermission(role, permissions)` is pure and needs every requested action, so the API and the browser run the same check (`packages/auth/src/permissions.test.ts` pins the table).

## sign-up is closed

The allow-list is only as strong as the provider's proof that the email is owned, so a user is created only when the provider says the email is verified. Further users are invited by an owner.

## the schema

The CLI still emits Relational Queries v1, which Drizzle v1 removed, so the wrapper keeps the tables and drops the relations block; relations for every table are declared once in `packages/db/src/relations.ts`.

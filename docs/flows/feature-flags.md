# Feature flags

```tree
Feature flags: a registry in code is the contract with the Flagship dashboard; a route can be switched off, and public flags are served to clients
├── 1. Registered → every flag the code reads, its fallback and whether clients may see it → apps/api/src/core/flags.ts#flagRegistry
│   ├── `contact-form` → the form and its endpoint, once a product has them; no route reads it in treefy
│   ├── `live-visitors` → the presence socket
│   └── A new flag → added here first, and created in the dashboard with the same key
├── 2. Evaluated → a boolean per key, with the visitor's language and role as targeting; evaluation failing serves the fallback → apps/api/src/core/flags.ts#isEnabled
├── 3. A kill switch → a route lists `requireFlag(key)` and answers `feature_disabled` (503) when it is off ← see [[docs/flows/errors]] → apps/api/src/core/flags.ts#requireFlag
│   └── Presence → apps/api/src/modules/live/live.routes.ts
└── 4. Public → `GET /api/flags` returns every public flag, with a private 30-second cache → apps/api/src/modules/system/system.routes.ts#systemRoutes
    └── Evaluated for all → apps/api/src/core/flags.ts#evaluatePublicFlags
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/core/flags.ts`
- `apps/api/src/modules/system/system.routes.ts`

## Registered

The Flagship binding is `FLAGS` (`apps/api/cloudflare.config.ts`). Percentage rollouts hash `targetingKey`.

## Public

The same module also serves the health check (`/api/health`): the database answers `select 1` or the status is `degraded`, never cached.

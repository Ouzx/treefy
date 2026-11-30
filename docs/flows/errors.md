# Errors are problems

```tree
Errors: every failure the API answers is an RFC 9457 problem, and clients branch on its stable code (apps/api/src/core/problem.ts)
├── 1. raised → a handler or service throws `ApiError(code)`; nothing returns ad-hoc error JSON → apps/api/src/core/errors.ts#ApiError
│   ├── validation → a route's schema fails: one `validation_failed` with every field's issue → apps/api/src/core/factory.ts#createRouter
│   │     zod issues become problem issues → apps/api/src/core/errors.ts#toIssues
│   ├── rendering → a document the editor could not have produced is a 422 too, not a 500 ← see [[docs/flows/publishing]]
│   └── other → Hono's own HTTP exceptions map by status; a UNIQUE violation anywhere in the cause chain is a `conflict`; anything else is `internal`, logged once → apps/api/src/core/errors.ts#onError
├── 2. shaped → code, status, a localized title, the request id, the path and the optional issues → apps/api/src/core/problem.ts#problemSchema
│   ├── codes → twelve, each with one status and one translated title ← see [[docs/flows/i18n]] → apps/api/src/core/problem.ts#errorCodes
│   └── answered as `application/problem+json`; an unknown path is a `not_found` problem → apps/api/src/core/errors.ts#onNotFound
├── 3. documented → each route lists the problems it can return → apps/api/src/core/responses.ts#problems
└── 4. read → the browser takes the problem out of the failed call and shows its title or its field issues
    ├── admin → `problemOf`, `errorMessage`, and one toast for every failed write ← see [[docs/flows/admin]] → apps/web/src/modules/admin/api.ts#problemOf
    ├── forms → issues keyed by JSON path, shown beside the field → apps/web/src/modules/admin/components/document-form.tsx#issuesFrom
    └── contact form → the same, in the visitor's language ← see [[docs/flows/contact]] → apps/web/src/modules/contact/contact-form.tsx
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/core/errors.ts`
- `apps/api/src/core/factory.ts`
- `apps/api/src/core/problem.ts`
- `apps/api/src/core/responses.ts`
- `apps/web/src/modules/admin/api.ts`
- `apps/web/src/modules/admin/components/document-form.tsx`

## raised

Clients branch on `code`, never on `detail`. Retry advice travels as headers on the error (`retry-after` on a `rate_limited`).

| Code | Status |
| --- | --- |
| `bad_request` | 400 |
| `unauthorized` | 401 |
| `forbidden` | 403 |
| `not_found` | 404 |
| `conflict` | 409 |
| `payload_too_large` | 413 |
| `unsupported_media_type` | 415 |
| `validation_failed` | 422 |
| `rate_limited` | 429 |
| `internal` | 500 |
| `upstream_unavailable` | 502 |
| `feature_disabled` | 503 |

## shaped

The `type` of a problem is a URI under `https://orkide.dev/problems/` built from the code. The title is translated into the request's language (`c.var.language`), so a Turkish visitor reads a Turkish error.

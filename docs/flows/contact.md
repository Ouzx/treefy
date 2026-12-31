# The contact module

```tree
Legend: ① must read
① Contact: the module that takes a visitor's message, kept in the API though treefy's site has no contact page (ADR-040); no public route reaches it, and the owner's inbox routes are the part in use
├── 1. The call → a product that brings the form back adds `POST /api/contact` again, behind the flag and the strict rate limit ← see [[docs/flows/feature-flags]], [[docs/flows/api-request]]
│   └── Validated → name, address, subject, a message of 10 to 5000 characters, the language and the token → packages/validators/src/contact.ts#contactInputSchema
├── 2. Verified → the token is checked with Cloudflare, and must have been solved on this site's hostname → apps/api/src/shared/turnstile.ts#verifyTurnstile
│   ├── Fails → 403 "Human verification failed"
│   └── Test keys → their tokens report a placeholder hostname, so it is not checked for them
├── 3. Stored → the message, a salted hash of the sender's IP, never the IP itself ← see [[docs/flows/visitor-privacy]] → apps/api/src/modules/contact/contact.service.ts#submit
│   └── The row → apps/api/src/modules/contact/contact.repository.ts#create
├── 4. Queued → a job emails the owner, at `OWNER_EMAIL`; the answer does not wait for it ← see [[docs/flows/jobs]] → apps/api/src/modules/contact/contact.service.ts#notifyOwner
└── 5. Triaged → the owner's routes list, mark (read, archived, spam) and delete messages, each behind its own `message` permission, which only the owner has ← see [[docs/flows/auth]] → apps/api/src/modules/contact/contact.routes.ts#contactRoutes
    └── Stored → statuses `new`, `read`, `archived` and `spam` → packages/db/src/schema/engagement.ts#contactMessage
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/contact/contact.routes.ts`
- `packages/validators/src/contact.ts`
- `apps/api/src/shared/turnstile.ts`
- `apps/api/src/modules/contact/contact.service.ts`
- `apps/api/src/modules/contact/contact.repository.ts`
- `packages/db/src/schema/engagement.ts`

## Verified

The siteverify call sends the secret, the token, a fresh idempotency key and the visitor's IP. A non-2xx answer or a failed result is a failed check. treefy has no Turnstile keys: nothing public takes a form (`docs/operations.md`).

## Stored

`list` omits the IP hash: it never leaves the server. Abuse is bounded by Turnstile; the rate limit is a soft first line (`docs/operations.md`).

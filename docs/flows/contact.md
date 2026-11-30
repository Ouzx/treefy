# The contact form

```tree
Contact: a visitor proves they are human and sends a message; it is stored, the owner is emailed in the background, and the owner triages it in the admin inbox
├── 1. the page → the contact sheet checks the `contact-form` flag; off, it shows an offline stamp instead ← see [[docs/flows/feature-flags]] → apps/web/src/pages/contact.astro
│   └── cached for everyone → the page is a pure function of its URL; the site key and the labels are props ← see [[docs/flows/http-cache]]
├── 2. the form → an island whose constraints mirror the schema, so the browser validates in the visitor's language first → apps/web/src/modules/contact/contact-form.tsx#ContactForm
│   ├── labels → every string rendered on the server and passed down, so no message catalog ships to the client → apps/web/src/modules/contact/labels.ts#contactLabels
│   ├── human check → a Turnstile widget loaded on demand; its token is single-use, so every failed send needs a fresh one → apps/web/src/modules/contact/turnstile.ts
│   └── sent → `onSubmit`, not a form action, because a server-rendered action would need an inline script the CSP blocks
├── 3. the call → `POST /api/contact`, behind the flag and the strict rate limit ← see [[docs/flows/api-request]] → apps/api/src/modules/contact/contact.routes.ts#contactRoutes
│   └── validated → name, address, subject, a message of 10 to 5000 characters, the language and the token → packages/validators/src/contact.ts#contactInputSchema
├── 4. verified → the token is checked with Cloudflare, and must have been solved on this site's hostname → apps/api/src/shared/turnstile.ts#verifyTurnstile
│   ├── fails → 403 "Human verification failed"
│   └── test keys → their tokens report a placeholder hostname, so it is not checked for them
├── 5. stored → the message, a salted hash of the sender's IP, never the IP itself ← see [[docs/flows/visitor-privacy]] → apps/api/src/modules/contact/contact.service.ts#submit
│   └── the row → apps/api/src/modules/contact/contact.repository.ts#create
├── 6. queued → a job emails the owner; the answer (202) does not wait for it ← see [[docs/flows/jobs]] → apps/api/src/modules/contact/contact.service.ts#notifyOwner
├── 7. answered → the form shows a sent screen, or the problem's field errors and title ← see [[docs/flows/errors]]
└── 8. triaged → the owner reads the inbox in the admin, marks a message read, archived or spam, or deletes it ← see [[docs/flows/admin]]
    ├── the page → apps/web/src/modules/admin/inbox/inbox-page.tsx
    ├── list, mark, delete → each needs its own `message` permission, which only the owner has ← see [[docs/flows/auth]] → apps/api/src/modules/contact/contact.routes.ts
    └── stored → statuses `new`, `read`, `archived` and `spam` → packages/db/src/schema/engagement.ts#contactMessage
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/contact/contact-form.tsx`
- `apps/web/src/modules/contact/labels.ts`
- `apps/api/src/modules/contact/contact.routes.ts`
- `packages/validators/src/contact.ts`
- `apps/api/src/shared/turnstile.ts`
- `apps/api/src/modules/contact/contact.service.ts`
- `apps/api/src/modules/contact/contact.repository.ts`
- `packages/db/src/schema/engagement.ts`

## verified

The siteverify call sends the secret, the token, a fresh idempotency key and the visitor's IP. A non-2xx answer or a failed result is a failed check.

## stored

`list` omits the IP hash: it never leaves the server. Abuse is bounded by Turnstile; the rate limit is a soft first line (`docs/operations.md`).

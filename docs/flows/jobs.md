# Background jobs

```tree
Jobs: work that must not delay a response goes on a queue as a validated message, and a consumer runs it with retries
├── 1. Enqueued → a service sends one or more jobs; each is parsed against the job schema on the way in → apps/api/src/core/jobs.ts#enqueue
│   ├── The schema → a discriminated union of every job type, so a message is checked again on the way out → apps/api/src/core/jobs.ts#jobSchema
│   └── Today → `contact.notify-owner`, sent when a message is stored ← see [[docs/flows/contact]]
├── 2. A bucket's notice → a snapshot uploaded or deleted under `previews/` arrives on the same queue as the bucket's own message, not a job; the consumer purges the cached preview pages ← see [[docs/publish-previews]] → apps/api/src/modules/preview/preview.service.ts#onUpload
├── 3. Consumed → the Worker's queue handler takes a batch of up to ten → apps/api/src/queue.ts#queue
│   ├── Malformed → logged and acknowledged, never retried
│   ├── Done → acknowledged individually, so one failure never re-runs the rest of the batch
│   ├── Permanent failure → a `PermanentJobError` is acknowledged and logged → apps/api/src/core/jobs.ts#PermanentJobError
│   └── Anything else → retried with exponential backoff, 30 s doubling to an hour → apps/api/src/queue.ts#backoffSeconds
├── 4. Run → each type maps to one module function, exhaustively → apps/api/src/queue.ts
├── 5. Sent → an email is rendered, then handed to the provider with an idempotency key, so a retry never sends twice → apps/api/src/shared/mailer.ts#send
│   ├── Permanent → the provider's rejections that will never succeed become a `PermanentJobError`
│   └── Transient → anything else is retried
├── 6. Failed for good → after five retries the message lands in the dead-letter queue → apps/api/cloudflare.config.ts
└── 7. Rendered → the email package turns typed props into a subject, HTML and plain text in the right language
    ├── The registry → packages/email/src/index.ts#emails
    ├── The shell → a single centred column, pixel-based Tailwind for email clients, the language on `<html lang>` → packages/email/src/layout.tsx#Layout
    └── The notification → name, address, message and a reply button → packages/email/src/templates/contact-notification.tsx#ContactNotification
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/core/jobs.ts`
- `apps/api/src/queue.ts`
- `apps/api/src/shared/mailer.ts`
- `packages/email/src/index.ts`
- `packages/email/src/layout.tsx`
- `packages/email/src/templates/contact-notification.tsx`

## Consumed

The queue, its dead-letter queue and the retry settings are in `apps/api/cloudflare.config.ts` (`maxBatchSize` 10, `maxRetries` 5). Failed deliveries to inspect are in the dead-letter queue.

## Sent

Only the owner notification is sent, from the provider's sandbox address to the owner's inbox (ADR-027). The plain-text part is required for accessibility and deliverability. The banner is hosted by the web Worker ([[docs/flows/brand-assets]]), because email clients load only absolute URLs.

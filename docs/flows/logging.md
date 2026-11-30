# Logging

```tree
Logging: structured JSON through one logger, never `console.*` (packages/logger/src/index.ts)
├── 1. Created → one root logger per Worker, named and tagged with the environment → apps/api/src/core/logger.ts#logger
│   ├── Level → from `LOG_LEVEL`, `info` when unset or unknown
│   └── Sink → Workers Logs get JSON lines, split by severity; local development gets pretty ANSI output
│       ├── JSON → re-parsed so the dashboard filters on every key → packages/logger/src/index.ts#consoleSink
│       └── Pretty → loaded only behind `import.meta.env.DEV`, so no production bundle holds it → packages/logger/src/pretty.ts#prettySink
├── 2. Per request → a child carrying the request id, `cf-ray`, method and path; handlers use `c.var.logger` ← see [[docs/flows/api-request]] → apps/api/src/core/middleware/context.ts
├── 3. Redacted → passwords, tokens, secrets, authorization and cookie headers are always `[redacted]` → packages/logger/src/index.ts#DEFAULT_REDACT_PATHS
└── 4. Who logs → the access line, unhandled errors, queue jobs and the cron ← see [[docs/flows/jobs]], [[docs/flows/scheduled]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/core/logger.ts`
- `packages/logger/src/index.ts`
- `packages/logger/src/pretty.ts`

## Created

Workers have no `worker_threads`, so Pino transports are unavailable: a sink is a synchronous function that receives each serialized line (`LogSink`). `createLogger` takes sinks, a base object and extra redaction paths.

## Who logs

The queue consumer logs each job with its attempt count; the cron logs how many posts and projects it published. Never log a visitor's address: see [[docs/flows/visitor-privacy]].

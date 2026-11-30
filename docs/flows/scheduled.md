# Scheduled work

```tree
Scheduled work: one cron every five minutes publishes what has come due, and once a day rolls yesterday's page views into a table
├── 1. fired → the single trigger, `*/5 * * * *`, because the free plan allows five per account and every product shares the one → apps/api/src/scheduled.ts#scheduled
├── 2. posts and projects → every scheduled document whose time has passed becomes published, `publishedAt` taking the scheduled time ← see [[docs/flows/publishing]]
│   ├── posts → apps/api/src/modules/post/post.service.ts#publishDue
│   ├── projects → apps/api/src/modules/project/project.service.ts#publishDue
│   └── purge → only when something was published ← see [[docs/flows/http-cache]]
├── 3. the roll-up → at 00:15 UTC the tick also aggregates yesterday's events ← see [[docs/flows/analytics]]
│   ├── the tick → apps/api/src/scheduled.ts#rollsUp
│   └── the work → apps/api/src/modules/stats/stats.service.ts#rollup
└── 4. logged → how many posts, projects and paths, with the cron expression ← see [[docs/flows/logging]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/scheduled.ts`
- `apps/api/src/modules/post/post.service.ts`
- `apps/api/src/modules/project/project.service.ts`
- `apps/api/src/modules/stats/stats.service.ts`

## fired

The expression is mirrored from `triggers.crons` in `apps/api/wrangler.jsonc` as `CRON`. The cron cannot purge the web Worker's cache, which is why pages stay fresh for only five minutes ([[docs/flows/http-cache]]).

## the roll-up

Idempotent: re-running a day overwrites its rows, so a missed or repeated run never double counts.

# Traffic analytics

```tree
Analytics: a cookie-less beacon sends page views and Web Vitals, Analytics Engine keeps them, a daily roll-up feeds the admin dashboard
├── 1. sent → every public page starts the beacon after load → apps/web/src/shared/analytics/beacon.ts#startBeacon
│   ├── a page view → the path, the language and the external referrer, reduced to origin and path
│   ├── Web Vitals → CLS, FCP, INP, LCP and TTFB, one sample each, with their rating
│   └── how → `sendBeacon`, which survives unloads, or a keepalive fetch; nothing is stored in the browser
├── 2. received → `POST /api/track`, validated, answered 204 whether recorded or ignored ← see [[docs/flows/api-request]] → apps/api/src/modules/stats/stats.routes.ts#statsRoutes
│   ├── the event → a page view or a vital, as one union → packages/validators/src/stats.ts#trackEventSchema
│   └── bots → known crawlers and headless browsers are never counted → apps/api/src/modules/stats/stats.service.ts#track
├── 3. anonymised → a visitor is a hash of IP and user agent, salted with a secret and the day ← see [[docs/flows/visitor-privacy]] → apps/api/src/modules/stats/stats.service.ts
├── 4. stored → one Analytics Engine data point; this module is the only place that knows which column holds what → apps/api/src/modules/stats/analytics.ts#writeEvent
├── 5. rolled up → daily, at 00:15 UTC, one UTC day of page views becomes rows of `daily_stat` ← see [[docs/flows/scheduled]] → apps/api/src/modules/stats/stats.service.ts#rollup
│   ├── idempotent → a run for the same day overwrites its rows
│   ├── bounded → only the thousand most viewed paths of a day are kept, in statements of 25 rows because D1 binds 100 parameters
│   └── the table → packages/db/src/schema/engagement.ts#dailyStat
├── 6. queried → the admin reads totals, a daily series and top pages from the table, and field vitals from the SQL API ← see [[docs/flows/admin]]
│   ├── overview → apps/api/src/modules/stats/stats.service.ts#overview
│   ├── vitals → the 75th percentile of each metric, weighted by the sampling interval → apps/api/src/modules/stats/stats.service.ts#webVitals
│   ├── the SQL client → empty results, logged once, when the token or account id is missing; an upstream failure is a 502 → apps/api/src/modules/stats/analytics.ts#query
│   └── guarded → the `stats` permission, which every role has ← see [[docs/flows/auth]]
└── 7. drawn → the stats page shows the plot, the top pages and the vitals against Google's thresholds
    ├── the page → apps/web/src/modules/admin/stats/stats-page.tsx
    └── the plot → graph paper, a hatched area, the busiest day in redline; the numbers as a table for screen readers → apps/web/src/modules/admin/stats/traffic-chart.tsx#TrafficChart
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/analytics/beacon.ts`
- `apps/api/src/modules/stats/stats.routes.ts`
- `packages/validators/src/stats.ts`
- `apps/api/src/modules/stats/stats.service.ts`
- `apps/api/src/modules/stats/analytics.ts`
- `packages/db/src/schema/engagement.ts`
- `apps/web/src/modules/admin/stats/traffic-chart.tsx`

## stored

| Column | Page view | Vital |
| --- | --- | --- |
| blob1 | `pageview` | `vital` |
| blob2 | path | path |
| blob3 | language | metric name |
| blob4 | referrer host | rating |
| blob5 | country | country |
| blob6 | visitor hash | visitor hash |
| double1 | 1 | metric value |

Counts must use `SUM(_sample_interval)`: Analytics Engine samples at high volume and records how many events each row stands for.

## queried

The dataset is `orkide_events` (`apps/api/wrangler.jsonc`). The SQL API needs `CLOUDFLARE_ACCOUNT_ID` and the secret `ANALYTICS_API_TOKEN`; without the token stats and vitals stay empty (`docs/operations.md`).

# Live visitors

```tree
Legend: ① must read
Live visitors: each open page holds a WebSocket to one Durable Object, and the admin dashboard reads how many are open
├── 1. Joined → a public page opens a socket and never sends or reads a message → apps/web/src/shared/analytics/presence.ts#joinPresence
│   └── Skipped → where WebSockets are missing or the browser is automated
├── 2. ① Upgraded → `GET /api/live`, behind the `live-visitors` flag ← see [[docs/flows/feature-flags]] → apps/api/src/modules/live/live.routes.ts#liveRoutes
│   ├── Origin → only the site's own pages may join; browsers always send `Origin` on a handshake, and the CSRF check skips GET ← see [[docs/flows/api-request]]
│   └── Re-wrapped → a Durable Object's response has immutable headers, which the security and cache middleware must still set
├── 3. ① Counted → one object for the whole site holds the open sockets, hibernating while idle → apps/api/src/modules/live/live-visitors.ts#LiveVisitors
│   ├── A limit per visitor → ten sockets per address, so a script cannot inflate the count → apps/api/src/modules/live/live-visitors.ts#MAX_SOCKETS_PER_VISITOR
│   ├── Tagged by hash → the address is never kept with the socket ← see [[docs/flows/visitor-privacy]]
│   └── Nothing to send → joins and leaves cost the same however many visitors are connected
├── 4. Fed → the dashboard opens a server-sent stream, one `presence` event every five seconds, guarded by the `stats` permission ← see [[docs/flows/auth]] → apps/api/src/modules/live/live.routes.ts
└── 5. Shown → the live count on the stats page, reconnecting by itself after a network blip ← see [[docs/flows/admin]] → apps/web/src/modules/admin/stats/live-visitors.tsx#LiveVisitors
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/analytics/presence.ts`
- `apps/api/src/modules/live/live.routes.ts`
- `apps/api/src/modules/live/live-visitors.ts`
- `apps/web/src/modules/admin/stats/live-visitors.tsx`

## Counted

`count()` is read over RPC by the feed. A close with the reserved code 1005 is answered with a normal close, as echoing it would throw. The Durable Object class is declared in `apps/api/cloudflare.config.ts`: the `LiveVisitors` export with SQLite storage, and the `LIVE_VISITORS` binding to it, which cf leaves untyped (`live.routes.ts` names its class). Wrangler's migration `v1` created it.

# No address is kept

```tree
Legend: ① must read
① Visitor privacy: an IP address is never stored; it is hashed with a secret, and each use of the hash is scoped so it cannot follow a visitor
├── 1. The hash → SHA-256 of a string, hex → apps/api/src/shared/hash.ts#sha256Hex
├── 2. Contact → the sender's IP, salted with the auth secret, kept to correlate abuse ← see [[docs/flows/contact]] → apps/api/src/modules/contact/contact.service.ts
├── 3. Analytics → IP and user agent, salted with the secret and the day: unique visitors per day, unlinkable across days ← see [[docs/flows/analytics]] → apps/api/src/modules/stats/stats.service.ts
├── 4. Presence → a short tag of the IP on each socket, for the per-visitor limit only ← see [[docs/flows/live-visitors]] → apps/api/src/modules/live/live-visitors.ts
└── 5. Logs → no address is a log field, and cookies and authorization headers are redacted ← see [[docs/flows/logging]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/shared/hash.ts`

## The hash

Salted with `BETTER_AUTH_SECRET`, so the hashes cannot be reversed or recomputed without it. The browser stores nothing for analytics: no cookie, no local storage.

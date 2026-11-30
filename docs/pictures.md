# The README's pictures

```tree
Pictures: the app's views are recorded headless from a public preview, then turned into the WebP files the README shows, light and dark (ADR-042)
├── 1. recorded → `pnpm --filter @orkide/web capture` opens `/try/hyper-sync` (or the page `TREEFY_PREVIEW` names) in Playwright's Chromium, headless, and saves each view as a still and a walk through the app as the frames Chromium paints ← see [[docs/try]] → apps/web/scripts/capture.ts
│   ├── a new app, before it is live → build the snapshot with `scripts/preview/publish.sh --no-upload`, serve its page at a local `/try/hyper-sync` and set `TREEFY_PREVIEW` to it, since the live site shows the last release's app ← see [[docs/publish-previews]]
│   ├── the data → the preview is the real app on a public sample's data; a made-up review session and agent tour are added in that browser only, so the session and the Wizard have something to show
│   └── where → `design/incoming/` (git-ignored), 2560×1600 stills, JPEG frames and a file saying how long each shows
├── 2. converted → `pnpm --filter @orkide/web media` turns the originals into WebP stills and an animated WebP walk, because GitHub plays no video in a README; it needs ffmpeg ← see [[docs/flows/brand-assets]] → apps/web/scripts/media.ts
├── 3. kept → in `public/media/readme/`, so GitHub shows them from the repository and the site serves them too
│   ├── the banner → apps/web/public/media/readme/banner-light.webp
│   └── a view → overview, review, session, wizard, tour, docs, files, prs, each in the light and the dark theme
└── 4. not on the landing → the page draws the app live instead of playing a recording ← see [[docs/landing]]
```

## kept

| File | Theme |
| --- | --- |
| `apps/web/public/media/readme/banner-light.webp`, `apps/web/public/media/readme/banner-dark.webp` | the banner |
| `apps/web/public/media/readme/overview-light.webp`, `apps/web/public/media/readme/overview-dark.webp` | the overview |
| `apps/web/public/media/readme/review-light.webp`, `apps/web/public/media/readme/review-dark.webp` | the review |
| `apps/web/public/media/readme/session-light.webp`, `apps/web/public/media/readme/session-dark.webp` | the review session |
| `apps/web/public/media/readme/wizard-light.webp`, `apps/web/public/media/readme/wizard-dark.webp` | the tour's Wizard |
| `apps/web/public/media/readme/tour-light.webp`, `apps/web/public/media/readme/tour-dark.webp` | the animated walk |
| `apps/web/public/media/readme/docs-light.webp`, `apps/web/public/media/readme/docs-dark.webp` | the docs view |
| `apps/web/public/media/readme/files-light.webp`, `apps/web/public/media/readme/files-dark.webp` | the files view |
| `apps/web/public/media/readme/prs-light.webp`, `apps/web/public/media/readme/prs-dark.webp` | the pull requests view |

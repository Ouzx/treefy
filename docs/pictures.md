# The README's pictures

```tree
Pictures: the app's views are recorded headless from a public preview, then turned into the WebP files the README shows, light and dark (ADR-042)
├── 1. Recorded → `pnpm --filter @orkide/web capture` runs this checkout's `treefy app` on a made-up workspace in Playwright's Chromium, headless, and saves each view as a still and a walk through the app as the frames Chromium paints → apps/web/scripts/capture.ts
│   ├── The data → shoebox, a photo backup of two repos made up for it, with a feature in both, one PR stacked on it, a draft, what their agents wrote and a review session; a stand-in for `gh` lists the PRs → scripts/preview/shoebox.ts
│   │     a fresh one for each theme's stills and each walk, in a temporary folder, so no picture shows what was marked for another
│   ├── Diff → the change file by file, its first card marked as Space marks it, folded shut, the next one picked → apps/web/scripts/capture.ts
│   └── Where → `design/incoming/` (git-ignored), 2560×1600 stills, JPEG frames and a file saying how long each shows
├── 2. Converted → `pnpm --filter @orkide/web media` turns the originals into WebP stills and an animated WebP walk, because GitHub plays no video in a README; it needs ffmpeg ← see [[docs/flows/brand-assets]] → apps/web/scripts/media.ts
├── 3. Kept → in `public/media/readme/`, so GitHub shows them from the repository and the site serves them too
│   ├── The banner → apps/web/public/media/readme/banner-light.webp
│   └── A view → overview, review, session, wizard, tour, docs, files, prs, diff, each in the light and the dark theme
└── 4. Not on the landing → the page draws the app live instead of playing a recording ← see [[docs/landing]]
```

## Kept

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
| `apps/web/public/media/readme/diff-light.webp`, `apps/web/public/media/readme/diff-dark.webp` | the Diff view |

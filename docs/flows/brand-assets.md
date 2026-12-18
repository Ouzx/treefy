# Brand and static media

```tree
Brand assets: the favicon, the link preview, the email banner and the README's banner are drawn in treefy's look, then turned into the files the site serves at stable URLs
├── 1. Drawn → `pnpm --filter @orkide/web brand` renders originals into `design/incoming/` (git-ignored) with Playwright's Chromium → apps/web/scripts/brand.ts
│   ├── The mark → the app's mark, white on an ink tile
│   ├── The link preview → the hero's line beside a tree drawn with lines, dots and step badges, in the app's light tokens
│   ├── The email header → a strip of the same
│   └── The README's banner → in the light and dark tokens
├── 2. Processed → `pnpm --filter @orkide/web media` turns originals into web-ready outputs, idempotently → apps/web/scripts/media.ts
│   ├── Stable URLs → the link preview and the email banner go to `public/media/`, where crawlers and email clients can reach them
│   ├── Icons → favicon, apple-touch icon and PWA icons go to `public/`
│   └── The README's pictures → the banner, each view of the app and its walk, light and dark, go to `public/media/readme/` ← see [[docs/pictures]]
├── 3. Served → by the web Worker as static assets, outside the locale routing ← see [[docs/flows/i18n]] → apps/web/cloudflare.config.ts
├── 4. Used → the SEO tags and JSON-LD point at them, and the email layout loads its banner ← see [[docs/flows/seo-discovery]], [[docs/flows/jobs]]
└── 5. Replaced → a product with its own artwork drops originals into `design/incoming/` and runs the second step; the `add-media-asset` skill does it
```

## Served

| File | What it is |
| --- | --- |
| `apps/web/public/favicon.svg`, `apps/web/public/favicon.ico` | the browser-tab icon |
| `apps/web/public/apple-touch-icon.png` | the home-screen icon |
| `apps/web/public/icon-192.png`, `apps/web/public/icon-512.png` | the PWA icons |
| `apps/web/public/manifest.webmanifest` | the web manifest |
| `apps/web/public/media/og-default.jpg` | the link preview |
| `apps/web/public/media/email-header.jpg` | the email banner |

## Drawn

Geist comes from Google Fonts, so the first step needs the network. A product with its own look edits the markup in the script, or skips it.

## Processed

The prompts that produced hand-made artwork are in `docs/media-prompts.md`.

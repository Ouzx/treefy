# Brand and static media

```tree
Brand assets: the favicon, link previews and email banner are drawn from the skin, then turned into the files the site serves at stable URLs
├── 1. drawn → `pnpm --filter @orkide/web brand` renders originals into `design/incoming/` (git-ignored) with Playwright's Chromium → apps/web/scripts/brand.ts
│   ├── the mark → the orchid on a sheet of blueprint paper
│   ├── link previews → a drawing sheet with its title block and the stack in isometric, drawn by the cover's own geometry ← see [[docs/flows/skin]] → apps/web/src/modules/home/axo.ts#resting
│   └── the email header → a strip of the sheet
├── 2. processed → `pnpm --filter @orkide/web media` turns originals into web-ready outputs, idempotently → apps/web/scripts/media.ts
│   ├── stable URLs → link previews, the email banner and the portrait go to `public/media/`, where crawlers, email clients and structured data can reach them
│   └── icons → favicon, apple-touch icon and PWA icons go to `public/`
├── 3. served → by the web Worker as static assets, outside the locale routing ← see [[docs/flows/i18n]] → apps/web/wrangler.jsonc
├── 4. used → the SEO tags and JSON-LD point at them, and the email layout loads its banner ← see [[docs/flows/seo-discovery]], [[docs/flows/jobs]]
└── 5. replaced → a product with its own artwork drops originals into `design/incoming/` and runs the second step; the `add-media-asset` skill does it
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/home/axo.ts`

## served

| File | What it is |
| --- | --- |
| `apps/web/public/favicon.svg`, `apps/web/public/favicon.ico` | the browser-tab icon |
| `apps/web/public/apple-touch-icon.png` | the home-screen icon |
| `apps/web/public/icon-192.png`, `apps/web/public/icon-512.png` | the PWA icons |
| `apps/web/public/manifest.webmanifest` | the web manifest |
| `apps/web/public/media/og-default.jpg`, `apps/web/public/media/og-blog.jpg`, `apps/web/public/media/og-portfolio.jpg` | link previews |
| `apps/web/public/media/email-header.jpg` | the email banner |
| `apps/web/public/media/portrait.jpg` | the owner's portrait for structured data |

## drawn

Fonts come from Google Fonts, so the first step needs the network. A product with its own skin edits the markup in the script, or skips it.

## processed

The prompts that produced hand-made artwork are in `docs/media-prompts.md`.

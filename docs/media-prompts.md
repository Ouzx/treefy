# Media

```tree
Media: the site's pictures are drawn in code, and files exist only for what must live outside a page (ADR-039, ADR-047)
├── 1. Drawn → `pnpm --filter @orkide/web brand` draws the brand originals in the app's tokens into `design/incoming/` → apps/web/scripts/brand.ts
├── 2. Recorded → `pnpm --filter @orkide/web capture` records the app from the public preview of a sample repo, never a real workspace → apps/web/scripts/capture.ts
├── 3. Turned into the served files → `pnpm --filter @orkide/web media` (with ffmpeg) ← see [[docs/flows/brand-assets]] → apps/web/scripts/media.ts
└── The assets → one id each, as the table below lists them
    ├── `favicon` → the browser tab → apps/web/public/favicon.svg, apps/web/public/favicon.ico
    ├── `app-icon` → the Apple touch icon and the installable app icons → apps/web/public/apple-touch-icon.png
    ├── `og-default` → the link preview of every page → apps/web/public/media/og-default.jpg
    ├── `email-header` → the transactional email banner → apps/web/public/media/email-header.jpg
    ├── `readme-banner-light`, `readme-banner-dark` → the README's banner → apps/web/public/media/readme/banner-light.webp, apps/web/public/media/readme/banner-dark.webp
    ├── `app-<view>-<theme>` → the README's pictures, one for each view of the app → apps/web/public/media/readme/overview-light.webp
    └── `app-tour-<theme>` → the README's loop, an animated WebP → apps/web/public/media/readme/tour-light.webp
```

The site's skin is treefy's app (ADR-039): its pictures are drawn in code, as the app draws its own, so the site ships no hand-made pictures or videos. Files exist for what must live outside a page: the browser and app icons, the link preview, the email header and the README's pictures, a walk through the real app at the top of the README among them. The landing page plays the app live instead, drawn by the site (ADR-047).

**Pipeline:** `pnpm --filter @orkide/web brand` draws the brand originals in the app's tokens into `design/incoming/` (git-ignored; Playwright's Chromium, Geist from Google Fonts). `pnpm --filter @orkide/web capture` records the app's originals there from the public preview of a sample repo, `https://treefy.ouzx.me/try/hyper-sync`, in headless Chromium: never `treefy app` on a real workspace, whose repos may be private. A made-up review session and a made-up agent tour are added in that browser only, so the session and the Wizard have something to show, and the preview's banner starts closed. `pnpm --filter @orkide/web media` (scripts/media.ts, with ffmpeg) turns `design/incoming/` into the served files. The `add-media-asset` skill describes adding one.

## The assets

| id | size | drawn as | used for |
| --- | --- | --- | --- |
| `favicon` | SVG + 1024×1024 PNG | the app's mark, white on an ink tile with round corners, as the app's own favicon | browser tab (`favicon.svg`, `favicon.ico`) |
| `app-icon` | 1024×1024 | the mark, white on ink | Apple touch icon, installable app icons |
| `og-default` | 1200×630 | the hero's line beside a pane with a tree drawn in lines, dots and step badges, on the Overview's band | link preview of every page |
| `email-header` | 1200×300 | the mark and the wordmark on the band | transactional email banner |
| `readme-banner-light`, `readme-banner-dark` | 2560×640 | the mark, the name and the hero's line on the band, a tree doc drawn beside them and cut by the edge, in the light and the dark tokens | the README's banner (`banner-<theme>.webp` in `apps/web/public/media/readme`) |
| `app-<view>-<theme>` | 2560×1600 | the app at 1280×800, twice as dense, light and dark, on each view: `overview`, `review` (a node picked), `prs`, `files`, `wizard` (the agent's tour), `session` (the review session open), `docs`, `diff` (a change file by file, its first card marked) | the README's pictures (`<view>-<theme>.webp` in `apps/web/public/media/readme`, 1600 wide) |
| `app-tour-<theme>` | the frames Chromium paints, 2560×1600 JPEGs, and `frames.txt` saying how long each shows | a walk through the app at 1280×800, twice as dense, with a drawn pointer, light and dark: the inbox, a node of a change and its code, the PR atlas, the docs' atlas, the agent's tour, a note left in the session | the README's loop (`tour-<theme>.webp` in `apps/web/public/media/readme`: an animated WebP at 1600 wide and 15 frames a second, quality 80, as GitHub plays no video in a README) |

A product with its own skin edits `scripts/brand.ts`, or drops its own originals with these ids into `design/incoming/` and runs `media`.

# Media

```tree
Media: the site's pictures are drawn in code, and files exist only for what must live outside a page (ADR-039, ADR-047)
├── 1. Drawn → `pnpm --filter @orkide/web brand` draws the brand originals in the app's tokens into `design/incoming/` → apps/web/scripts/brand.ts
├── 2. Recorded → `pnpm --filter @orkide/web capture` records this checkout's app on the samples, never on a real workspace → apps/web/scripts/capture.ts
├── 3. Turned into the served files → `pnpm --filter @orkide/web media` (with ffmpeg) ← see [[docs/flows/brand-assets]] → apps/web/scripts/media.ts
└── The assets → one id each, as the table below lists them
    ├── `favicon` → the browser tab → apps/web/public/favicon.svg, apps/web/public/favicon.ico
    ├── `app-icon` → the Apple touch icon and the installable app icons → apps/web/public/apple-touch-icon.png
    ├── `og-default` → the link preview of every page → apps/web/public/media/og-default.jpg
    ├── `email-header` → the transactional email banner → apps/web/public/media/email-header.jpg
    ├── `readme-banner-light`, `readme-banner-dark` → the README's banner → apps/web/public/media/readme/banner-light.webp, apps/web/public/media/readme/banner-dark.webp
    ├── `app-<view>-<theme>` → the README's pictures, one for each view of the app → apps/web/public/media/readme/overview-light.webp
    ├── `app-tour-<theme>` → the README's loop, an animated WebP → apps/web/public/media/readme/tour-light.webp
    └── `film`, `film-preview`, `film-play` → the launch film at the README's top, and the moving picture that leads to it → apps/web/public/media/readme/film.mp4, apps/web/public/media/readme/film.webp
```

The site's skin is treefy's app (ADR-039): its pictures are drawn in code, as the app draws its own, so the site shows no hand-made pictures or videos. Files exist for what must live outside a page: the browser and app icons, the link preview, the email header and the README's pictures, a walk through the real app among them. The README's launch film is the one video, made outside this repository ([[docs/pictures]]). The landing page plays the app live instead, drawn by the site (ADR-047).

**Pipeline:** `pnpm --filter @orkide/web brand` draws the brand originals in the app's tokens into `design/incoming/` (git-ignored; Playwright's Chromium, Geist from Google Fonts). `pnpm --filter @orkide/web capture` records the app's originals there from this checkout's `treefy app` on treefy's samples (github.com/Ouzx/treefy-samples), in headless Chromium: never on a real workspace, whose repos may be private, and with settings and a store of its own, so nothing of the machine shows. `pnpm --filter @orkide/web media` (scripts/media.ts, with ffmpeg) turns `design/incoming/` into the served files. The `add-media-asset` skill describes adding one.

## The assets

| id | size | drawn as | used for |
| --- | --- | --- | --- |
| `favicon` | SVG + 1024×1024 PNG | the app's mark, white on an ink tile with round corners, as the app's own favicon | browser tab (`favicon.svg`, `favicon.ico`) |
| `app-icon` | 1024×1024 | the mark, white on ink | Apple touch icon, installable app icons |
| `og-default` | 1200×630 | the hero's line beside a pane with a tree drawn in lines, dots and step badges, on the Overview's band | link preview of every page |
| `email-header` | 1200×300 | the mark and the wordmark on the band | transactional email banner |
| `readme-banner-light`, `readme-banner-dark` | 2560×640 | the mark, the name and the hero's line on the band, a tree doc drawn beside them and cut by the edge, in the light and the dark tokens | the README's banner (`banner-<theme>.webp` in `apps/web/public/media/readme`) |
| `app-<view>-<theme>` | 2560×1600 | the app at 1280×800, twice as dense, light and dark, on each view: `overview`, `review` (the must-read node picked), `prs` (a stack), `files` (a picture before and after), `wizard` (the agent's tour), `session` (the review session open), `docs`, `diff` (what changed since the last check) | the README's pictures (`<view>-<theme>.webp` in `apps/web/public/media/readme`, 1600 wide) |
| `app-tour-<theme>` | the frames Chromium paints, 2560×1600 JPEGs, and `frames.txt` saying how long each shows | a walk through the app at 1280×800, twice as dense, with a drawn pointer, light and dark: the merge order, a change over two repos, its agent's tour down to the line its checks missed, a note left on it, then the same change in Review and Diff | the README's loop (`tour-<theme>.webp` in `apps/web/public/media/readme`: an animated WebP at 1600 wide and 15 frames a second, quality 80, as GitHub plays no video in a README) |
| `film`, `film-preview`, `film-play` | 1920×1080 and 1280×720 MP4, 248×60 PNG | the launch film, eight silent seconds of it, both made outside this repository, and the play mark, drawn by `brand` | the README's top (`film.mp4` as it came, and `film.webp`, an animated WebP at 1280 wide and 15 frames a second, quality 82, with the mark in its corner) |

A product with its own skin edits `scripts/brand.ts`, or drops its own originals with these ids into `design/incoming/` and runs `media`.

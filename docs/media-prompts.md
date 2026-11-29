# Media

The site's skin is treefy's app (ADR-039): its pictures are drawn in code, as the app draws its own, so the site ships no hand-made pictures or videos. Files exist for what must live outside a page (the browser and app icons, the link preview, the email header and the README's pictures) and for the app itself: a walk through the real app, on the landing page and at the top of the README.

**Pipeline:** `pnpm --filter @orkide/web brand` draws the brand originals in the app's tokens into `design/incoming/` (git-ignored; Playwright's Chromium, Geist from Google Fonts). `pnpm --filter @orkide/web capture` records the app's originals there from the public preview of a sample repo, `https://treefy.ouzx.me/try/hyper-sync`, in headless Chromium: never `treefy app` on a real workspace, whose repos may be private. A made-up review session and a made-up agent tour are added in that browser only, so the session and the Wizard have something to show, and the preview's banner starts closed. `pnpm --filter @orkide/web media` (scripts/media.ts, with ffmpeg) turns `design/incoming/` into the served files. The `add-media-asset` skill describes adding one.

| id | size | drawn as | used for |
| --- | --- | --- | --- |
| `favicon` | SVG + 1024×1024 PNG | the app's mark, white on an ink tile with round corners, as the app's own favicon | browser tab (`favicon.svg`, `favicon.ico`) |
| `app-icon` | 1024×1024 | the mark, white on ink | Apple touch icon, installable app icons |
| `og-default` | 1200×630 | the hero's line beside a pane with a tree drawn in lines, dots and step badges, on the Overview's band | link preview of every page |
| `email-header` | 1200×300 | the mark and the wordmark on the band | transactional email banner |
| `readme-banner-light`, `readme-banner-dark` | 2560×640 | the mark, the name and the hero's line on the band, a tree doc drawn beside them and cut by the edge, in the light and the dark tokens | the README's banner (`public/media/readme/banner-<theme>.webp`) |
| `app-<view>-<theme>` | 2560×1600 | the app at 1280×800, twice as dense, light and dark, on each view: `overview`, `review` (a node picked), `prs`, `files`, `wizard` (the agent's tour), `session` (the review session open), `docs` | the README's pictures (`public/media/readme/<view>-<theme>.webp`, 1600 wide) |
| `app-tour-<theme>` | 1280×800 WebM, and a `.json` saying where the walk starts | a walk through the app with a drawn pointer, light and dark: the inbox, a node of a change and its code, the PR atlas, the docs' atlas, the agent's tour, a note left in the session | the landing page's video (`src/assets/media/app-tour-<theme>/`: AV1 in WebM, H.264 in MP4 and a poster) and the README's loop (`public/media/readme/tour-<theme>.webp`, an animated WebP, as GitHub plays no video in a README) |

A product with its own skin edits `scripts/brand.ts`, or drops its own originals with these ids into `design/incoming/` and runs `media`.

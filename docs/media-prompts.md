# Media

The site's skin is treefy's web app (ADR-038): its pictures are drawn in code, as the app draws its own, so the site ships no hand-made pictures or videos. Files exist only for what must live outside a page: the browser and app icons, the link preview and the email header.

**Pipeline:** `pnpm --filter @orkide/web brand` draws the brand originals in the app's light tokens into `design/incoming/` (git-ignored; Playwright's Chromium, Geist from Google Fonts). `pnpm --filter @orkide/web media` (scripts/media.ts) turns `design/incoming/` into the served files. The `add-media-asset` skill describes adding one.

| id | size | drawn as | used for |
| --- | --- | --- | --- |
| `favicon` | SVG + 1024×1024 PNG | the app's mark, white on an ink tile with round corners, as the web app's own favicon | browser tab (`favicon.svg`, `favicon.ico`) |
| `app-icon` | 1024×1024 | the mark, white on ink | Apple touch icon, installable app icons |
| `og-default` | 1200×630 | the hero's line beside a pane with a tree drawn in lines, dots and step badges, on the Overview's band | link preview of every page |
| `email-header` | 1200×300 | the mark and the wordmark on the band | transactional email banner |

A product with its own skin edits `scripts/brand.ts`, or drops its own originals with these ids into `design/incoming/` and runs `media`.

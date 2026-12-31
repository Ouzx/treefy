# The README's pictures

```tree
Pictures: the app's views are recorded headless on treefy's samples, then turned into the WebP files the README shows, light and dark, under the launch film (ADR-042)
├── 1. Recorded → `pnpm --filter @orkide/web capture` runs this checkout's `treefy app` on the samples in Playwright's Chromium, headless, and saves each view as a still and a walk through the app as the frames Chromium paints; `capture review tour` takes those alone → apps/web/scripts/capture.ts
│   ├── The data → treefy's samples, four small projects with their PRs, tours, notes and checks, cloned from github.com/Ouzx/treefy-samples for the run, or the clone TREEFY_SAMPLES names; their own `./demo --make` lays out a copy with a stand-in for `gh` → apps/web/scripts/capture.ts#serve
│   │     a fresh one for each theme's stills and each walk, in a temporary folder, so no picture shows what was marked for another
│   ├── What each shows → Overview what's next and the merge order, Review and the Wizard one line of a change over two repos, the walk a note left on it for the agent, Diff what changed since a check, Files a picture before and after, PRs a stack with a failing test → apps/web/scripts/capture.ts#stills
│   └── Where → `design/incoming/` (git-ignored), 2560×1600 stills, JPEG frames and a file saying how long each shows
├── 2. Converted → `pnpm --filter @orkide/web media` turns the originals into WebP stills and an animated WebP walk, because GitHub plays no video in a README; it needs ffmpeg ← see [[docs/flows/brand-assets]] → apps/web/scripts/media.ts
├── 3. Kept → in `public/media/readme/`, so GitHub shows them from the repository and the site serves them too
│   ├── The banner → apps/web/public/media/readme/banner-light.webp
│   ├── A view → overview, review, session, wizard, tour, docs, files, prs, diff, each in the light and the dark theme
│   └── The film → `film.mp4`, the launch film, and `film.webp`, the moving picture that leads to it, one for both themes → apps/web/scripts/media.ts#buildFilm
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
| `apps/web/public/media/readme/film.webp`, `apps/web/public/media/readme/film.mp4` | the launch film: its moving picture, and the film |

## The film

The film was made outside this repository, on the samples. `media` takes it from `design/incoming/` as `film.mp4`, with eight silent seconds of it as `film-preview.mp4`, and lays the play mark `brand` draws over their corner.

GitHub shows no player for a video of the repository: its page offers a download, and its raw address is no video to a browser. The site serves the file, but without the byte ranges Safari asks a video for. So the README links to it on jsDelivr, which plays the file of `main` as it is pushed; it keeps a branch's file for up to twelve hours, so a new film under the same name shows late. A video dropped into GitHub's own editor would play in the README itself, and only the owner can upload one.

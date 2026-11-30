# The public pages

```tree
Pages: every page is a sheet of a drawing set, rendered from API data through one layout, and cached as a pure function of its URL (ADR-032)
├── 1. the layout → document head, the pre-paint theme script, fonts, SEO tags, the sheet frame, header, footer and the motion switch ← see [[docs/flows/skin]] → apps/web/src/shared/layouts/BaseLayout.astro
│   ├── the frame → a fixed border with zone rulers and a status line → apps/web/src/shared/components/SheetFrame.astro
│   ├── header and footer → the wordmark, navigation and switches; the title block with the build and its revisions → apps/web/src/shared/components/SiteHeader.astro
│   ├── the footer → apps/web/src/shared/components/SiteFooter.astro
│   ├── the head of an inner page → apps/web/src/shared/components/PageHeader.astro
│   ├── sections → apps/web/src/shared/components/SectionHead.astro
│   ├── the brand mark → apps/web/src/shared/components/BrandMark.astro
│   ├── hatching patterns the drawings share → apps/web/src/shared/components/HatchDefs.astro
│   └── an empty list → apps/web/src/shared/components/EmptyState.astro
├── 2. home (G-001) → the cover, Section A–A, the schedule, the latest posts, selected plates, the assembly steps and a request for information ← see [[docs/flows/site-content]] → `apps/web/src/pages/index.astro`
│   └── data → three posts, the projects and the site's words, fetched together
├── 3. blog (G-002) → the drawing index, newest first, a page at a time by cursor ← see [[docs/flows/reading-content]] → apps/web/src/pages/blog/index.astro
│   ├── a post → a detail sheet with its cover, a contents column, attachments and the Markdown alternate → `apps/web/src/pages/blog/[slug].astro`
│   ├── the article → shared by posts and projects → apps/web/src/shared/components/DocumentArticle.astro
│   ├── filters → by category or tag ← see [[docs/flows/taxonomy]] → `apps/web/src/pages/blog/category/[slug].astro`
│   ├── the tag filter → `apps/web/src/pages/blog/tag/[slug].astro`
│   └── the index parts → head, rows, pagination → apps/web/src/modules/blog/PostIndex.astro
│       ├── apps/web/src/modules/blog/IndexHead.astro
│       ├── apps/web/src/modules/blog/PostEntry.astro
│       └── apps/web/src/modules/blog/Pagination.astro
├── 4. portfolio (G-003) → plates, each with artwork drawn from the project's slug → apps/web/src/pages/portfolio/index.astro
│   ├── a project → a detail sheet, with its timeline and links → `apps/web/src/pages/portfolio/[slug].astro`
│   ├── a card → apps/web/src/modules/portfolio/ProjectCard.astro
│   ├── its markup → apps/web/src/modules/portfolio/PlateArt.astro
│   └── the plate → a truss, floor plan, flange or wall section, seeded so the server, the browser and the admin draw it alike → apps/web/src/modules/portfolio/plate-art.ts#plateArt
├── 5. contact (G-004) → a request for information ← see [[docs/flows/contact]]
├── 6. not found and errors → void sheets X-404 and X-500, in the current language → apps/web/src/pages/500.astro
│   └── the panel → apps/web/src/shared/components/ErrorPanel.astro
├── 7. a document's number → a stable sheet number from its date: D-YYMMDD for a post, P-YYMMDD for a project → apps/web/src/shared/lib/sheet.ts#sheetNumber
├── 8. cached → each page declares its tags, so a write purges exactly the pages that show it ← see [[docs/flows/http-cache]] → apps/web/src/shared/lib/cache.ts#cachePage
├── 9. counted → the beacon starts on every public page, never in the admin ← see [[docs/flows/analytics]], [[docs/flows/live-visitors]] → apps/web/src/shared/analytics/beacon.ts
└── 10. seeded randomness → a seed makes a drawing identical everywhere → apps/web/src/shared/lib/random.ts#seeded
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/portfolio/plate-art.ts`
- `apps/web/src/shared/lib/sheet.ts`
- `apps/web/src/shared/lib/cache.ts`
- `apps/web/src/shared/lib/random.ts`

## the layout

Every page passes its drawing number and name, which show in the title strip, the status line and the title block. The layout is the only place that loads the skin's stylesheet and the three fonts.

## cached

A page is a pure function of its URL: no cookies or per-visitor data in the rendered HTML, preferences live in the browser, and `cachePage(Astro, ...tags)` is called on every public page. The admin page is the exception: private and never cached ([[docs/flows/admin]]).

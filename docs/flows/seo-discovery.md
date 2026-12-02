# Search and agents

```tree
Discovery: the landing page and the license are offered to search engines and AI agents, in English; treefy's site has no feeds or documents (ADR-040)
├── 1. Tags on each page → title, canonical, `hreflang` alternates, Open Graph and structured data → apps/web/src/shared/seo/Seo.astro
│   ├── Structured data → one JSON-LD graph: the site, and treefy as free software by its author → apps/web/src/shared/seo/json-ld.ts#graph
│   ├── The owner and the project → the one identity the schema, the footer and the links read, with the repository, releases, install lines and plugin command → apps/web/src/shared/site.ts#project
│   └── The link preview → one picture for every page ← see [[docs/flows/brand-assets]]
├── 2. Sitemap → the landing page, the license and the privacy notes → apps/web/src/pages/sitemap.xml.ts
├── 3. Robots → every crawler is welcome, with Content Signals saying search, AI answers and AI training are allowed; the API, the admin and the download links are disallowed → apps/web/src/pages/robots.txt.ts
├── 4. For agents → `llms.txt` says what treefy is and links the pages, the repository and the releases → apps/web/src/pages/llms.txt.ts
└── 5. Cached → each as a page of the site, shared by every visitor ← see [[docs/flows/http-cache]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/seo/json-ld.ts`
- `apps/web/src/shared/site.ts`

## Structured data

`serializeJsonLd` escapes `<` so the content can never close its `<script>`.

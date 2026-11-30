# The site's own parts

```tree
The site's parts: the layout, the header and footer, the look, the theme, the trees drawn on the server, and the pages besides the landing, all in treefy's own look, the web app's (ADR-039)
├── 1. the layout → the head, then the header, the page, the footer and the scripts every page loads → apps/web/src/shared/layouts/BaseLayout.astro
│   ├── before first paint → the theme script, inlined and hashed into the CSP → apps/web/src/shared/theme/theme-script.ts#themeScript
│   ├── the head → icons, the manifest, the fonts and the tags for search ← see [[docs/flows/seo-discovery]]
│   ├── the fonts → Geist and Geist Mono, self-hosted through the Astro Fonts API, normal styles only → apps/web/astro.config.ts
│   └── the scripts → the stats beacon, which also counts the clicks that matter, and the presence socket ← see [[docs/flows/analytics]], [[docs/flows/live-visitors]] → apps/web/src/shared/analytics/beacon.ts#startBeacon
├── 2. the header → the mark, the landing's parts as tabs (the underline slides to the part in view), the source link, the theme → apps/web/src/shared/components/SiteHeader.astro
│   ├── the mark → a root, its rail, and two branches ending in nodes → apps/web/src/shared/components/Logo.astro
│   ├── a sliding pill → one place and size set on a segmented control, eased from the frame after its first → apps/web/src/shared/lib/seg.ts#pick
│   └── the source link → counted as a `repo` click, with where it was pressed ← see [[docs/downloads]]
├── 3. the footer → the line, the repository, the releases, the license → apps/web/src/shared/components/SiteFooter.astro
├── 4. the look → the web app's tokens, value for value, in one stylesheet, with the site's additions: one display size, the page's rail and width, glass, the backdrops → apps/web/src/shared/styles/treefy.css
│   ├── units → every length in rem, 16px at 1440px and below, growing to 1.4 times at 2560px; hairlines stay 1px
│   ├── glass → blurred only where something shows through, and solid with less transparency or no support
│   └── a change in the app's look → made in both, until they share a stylesheet
├── 5. the theme → the system's (the default, also without JavaScript), light or dark, set before paint as `data-theme` and kept in the browser, so the HTML is the same for everyone
│   ├── the control → a segmented control with the pill sliding to the pick → apps/web/src/shared/theme/ThemeSeg.astro
│   ├── storage → apps/web/src/shared/theme/theme.ts#storeTheme
│   └── where the script goes → apps/web/src/shared/theme/ThemeScript.astro
├── 6. a tree drawn on the server → written in the treefy format, read by treefy's own core, drawn with lines and dots, steps as badges, or as text with the rails the doc holds
│   ├── the rows → each node's depth, its rails and its spans → apps/web/src/shared/tree/tree.ts#rows
│   ├── the tree → classes for depth and column, not inline styles, which the hashed CSP refuses → apps/web/src/shared/tree/Tree.astro
│   ├── the spans → marks color, words stay → apps/web/src/shared/tree/Spans.astro
│   ├── folding → a press on a node with children, or Enter or Space, eases them shut, its dot ringed → apps/web/src/shared/tree/fold.ts#toggle
│   └── keys → a tree is one tab stop: the arrows move between rows, and fold and unfold them → apps/web/src/shared/tree/keys.ts
├── 7. small parts
│   ├── icons → the app's, drawn the same way, with the three systems' marks → apps/web/src/shared/components/Icon.astro
│   ├── file icons → Charmed Icons, under the pack's license → apps/web/src/shared/components/FileIcon.astro
│   ├── a command to copy → its line and a button that turns into a check; the copy is counted as `copy_command`, and where the clipboard can't be written the line is selected → apps/web/src/shared/components/CopyLine.astro
│   ├── a sentence with a command → one message, the command shown where `{code}` falls, so translators keep one sentence → apps/web/src/shared/components/Said.astro
│   └── the marker → where a command falls in a sentence → apps/web/src/shared/lib/marker.ts
├── 8. the license → what it says in short as a tree, then the repository's LICENSE word for word, and how to cite treefy → apps/web/src/pages/license.astro
├── 9. errors → a 404 and a 500 in the same voice: the code, what happened as a tree whose broken node is the address, and the way back to the root → apps/web/src/shared/components/ErrorPage.astro
│   ├── not found → apps/web/src/pages/404.astro
│   └── server error → apps/web/src/pages/500.astro
├── 10. the origin → the owner, the project's links and the install lines in one place; a path stays a path on the public origin → apps/web/src/shared/site.ts
└── 11. the pages' cache → each page declares itself the same for every visitor ← see [[docs/flows/http-cache]] → apps/web/src/shared/lib/cache.ts#cachePage
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/analytics/beacon.ts`
- `apps/web/src/shared/analytics/presence.ts`
- `apps/web/src/shared/lib/seg.ts`
- `apps/web/src/shared/lib/cache.ts`
- `apps/web/src/shared/theme/theme.ts`
- `apps/web/src/shared/theme/theme-script.ts`
- `apps/web/src/shared/tree/tree.ts`
- `apps/web/src/shared/tree/fold.ts`

## the look

The site has no React on public pages: interaction is a few vanilla scripts in the Astro components, and motion is the app's (150, 250 and 350 ms, the spring, transform and opacity). Less motion asked for gives a still page. The brand pictures are drawn in the same tokens ([[docs/flows/brand-assets]]).

## a tree drawn on the server

The page's trees are messages, so they translate. The app's tree drawing is reproduced here (`apps/local/app/ui/Tree.tsx`), so a change to it is copied by hand.

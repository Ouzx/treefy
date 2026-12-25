# The site's own parts

```tree
The site's parts: the layout, the header and footer, the look, the theme, the trees drawn on the server, and the pages besides the landing, all in treefy's own look, the web app's (ADR-039)
├── 1. The layout → the head, then the header, the page, the footer and the scripts every page loads → apps/web/src/shared/layouts/BaseLayout.astro
│   ├── Before first paint → the theme script, inlined and hashed into the CSP → apps/web/src/shared/theme/theme-script.ts#themeScript
│   ├── The head → icons, the manifest, the fonts and the tags for search ← see [[docs/flows/seo-discovery]]
│   ├── The fonts → Geist and Geist Mono, self-hosted through the Astro Fonts API, normal styles only → apps/web/astro.config.ts
│   └── The scripts → the stats beacon, which also counts the clicks that matter, and the presence socket ← see [[docs/flows/analytics]], [[docs/flows/live-visitors]] → apps/web/src/shared/analytics/beacon.ts#startBeacon
├── 2. The header → the mark, the landing's parts as tabs (the underline slides to the part in view), the source link, the theme → apps/web/src/shared/components/SiteHeader.astro
│   ├── The mark → a root, its rail, and two branches ending in nodes → apps/web/src/shared/components/Logo.astro
│   ├── A sliding pill → one place and size set on a segmented control, eased from the frame after its first → apps/web/src/shared/lib/seg.ts#pick
│   └── The source link → counted as a `repo` click, with where it was pressed ← see [[docs/downloads]]
├── 3. The footer → the line, the repository, the releases, the license, the privacy notes → apps/web/src/shared/components/SiteFooter.astro
├── 4. The look → the web app's own tokens, one sheet both import, with the site's additions: its fonts, one display size, the page's rail and width, glass, the backdrops → apps/web/src/shared/styles/treefy.css
│   ├── Units → every length in rem, 16px at 1440px and below, growing to 1.4 times at 2560px; hairlines stay 1px
│   ├── Glass → blurred only where something shows through, and solid with less transparency or no support
│   └── A change in the app's tokens → made once, in the shared sheet, which both import → packages/look/tokens.css
├── 5. The theme → the system's (the default, also without JavaScript), light or dark, set before paint as `data-theme` and kept in the browser, so the HTML is the same for everyone
│   ├── The control → a segmented control with the pill sliding to the pick → apps/web/src/shared/theme/ThemeSeg.astro
│   ├── Storage → apps/web/src/shared/theme/theme.ts#storeTheme
│   └── Where the script goes → apps/web/src/shared/theme/ThemeScript.astro
├── 6. A tree drawn on the server → written in the treefy format, read by treefy's own core, drawn with lines and dots, steps and options as badges, a must-read node and a node's flag as chips, or as text with the rails the doc holds
│   ├── The rows → each node's depth, its rails and its spans → apps/web/src/shared/tree/tree.ts#rows
│   ├── The tree → classes for depth and column, not inline styles, which the hashed CSP refuses → apps/web/src/shared/tree/Tree.astro
│   ├── The spans → marks color, words stay; methods, paths and chips by the sheet the app shares → apps/web/src/shared/tree/Spans.astro, packages/look/marks.css
│   ├── Folding → a press on a node with children, or Enter or Space, eases them shut, its dot ringed → apps/web/src/shared/tree/fold.ts#toggle
│   ├── Your agent's mark → a pre-review's call on a node, beside its check: a dashed square with your agent's spark, in its call's colour (✓ your agent's orchid, ? amber, ✗ red), the call its glyph too, as the app draws it → apps/web/src/shared/tree/CallMark.astro
│   └── Keys → a tree is one tab stop: the arrows move between rows, and fold and unfold them → apps/web/src/shared/tree/keys.ts
├── 7. Small parts
│   ├── Icons → the app's, drawn the same way, with the three systems' marks → apps/web/src/shared/components/Icon.astro
│   ├── File icons → Charmed Icons, under the pack's license → apps/web/src/shared/components/FileIcon.astro
│   ├── A command to copy → its line and a button that turns into a check; the copy is counted as `copy_command`, and where the clipboard can't be written the line is selected → apps/web/src/shared/components/CopyLine.astro
│   ├── A sentence with a command → one message, the command shown where `{code}` falls, so translators keep one sentence → apps/web/src/shared/components/Said.astro
│   └── The marker → where a command falls in a sentence → apps/web/src/shared/lib/marker.ts
├── 8. The license → what it says in short as a tree, then the repository's LICENSE word for word, and how to cite treefy → apps/web/src/pages/license.astro
│   ├── Read whole → its layout, shared with the privacy notes → apps/web/src/shared/styles/treefy.css
│   └── The privacy notes → what the site keeps, in short as a tree, then each part in words: the browser's storage, the counts, the live socket, the owner's sign-in, the hosting and the tools on your machine; no consent banner, since nothing asks for consent ← see [[docs/flows/visitor-privacy]] → apps/web/src/pages/privacy.astro
├── 9. Errors → a 404 and a 500 in the same voice: the code, what happened as a tree whose broken node is the address, and the way back to the root → apps/web/src/shared/components/ErrorPage.astro
│   ├── Not found → apps/web/src/pages/404.astro
│   └── Server error → apps/web/src/pages/500.astro
├── 10. The origin → the owner, the project's links and the install lines in one place; a path stays a path on the public origin → apps/web/src/shared/site.ts
└── 11. The pages' cache → each page declares itself the same for every visitor ← see [[docs/flows/http-cache]] → apps/web/src/shared/lib/cache.ts#cachePage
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

## The look

The site has no React on public pages: interaction is a few vanilla scripts in the Astro components, and motion is the app's (150, 250 and 350 ms, the spring, transform and opacity). Less motion asked for gives a still page. The brand pictures are drawn in the same tokens ([[docs/flows/brand-assets]]).

## A tree drawn on the server

The page's trees are messages, so they translate. The app's tree drawing is reproduced here (`apps/local/app/shared/FlowTree.tsx`), so a change to it is copied by hand.

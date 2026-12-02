# Analysis log

```tree
Analysis log: accessibility and performance runs on request, newest first, each with its code state, results, findings and what waits for the owner
├── How to run
│   ├── Accessibility → `pnpm test:a11y`: axe at four widths, in both prints → apps/web/e2e/accessibility.test.ts
│   └── Performance → `pnpm lighthouse`: Lighthouse CI against the local build → apps/web/lighthouserc.json
├── 2026-12-02 · After the two accessibility fixes, with `pnpm lighthouse` working
├── 2026-12-02 · Lighthouse before shipping the privacy branch (the first run on treefy's own landing)
├── 2026-10-20 · The Blueprint redesign (ADR-032)
├── 2026-10-18 · Spec-font preloads scoped to the blog listings
├── 2026-10-18 · After the two fixes from the entry below
├── 2026-10-18 · After the security and performance review (725c8ab)
├── 2026-10-18 · After the fixes (and the new home sections)
├── 2026-10-18 · The Instrument redesign (ADR-031)
└── 2026-10-17 · Baseline when analysis moved out of CI (78dfa19)
```

Accessibility and performance are analysed on request, not enforced (rule 18 of the workspace `CLAUDE.md`, ADR-028). Each run gets an entry here, newest first: date, code state, how it was run, results, findings, and what is waiting for the owner. Fixes are proposed in the entry and only made once the owner agrees; fixes that change what visitors see are approved one by one.

How to run (after `pnpm build` and `pnpm e2e:prepare`):

- `pnpm test:a11y`: axe (WCAG 2.2 AA + best practices) and a horizontal-scroll check on the public pages at 375/768/1440/2560 px, in the blue and the white print.
- `pnpm lighthouse`: Lighthouse CI, default mobile profile, 3 runs per URL against `scripts/preview-stack.ts`; `apps/web/lighthouserc.json` holds the reference thresholds (ADR-024).

Blind spot of both: they run in headless Chromium and never move the pointer, so tilt, typing and other motion is measured only as it starts. Check frame rates in headless Firefox too (software compositing, like many Linux browsers).

## 2026-12-02 · After the two accessibility fixes, with `pnpm lighthouse` working

- **Asked by:** the owner, who approved the fixes the entry below proposed.
- **Code:** `wt/privacy` at d185d8f: the review demo's `button.ck` is 24 × 24 with its 18 px circle drawn inside (5da0ba1, then d185d8f puts the ring back on a border, pixel-identical to `main` at rest), `--tk-f` #8050dc (4.55:1 on `#fdeeee`), and `pnpm lighthouse` fixed (0bda4c6: the stack waits for `/`, the URL list is `/`, `/license`, `/privacy`, `/try`, and the build declares `.wrangler/deploy/**` so a cached build restores the API's deploy config).
- **How:** `pnpm lighthouse` as committed, in a throwaway detached worktree: `pnpm build` (a cached rebuild after deleting `apps/api/.wrangler/deploy` restored it), `pnpm e2e:prepare`, Lighthouse CI's default mobile profile, 3 runs per URL. Every assertion passed. Not run: axe.

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/` | 0.99, 0.99, 0.99 | 1 (was 0.93) | 1 | 0.92 | FCP 1.5 s, LCP 1.8 s, TBT 0 ms, CLS 0 |
| `/license` | 0.99, 0.99, 0.99 | 1 | 1 | 0.92 | FCP 1.4 s, LCP 1.7 s, TBT 0 ms, CLS 0 |
| `/privacy` | 1, 1, 1 | 1 | 1 | 0.92 | FCP 1.1 s, LCP 1.5 s, TBT 0 ms, CLS 0 |
| `/try` | 1, 1, 1 | 1 | 0.93 | 0.82 | the e2e seed's stub, not the real page; no thresholds |

- **Findings:**
  1. `target-size` and `color-contrast` pass: the landing's accessibility is 1.
  2. Unchanged: SEO 0.92 is `robots-txt` rejecting the deliberate `Content-Signal` directive; `/try`'s scores describe the local stub only.
  3. The `.ck` focus outline now follows the 24 px button, 3 px wider than the circle.
- **Waiting for the owner:** nothing.

## 2026-12-02 · Lighthouse before shipping the privacy branch

- **Asked by:** the owner, before shipping.
- **Code:** `main` at 037c142 (the before column) against `wt/privacy` at bfa5173 (the privacy page, the Orkide `wt/platform` merges, the 24 px hit area on the review demo's checks). The entries below are Orkide's, from before treefy had its own landing, so `main` was run too.
- **How:** Lighthouse CI in throwaway detached worktrees: production build (`pnpm build --force`: a cached build left out `apps/api/.wrangler/deploy/config.json` and the API preview would not start), e2e fixture data (`pnpm e2e:prepare`), Lighthouse CI's default mobile profile (throttled), 3 runs per URL. Not run: axe.
- **`pnpm lighthouse` does not run as committed:** `scripts/preview-stack.ts` waits for `/en`, which treefy answers with 404, so "stack ready" never prints and the stack exits after 120 s mid-run; and `lighthouserc.json` lists `/blog` and `/blog/edge-first-architecture`, which treefy does not have. For this run an untracked copy of the script waiting for `/` was passed as `startServerCommand`, with the URLs `/`, `/try`, `/license` and (branch only) `/privacy` on the command line. Nothing was committed.

| URL | Performance (3 runs), `main` → branch | Accessibility | Best practices | SEO | Best run, branch |
| --- | --- | --- | --- | --- | --- |
| `/` | 0.98, 0.99, 0.99 → 0.99, 0.98, 0.98 | 0.93 → 0.93 | 1 → 1 | 0.92 → 0.92 | FCP 1.7 s, LCP 2.0 s, TBT 0 ms, CLS 0 |
| `/license` | 0.99, 0.99, 0.99 → 0.99, 1, 1 | 1 → 1 | 1 → 1 | 0.92 → 0.92 | FCP 1.3 s, LCP 1.7 s, TBT 0 ms, CLS 0 |
| `/privacy` | new | 1 | 1 | 0.92 | FCP 1.2 s, LCP 1.5 s, TBT 0 ms, CLS 0 |
| `/try` | 1, 1, 1 → 1, 1, 1 | 1 → 1 | 0.93 → 0.93 | 0.82 → 0.82 | the e2e seed's stub (`apps/api/seed/preview.html`), not the real page |

- **Findings:**
  1. No regression from the branch: every category within run-to-run noise.
  2. Accessibility 0.93 on `/`, on both sides:
     - `target-size` on the review demo's checks (`button.ck`, 18 × 18 px). The branch's `::before` gives them a 24 px hit area for presses, but Lighthouse (axe) measures the button's own box, so it still fails.
     - `color-contrast` on one code token in the demo's diff (`span.tk-f`, `#8250df` on the removed-line red `#fdeeee`): 4.47:1 for 13 px text, just under 4.5:1.
     - `label-content-name-mismatch` (not scored): the "Try treefy" button and the fold buttons have an `aria-label` that does not contain their visible text.
  3. `/try` locally is the e2e seed's stub, so its viewport, font-size and meta-description failures say nothing about the published page.
  4. Unchanged: SEO 0.92 is `robots-txt` rejecting the deliberate `Content-Signal` directive.
- **Waiting for the owner:** whether to fix the two scored accessibility findings (a larger `.ck` box would be visible; the token colour on removed lines is a 0.03 nudge) and the stale stack wait and URL list that keep `pnpm lighthouse` from running.

## 2026-10-20 · The Blueprint redesign

- **Code:** the Blueprint redesign and its two review-fix commits (`b63f18e`, `f1e71c1`, `5be4748`), local build.
- **axe (`pnpm test:a11y`), first run on the redesign:** 68 of 72 passing, with no axe violation in either print. The 4 failures were horizontal scroll on the blog post (EN and TR) at 768 px in both prints, 15–20 px: the title strip (wordmark, a long sheet number such as `D-260921`, the navigation and both switches) was wider than the sheet.
- **Fix (made under the owner's go-ahead for this roadmap; visible only from 720 to 860 px):** the strip's sheet number hides below 860 px, as it already did below 720 px. The number stays in the page head and the status line.
- **axe after the fix and the review fixes:** 72 of 72 passing.
- **Not run:** Lighthouse.
- **Waiting for the owner:** nothing.

## 2026-10-18 · Spec-font preloads scoped to the blog listings

- **Code:** as the entry below, except that Saira and Martian Mono are preloaded only on the blog listings (index, tag, category: `PostIndex.astro` passes `preloadSpecFonts` to `BaseLayout`). Every other page is back to two preloads.
- **axe (`pnpm test:a11y`):** 72 of 72 passing.
- **Lighthouse (`pnpm lighthouse`), all reference thresholds met:**

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/en` | 0.94, 0.94, 0.94 | 1 | 1 | 0.92 | FCP 2.1 s, LCP 2.7 s, TBT 0 ms, CLS 0 |
| `/en/blog` | 0.98, 0.98, 0.97 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.4 s, TBT 0 ms, CLS 0 |
| `/en/blog/edge-first-architecture` | 0.97, 0.95, 0.95 | 1 | 1 | 0.92 | FCP 2.0 s, LCP 2.3 s, TBT 0 ms, CLS 0.006 |

- **Findings:** the blog listings keep CLS 0 and FCP 1.3 s with no LCP cost; the home page and posts match the review run (no LCP trade-off, FCP about 2.1 s as before).
- **Waiting for the owner:** nothing.

## 2026-10-18 · After the two fixes from the entry below

- **Code:** same as the entry below, plus the two fixes the owner approved (neither changes what visitors see):
  1. `e2e/accessibility.test.ts` also waits for `client:only` islands to render before axe scans.
  2. `BaseLayout.astro` preloads the Latin normal cut of Saira and Martian Mono too (four preloads, up from two). Cause found: the size-adjusted fallbacks Astro generates use `local("Arial")` and `local("Courier New")`, which Linux and Android do not have, so text there rendered in an unadjusted fallback and jumped when those two families arrived (Lighthouse: "Web font loaded", three files).
- **axe (`pnpm test:a11y`):** 72 of 72 passing.
- **Lighthouse (`pnpm lighthouse`), all reference thresholds met:**

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/en` | 0.95, 0.95, 0.95 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.9 s, TBT 0 ms, CLS 0 |
| `/en/blog` | 0.98, 0.98, 0.98 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.4 s, TBT 0 ms, CLS 0 |
| `/en/blog/edge-first-architecture` | 0.97, 0.97, 0.97 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.6 s, TBT 0 ms, CLS 0 |

- **Findings:** CLS is 0 on all three pages, and FCP fell from about 2.1 s to 1.3 s (back to the pre-redesign baseline); the likely reason is that labels in these two families no longer wait on a late font. The trade-off: LCP rose by about 0.2 s on `/en` (2.7 → 2.9 s) and on the blog post (2.4 → 2.6 s), probably because the two extra preloads compete with the hero's Doto. Performance scores still rose on every page.
- **Waiting for the owner:** the owner declined the LCP trade-off; the preloads are now scoped to the blog listings (entry above).

## 2026-10-18 · After the security and performance review

- **Code:** `main` at 725c8ab plus the uncommitted review fixes (media purges on delete and edit, visitor IP on SSR calls that take a slug or cursor). None of them change what pages render.
- **axe (`pnpm test:a11y`):** 68 of 72 passing. All four failures are the admin sign-in page (375 px dark, 768 px light, 1440 px both), with `landmark-one-main` and `page-has-heading-one` on `html`. The other four runs of that page passed.
- **Lighthouse (`pnpm lighthouse`), all reference thresholds met:**

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/en` | 0.94, 0.94, 0.94 | 1 | 1 | 0.92 | FCP 2.1 s, LCP 2.7 s, TBT 0 ms, CLS 0 |
| `/en/blog` | 0.95, 0.95, 0.95 | 1 | 1 | 0.92 | FCP 2.1 s, LCP 2.4 s, TBT 0 ms, CLS 0.041 |
| `/en/blog/edge-first-architecture` | 0.96, 0.96, 0.96 | 1 | 1 | 0.92 | FCP 2.1 s, LCP 2.4 s, TBT 0 ms, CLS 0.01 |

- **Findings:**
  1. Admin sign-in (axe): a timing race in the test, not a page change. The sign-in form is a `client:only` island, so the server sends no `<main>` or `<h1>`. The test waits only for `client='load'` islands, so axe sometimes scans before React renders. Possible fix (no visible change): also wait for `astro-island[client='only']` to render children. Alternatively, server-render the page's `<main>` and `<h1>` around the island; that also covers visitors whose JavaScript fails.
  2. `/en/blog` CLS rose from 0.019 to 0.041, all from `ol.o-entries > li.o-entry > dl.o-spec` (the first entry's spec list). It is under the 0.1 "good" line. The cause is not measured yet; a web-font swap in that list is the likely suspect.
  3. Unchanged: FCP about 2.1 s (the larger inlined document, see the entries below); SEO 0.92 is the deliberate `Content-Signal` directive in `robots.txt`.
- **Waiting for the owner:** nothing; the owner then approved both fixes (entry above).

## 2026-10-18 · After the fixes

- **Code:** `feat/redesign` (uncommitted), with the home page's two new sections (`inside`, `derive`) and the fixes approved from the entry below.
- **Fixes applied:** the language switch's links get 26 × 28 px hit areas (`o-hit`, no visible change); blocks below the fold rise in by moving only, without fading; only the Latin normal cut of the body and display fonts is preloaded (two files instead of the six that `preload` pulled in, which competed with the document). The new install commands wrap instead of scrolling sideways (axe `scrollable-region-focusable`).
- **axe (`pnpm test:a11y`):** 72 of 72 passing.
- **Lighthouse (`pnpm lighthouse`), all reference thresholds met:**

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/en` | 0.94, 0.94, 0.94 | 1 | 1 | 0.92 | FCP 2.2 s, LCP 2.7 s, TBT 0 ms, CLS 0 |
| `/en/blog` | 0.97, 0.96, 0.95 | 1 | 1 | 0.92 | FCP 2.0 s, LCP 2.3 s, TBT 0 ms, CLS 0.019 |
| `/en/blog/edge-first-architecture` | 0.95, 0.95, 0.96 | 1 | 1 | 0.92 | FCP 2.1 s, LCP 2.4 s, TBT 0 ms, CLS 0.01 |

- **Findings:** FCP is still about 2.1 s against 1.3 s before the redesign; the inlined document is larger (about 31 kB compressed with twenty `@font-face` rules). Not over any threshold.
- **Waiting for the owner:** nothing.

## 2026-10-18 · The Instrument redesign

- **Code:** branch `feat/redesign` (uncommitted, on top of 1740260), production build served by the local stack in a scratch clone, e2e seed data.
- **axe (`pnpm test:a11y`):** 8 of 72 passing. Every failure is the same node: `target-size` (WCAG 2.2, 2.5.8) on the language switch in the header, whose two link halves are 22 × 20 px, under the 24 px minimum. No other rule fails, and no page scrolls sideways at any width.
- **Lighthouse (`pnpm lighthouse`):**

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/en` | 0.90, 0.90, 0.90 | 0.93 | 1 | 0.92 | FCP 2.2 s, LCP 3.3 s, TBT 0 ms, CLS 0 |
| `/en/blog` | 0.94, 0.93, 0.93 | 0.96 | 1 | 0.92 | FCP 2.1 s, LCP 2.7 s, TBT 0 ms, CLS 0.019 |
| `/en/blog/edge-first-architecture` | 0.94, 0.93, 0.92 | 0.96 | 1 | 0.92 | FCP 2.0 s, LCP 2.7 s, TBT 0 ms, CLS 0.01 |

- **Findings:**
  1. `target-size` on the language switch (all pages, axe and Lighthouse). Fix without a visible change: let each link's hit area extend 4 px past the slot so it is 26 × 28 px.
  2. `color-contrast` on `/en` (Lighthouse only): the home contact panel's `READY` screen measured 1.01:1 because it was mid-way through the rise-in (`o-armed`, opacity 0.001) when Lighthouse scanned the full page; at rest it is LED on screen glass (12.9:1). Not a real failure for visitors, but a scanner that does not scroll sees it. Possible fix (visible): blocks rise in by moving only, without fading from transparent.
  3. Performance: LCP is the hero headline in Doto; 86 % of it is render delay waiting for that font (Doto is not preloaded; only Hanken Grotesk is). Fix without a visible change: preload Doto too. FCP rose from 1.3 s to about 2.1 s against the baseline; four font families (about 250 KB) and a larger inlined stylesheet are the likely causes and should be measured again after the preload.
  4. Headless Firefox (software compositing, the stand-in for the owner's browser): 17 ms per frame on the home page after the static-mount fix (ADR-031); it was 50 ms with blurred shadows, inset shadows and `soft-light` on the tilting panel.
- **Context:** the reference thresholds in `lighthouserc.json` (0.95 for the blog pages, 1 for accessibility) predate the redesign; the home page meets its 0.90.
- **Waiting for the owner:** nothing; the owner approved all three and they are applied (entry above).

## 2026-10-17 · Baseline when analysis moved out of CI

- **Code:** `main` at 78dfa19 (2026-10-02, PR #17), production build served by the local stack.
- **axe (`e2e/accessibility.test.ts`):** 72 of 72 passing: no violations and no horizontal scroll on any public page, at four widths, in both schemes.
- **Lighthouse:**

| URL | Performance (3 runs) | Accessibility | Best practices | SEO | Best run |
| --- | --- | --- | --- | --- | --- |
| `/en` | 0.96, 0.95, 0.96 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.7 s, TBT 30 ms, CLS 0 |
| `/en/blog` | 0.99, 0.99, 0.99 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.0 s, TBT 0 ms, CLS 0 |
| `/en/blog/edge-first-architecture` | 0.99, 0.99, 0.99 | 1 | 1 | 0.92 | FCP 1.3 s, LCP 2.0 s, TBT 0 ms, CLS 0 |

- **Findings:** none new. SEO 0.92 is the `robots-txt` audit rejecting the deliberate `Content-Signal` directive; home performance is capped by the hero's LCP on a throttled CPU (both ADR-024, roadmap #16).
- **Context:** in AbanTCon, derived from this template, chasing the Lighthouse gate during a redesign changed the approved design and broke a WebGL scene without any check noticing (AbanTCon `docs/analysis.md`, 2026-10-17). That is why CI no longer runs these checks and agents ask before optimising.
- **Waiting for the owner:** nothing.

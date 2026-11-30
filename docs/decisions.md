# Architecture Decision Log

Short, dated records of decisions that shape the codebase, numbered in order. Each entry: **context → decision → consequences**.

## 2026-10-01 — Foundations

### ADR-001 · Cloudflare-only runtime, two Workers joined by a Service Binding

- **Context:** `*.workers.dev` is on the Public Suffix List, so two Workers there cannot share cookies.
- **Decision:** `apps/web` serves every request and forwards `/api/*` to `apps/api` through a Service Binding. The API remains independently deployable for the future React Native client.
- **Consequences:** one origin, no CORS for the browser, no extra network hop; CORS is configured only for non-browser clients.

### ADR-002 · `wrangler.jsonc` + `@cloudflare/vite-plugin` now, `cf` CLI later

- **Context:** the `cf` CLI (typed `cloudflare.config.ts`) entered open beta on 2026-09-28 without `tail`, `secret put`, rollback or documented monorepo support.
- **Decision:** stay on Wrangler config, build every Worker through the Vite plugin.
- **Consequences:** `cf migrate` converts Vite-based Workers automatically once `cf` is stable (tracked in the roadmap).

### ADR-003 · pnpm strict catalog

- **Decision:** every external dependency version is declared once in `pnpm-workspace.yaml` (`catalogMode: strict`); packages use `catalog:` and `workspace:*`.
- **Consequences:** no version drift between apps and packages; upgrades are one-line changes.

### ADR-004 · TypeScript 7 (native compiler)

- **Decision:** `typescript@7` for typechecking and oxlint type-aware rules (tsgolint).
- **Consequences:** tooling that needs the legacy TypeScript JS API (e.g. `astro check`) may require a documented, isolated exception.

### ADR-005 · UUIDv7 text primary keys

- **Decision:** every table, including Better Auth's, uses UUIDv7 strings.
- **Consequences:** time-ordered inserts, no enumeration, IDs can be generated offline by clients.

### ADR-006 · Feature modules

- **Decision:** code is grouped by feature (`modules/<name>`), with shared code lifted to `shared/`, `core/` or a workspace package.

### ADR-007 · Content in D1, media in R2

- **Decision:** posts and projects are stored per locale in D1 (Tiptap JSON as source of truth, with rendered HTML and Markdown); media binaries live in R2 with metadata rows in D1.

### ADR-008 · Drizzle ORM v1 (release candidate)

- **Context:** Drizzle v1 is at RC with a frozen API; it ships Relational Queries v2, built-in zod schema generation (`drizzle-orm/zod`) and per-migration folders. Migrating from 0.x later is costly.
- **Decision:** adopt `drizzle-orm@1.0.0-rc` / `drizzle-kit@1.0.0-rc` now.
- **Consequences:** the Better Auth CLI still emits RQB v1 relations, so `auth:generate` strips them and all relations live in `@orkide/db/relations`. Wrangler applies the folder layout through `migrations_pattern: "<dir>/*/migration.sql"`. Casing is set per table via `defineTable`.

### ADR-009 · Paraglide compiled once, explicit locale on the server

- **Decision:** `packages/i18n` owns messages and compiles them once (strategy: url → cookie → Accept-Language → base). The web Worker uses `paraglideMiddleware` with translated route segments; the API passes `{ locale }` explicitly to message functions instead of relying on global state.

### ADR-010 · Auth sessions in D1, throttling at the edge

- **Context:** KV is eventually consistent and has no atomic increment.
- **Decision:** no KV secondary storage for Better Auth; sessions in D1 behind a signed cookie cache, rate limiting through the Workers Rate Limiting binding. Sign-up is closed to `ADMIN_EMAILS`.

### ADR-011 · Vitest 4 across the workspace

- **Context:** `@cloudflare/vitest-plugin` (tests inside `workerd`) supports Vitest `^4.1` only.
- **Decision:** the catalog pins Vitest 4; runtime-faithful tests outweigh the newer major.
- **Consequences:** upgrade to Vitest 5 when the plugin supports it (roadmap).
- **Update 2026-11-12:** Vitest 5. `@cloudflare/vitest-plugin` supports it from 1.4; the catalog takes 1.4.6, the last release that pins the same Zod as the app. The plugin pins its own Wrangler and Miniflare for the test pool, so unit tests run on a newer `workerd` than `vite dev` and the e2e preview until the root Wrangler catches up.

### ADR-012 · Cloudflare Flagship for feature flags

- **Decision:** flags live in the `orkide` Flagship app; `apps/api/src/core/flags.ts` is the typed registry (key, fallback, visibility). Public flags are served by `GET /api/flags`; any route can be gated with `requireFlag()`.

### ADR-013 · Workers Cache with cache tags (supersedes the KV response cache)

- **Context:** Workers Cache is a tiered, request-collapsing cache in front of the Worker. It works on `workers.dev` and through service bindings, is keyed by path + query, and supports global purges by `Cache-Tag` from any handler.
- **Decision:** `cache.enabled` on the API. Every response is `private, no-store` by default; reader routes opt in with `shareable(tag)`, which only shares responses whose locale is explicit in the URL (cookies are not part of the cache key). Writes call `purge(tag)`.
- **Consequences:** no KV cache layer and no `CACHE` binding. Locally (Miniflare) there is no Workers Cache, so purging is a no-op there.

### ADR-014 · Web Worker: Hono in front of Astro, pages cached in the Worker's own cache

- **Context:** Workers Cache is scoped per Worker (and per entrypoint), so the API cannot purge pages cached by the web Worker. Pages are server-rendered from API data.
- **Decision:** `src/worker.ts` is a Hono app: `/api/*` goes to the API over the Service Binding, everything else through `astro/hono`. Pages opt into Astro route caching (`cacheCloudflare()`, `Cloudflare-CDN-Cache-Control` + `Cache-Tag`) for 5 minutes with a day of stale-while-revalidate. Admin writes pass through the forwarder, which reads the `orkide-purge-tags` header set by the API's `purge()` and purges its own tags. Scheduled publishing (cron, no request) is bounded by the 5-minute freshness — the cron's own cadence.
- **Consequences:** every page must be a pure function of its URL: theme and locale preferences stay client-side (pre-paint script, localStorage, cookie only for the unprefixed redirect), and unprefixed URLs redirect with `private, no-store`.

### ADR-015 · Hashed CSP owned by Astro

- **Decision:** `security.csp` emits the `Content-Security-Policy` header (script/style hashes per build); Hono's `secureHeaders` sets every other header and never CSP. The single hand-written inline script (pre-paint theme) is a constant whose hash is computed in `astro.config.ts`. No `define:vars` scripts, no inline `style` attributes, no server-rendered React `<form action>` (React inlines a replay script).
- **Consequences:** the Paraglide runtime and message catalog stay out of client bundles too — islands receive server-rendered strings as props.

### ADR-016 · `astro-check` with a private TypeScript 6

- **Context:** `astro check` needs the TypeScript JS API, absent from TypeScript 7.0; its successor (`@astrojs/ts-content-mapper`) requires 7.1 (nightly only).
- **Decision:** `.pnpmfile.cjs` gives `@astrojs/check` and `@astrojs/language-server` their own `typescript@6`; `apps/web` runs the standalone `astro-check` binary (the `astro check` wrapper refuses when the workspace TypeScript is 7). Everything else stays on TypeScript 7 (ADR-004).
- **Consequences:** remove the hook and switch to the content mapper once TypeScript 7.1 is stable (roadmap).

### ADR-017 · Media pipeline with fingerprinted outputs

- **Context:** hand-made art arrives as large PNG/MP4 originals; the site needs responsive AVIF/WebP, posters, icons and stable URLs for crawlers and email clients.
- **Decision:** originals stay out of git (`design/incoming/`); `scripts/media.ts` (sharp + ffmpeg) writes responsive variants and a typed manifest into `src/assets/media/` (imported as URLs, so Vite fingerprints them and they are served immutable), stable-URL files into `public/media/`, and icons into `public/`. Pages use `<Picture>`/`<MediaSlot>`; the hero keeps the artwork as its LCP image and layers WebGL pollen over it.
- **Consequences:** builds need no image processing at runtime (no Images binding transformations for site art); regenerating is one command.
- **Update 2026-10-18:** the Instrument skin draws its imagery in code; only the stable files and icons remain (ADR-031).

### ADR-018 · Admin is a client-side app with client Paraglide

- **Context:** the dashboard is private, interactive and never cached, so ADR-015's server-rendered-strings rule buys nothing there, while threading every string through props would bloat each admin component.
- **Decision:** `/admin/**` is one Astro page that checks the session on the server over the Service Binding, then mounts a `client:only` React app (TanStack Router + Query) that imports Paraglide messages directly. RBAC is enforced again by the API on every request. A 429 from `get-session` is retried quietly (backoff, `Retry-After` honoured, capped) and then shown as a translated message with a 429 status; only a real 401 or an absent session redirects to sign-in.
- **Consequences:** the admin bundle carries the message catalog (public pages still do not); the admin shell stays `private, no-store` and `noindex`.

### ADR-019 · Production on workers.dev with placeholder GitHub OAuth secrets

- **Context:** the production GitHub OAuth app is created by hand, but `@orkide/auth` validates `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` at module load, so a Worker without them does not boot. Resend's shared `onboarding@resend.dev` sender only delivers to the account owner, and Analytics Engine must be enabled once in the dashboard before a Worker can bind it.
- **Decision:** the first deploy ships both secrets as the literal `unset-see-morning-todo` so the Workers start and the public site works; sign-in stays impossible until real OAuth credentials replace them. `ANALYTICS_API_TOKEN` is a blank string (the stats code treats blank as "not provisioned"). Secrets are uploaded with `wrangler deploy --secrets-file` from a git-ignored file, never committed.
- **Consequences:** no production owner can sign in until the OAuth app exists; visitor auto-replies to addresses other than the owner's fail and end in the DLQ until a sending domain is verified (roadmap: custom domain).

### ADR-020 · Auto-deploy with Workers Builds, one build per Worker

- **Context:** both Workers live in one repository and `web` reaches `api` through a Service Binding.
- **Decision:** Workers Builds (Cloudflare's Git integration) builds each Worker from `main` with watch paths (`apps/<app>/*`, `packages/*`, lockfile, workspace and turbo config; `*.md` and `docs/*` excluded). The API build also runs `d1 migrations apply --remote` before `wrangler deploy`. CI (GitHub Actions) only verifies; it holds no Cloudflare credentials.
- **Consequences:** a change to `packages/*` triggers both builds in parallel, so a breaking API change must stay backward compatible for the length of one deploy. Deploys are gated by Cloudflare's builds, not by CI; a failing CI run on `main` does not roll back a deploy.

### ADR-021 · CI hygiene: Sherif, Knip, grouped Renovate

- **Context:** strict catalog mode already stops version drift on `pnpm add`; nothing stopped dead dependencies or hand-edited ranges.
- **Decision:** CI runs `ultracite check` (plus Prettier for `.astro`), Sherif, Knip, typecheck, tests and build. Knip checks files, dependencies, unlisted imports and binaries; unused-export reporting is off because Astro islands (default exports mounted through `client:*`) and tool entry points are not always followed. Renovate groups all `pnpm-workspace.yaml` bumps into one catalog PR and holds back the majors listed in the roadmap.
- **Consequences:** unused exports must be reviewed by hand (a Knip run with exports enabled lists candidates). Turborepo Remote Cache is wired through optional `TURBO_TOKEN` / `TURBO_TEAM`.
- **Update 2026-11-12:** Prettier is gone. Oxfmt 0.78 formats `.astro` files itself (`astro: true` in `oxfmt.config.ts`, Tailwind classes sorted as everywhere else), so `ultracite check`/`fix` cover them.

### ADR-022 · The Paraglide config is force-tracked

- **Context:** Paraglide only reads `paraglide.config.ts` from inside the inlang project directory, and inlang's own `project.inlang/.gitignore` ignores everything except `settings.json`. The config (URL patterns, route strategies, `emitTsDeclarations`) was therefore never committed: local builds worked, but every clean clone (CI, Workers Builds) compiled default strategies and served 404 for every page.
- **Decision:** `packages/i18n/project.inlang/paraglide.config.ts` is added with `git add -f`; tracked files ignore the nested ignore rule.
- **Consequences:** never delete it from the index; a clean-clone build (`pnpm i && pnpm turbo build`) is the check that nothing else is hiding behind an ignore rule.

## 2026-10-02 — Quality gates

### ADR-023 · End-to-end and accessibility checks against the production build

- **Context:** unit tests cannot see CSP violations, hydration failures, layout overflow or contrast problems, and the layouts are fluid from phone to 4K.
- **Decision:** Playwright (`apps/web/e2e`) drives the real build of both Workers locally (`vite preview` + `astro preview`, joined by the same Service Binding as in production) against a throwaway D1 database migrated and seeded by `pnpm e2e:prepare` (`apps/api/seed/e2e.sql`). One Chromium project per width (375, 768, 1440, 2560 px); every public page, the 404 and the admin sign-in run axe-core (WCAG 2.0 to 2.2 A/AA plus best practices) in light and dark, assert no horizontal scroll, and the key pages assert a clean console (which is where CSP violations surface). Violations are fixed, never suppressed.
- **Consequences:** `pnpm build` must precede `pnpm test:e2e`. CI runs the suite in its own job with a placeholder `.dev.vars` (`.github/actions/local-stack`). The API's per-IP rate limits are skipped when `ENVIRONMENT=development`, and for calls without `cf-connecting-ip` (the web Worker's server-side renders over the Service Binding, which would otherwise share one key and throttle every visitor together).

### ADR-024 · Lighthouse CI with honest budgets

- **Context:** the goal was 100 in all four categories on the home page, the blog index and a post, measured with Lighthouse's default mobile profile against the local build.
- **Decision:** `@lhci/cli` (`apps/web/lighthouserc.json`, 3 runs per URL, best run asserted) runs against `scripts/preview-stack.ts`, which adds a small compressing front (brotli/gzip, like the Cloudflare edge; Miniflare serves text uncompressed and would fail "enable text compression" for a reason production does not have). Stylesheets are inlined (`build.inlineStylesheets: "always"`; Astro hashes them into the CSP), which removed the render-blocking request. Accessibility and Best Practices must be 100. Performance must be at least 0.95 on the blog pages and 0.90 on the home page; SEO at least 0.92.
- **Why not 100:** SEO loses 8 points to one audit, `robots-txt`, which rejects the `Content-Signal` directive in `robots.txt` as unknown. That directive is the site's deliberate, explicit AI-usage policy (contentsignals.org), so it stays; Lighthouse's validator simply does not know it yet. Performance is capped by the simulated 4x CPU / slow-4G profile: the blog pages score 0.99 (FCP 1.3 s); the home page is 0.93 to 0.97 because its LCP is the hero poster inside a blurred, masked stack of layers on a throttled CPU.
- **Consequences:** raise the thresholds when either cause is removed (tracked in the roadmap). CI uploads the reports as an artifact.
- **Update 2026-10-17:** CI no longer runs Lighthouse; it is an analysis run on request (ADR-028).
- **Update 2026-10-02:** five-run medians on the home page are 98 (LCP 2.0 s, TBT about 125 ms). The run-to-run swing comes from Total Blocking Time, mostly the pollen layer's WebGL setup, which headless CI renders on the CPU. The hero no longer hydrates a React island to schedule that layer; a plain script does it, so the home page ships no framework runtime (6 instead of 10 scripts, 127 instead of 194 KiB of JavaScript). Loading the poster eagerly at high priority did not move LCP, which is dominated by render delay, so it stays lazy.

### ADR-025 · size-limit budgets per client bundle

- **Context:** the only guard was Vite's `chunkSizeWarningLimit`, which warns and does not fail.
- **Decision:** `apps/web/.size-limit.json` enforces brotli budgets on the built `_astro` assets: the lazy hero scene (Three.js) 115 kB, the React runtime 60 kB, the admin editor (Tiptap) 125 kB, the admin shell 55 kB, all JavaScript 480 kB. There is no CSS budget: the stylesheet is inlined into each document (ADR-024). Each sits about 5 to 10 % above today's size. `pnpm size` runs in CI after a build.
- **Consequences:** a dependency bump that grows a bundle fails the Bundle size job and must either be justified by raising the number in the same PR, or fixed.
- **Update 2026-10-18:** the hero-scene budget went with the scene; a budget for the skin's motion and front panel (8 kB) was added and all client JavaScript lowered to 380 kB (ADR-031).
- **Update 2026-11-29 (treefy):** the landing page (ADR-039, ADR-040) left the Blueprint motion and the Tiptap editor behind: their budgets went, a budget for the public pages' own scripts (2.5 kB) and one for Web Vitals (3.2 kB) came, and all client JavaScript fell from 354 kB to 192 kB, so its budget is 210 kB. The dashboard's shell chunk grew from 48 kB to 69 kB, as the code its screens shared went with them: what the shell loads at first fell from 24 chunks (134 kB) to 5 (121 kB), so its budget is 75 kB. The demos' small scripts are inlined into the page, under Vite's 4 kB limit, and count with its HTML.

### ADR-026 · Treat Workers Rate Limiting as best-effort

- **Context:** production bursts above the configured 10/60s never produced a 429 (see `docs/operations.md`); Cloudflare documents the binding as per-location, per-isolate cached and permissive.
- **Decision:** keep the bindings as soft damping; rely on Turnstile for the contact form and plan a WAF rate-limiting rule on a custom domain for hard limits. Local tests still prove the limiter runs before validation.
- **Consequences:** do not promise strict throttling in product docs; revisit when the custom domain lands.

## 2026-10-02 — Email

### ADR-027 · Owner notification only; no visitor auto-reply

- **Context:** production sends from `onboarding@resend.dev`, which Resend only delivers to the account owner, so the `contact.acknowledge-sender` job failed for every visitor and ended in the dead-letter queue. This is a template project that stays on `workers.dev`, so a verified sending domain is not planned.
- **Decision:** remove the visitor acknowledgement entirely (job type, enqueue, handler, email template, `email_contact_ack_*` messages) rather than hide it behind a flag. `contact.notify-owner` remains the only email.
- **Consequences:** visitors get no confirmation mail; the form's on-page success state is the only feedback. Re-adding it later means a verified domain, a new job type and a template. The custom domain (#10) is no longer a blocker for email.

## 2026-10-17 — Analysis on request

### ADR-028 · Lighthouse and accessibility are analysis, not gates

- **Context:** the Lighthouse assertions (ADR-024) and the axe e2e suite failed CI on any score below threshold, and the rules asked for every change to be "accessible and fast". Agents treated a failing score as an instruction and optimised on their own, including changes visitors can see.
- **Decision:** CI no longer runs Lighthouse, and `pnpm test:e2e` skips the axe suite (`pnpm test:a11y` runs it). Both are analyses the agent may offer after building a feature and runs only when the user agrees. Every run is saved to `docs/analysis.md`; fixes need the user's go-ahead, and a fix that changes what visitors see needs approval for that change (AGENTS.md rule 18). `lighthouserc.json` keeps its thresholds as the reference the analysis reports against.
- **Consequences:** regressions in accessibility or speed are no longer caught automatically; they surface when an analysis is run. The size-limit budgets (ADR-025) still run in CI.

## 2026-10-18 — From the first derived product

### ADR-029 · A motion switch on top of the system setting

- **Context:** the first product derived from Orkide added a site-level way to turn motion off, because visitors who find the motion distracting rarely know about the operating system's setting. Orkide has motion too (the pollen layer, the spotlight, scroll reveals).
- **Decision:** a "Reduce motion" switch in the footer stores `orkide-motion=off` in `localStorage`. The pre-paint head script (the theme script, already hashed into the CSP) sets `html.calm` before first paint. `html.calm` does what `prefers-reduced-motion: reduce` does: CSS animations and transitions stop, scroll reveals stay put, the pollen layer unmounts (and mounts again when motion returns, via `motionchange`), and the spotlight rests. The switch is hidden when the system already reduces motion. Scripts ask `motionAllowed()` (`shared/motion/motion.ts`).
- **Consequences:** pages stay identical for every visitor (the choice lives client-side, rule 16). New motion must check `motionAllowed()` or sit under the global rules in `globals.css`.

### ADR-030 · Site content as validated sections, edited in the admin

- **Context:** the home page's words were Paraglide messages, so changing them meant a deploy. Every product built on Orkide needs its owner to edit page copy, and per-section tables with their own endpoints and screens are a lot of code for a few fields each.
- **Decision:** each section is a JSON document per locale in `site_block`, validated by its Zod schema in `@orkide/validators/site`; types are inferred from the schemas and the shipped content lives in `@orkide/validators/site-defaults`. `GET /api/site` returns the edited sections, shared-cached under the `site` tag; saves and resets purge it. Pages call `loadSite(locale)` (`modules/home/site.server.ts`), which puts the saved sections over the shipped ones and falls back to them if the API is unreachable. The admin's **Site content** screen builds its forms from each section's JSON Schema (served by the API, so no Zod ships to the browser) and the API validates every save. Owners and editors edit; viewers read. Orkide ships one section, `hero`; interface chrome stays in Paraglide.
- **Consequences:** a stored section that no longer matches its schema is ignored and the shipped content shows until it is saved again. A new section means a schema in `site.ts`, its shipped content in `site-defaults.ts`, labels in `modules/admin/site/labels.ts` and the page reading it through `loadSite` (tagged `site`).

## 2026-10-18 — Instrument

### ADR-031 · The Instrument skin

- **Context:** the first look (glass panels, an orchid-and-aurora palette, a Three.js pollen scene over hand-made art) was replaced by a new identity chosen from built prototypes (the Web Experiment Atlas, catalog entries SP-04, MO-05 and SN-01). Orkide is also the template every product derives from, so the look has to be swappable without touching page structure.
- **Decision:** the site is a hand-built device. The home hero is a front panel (an LED display that types the headline, knobs that turn through the latest posts and work, keycaps, a speaker grille, page lamps); listings and posts are pages of a manual (§ numbers, specs, a reading dial); projects are cartridges that tilt with a holographic glare; the footer is the back panel; the admin is service mode. Under the panel, a signal chain (`stack`, a second site-content section) walks one request from the edge to the last pixel and reads this page load's own timings in the visitor's browser, so the cached HTML stays the same for everyone. Two more sections describe the template itself: "Inside Orkide" (meters and the features that matter) and "Build on it" (clone, run, reskin); like the hero, all of them are site-content sections the owner edits. The skin lives in `packages/ui`: tokens in `src/tokens/tokens.json` (W3C Design Tokens, light and dark) built by `scripts/tokens.ts` into `tokens.css`, `tokens.ts` and a computed contrast table; the component classes in `styles/kit.css`, shared by Astro markup and the React kit (`src/kit`, Base UI behaviour under our styles); `motion/motion.ts`, `effects/*` and `styles/motion.css`; four fonts (Saira, Hanken Grotesk, Doto, Martian Mono) through the Astro Fonts API. shadcn is parked in `src/shadcn` (ignored by Knip) with its names aliased onto the skin. `packages/ui/DESIGN_SYSTEM.md` explains how a product replaces the skin.
- **Motion:** an enhancement over a designed resting state. The site-wide layer (tilt, magnetic keys, rising blocks) and the panel's typing, grille and lamps load after first contentful paint only when `motionAllowed()`; knobs work for everyone and snap instead of springing when motion is reduced. Reduced motion keeps every part in place, answers hover and press with colour, and cross-fades page changes. Sound (synthesized clicks and pentatonic notes, Web Audio) is off until the visitor switches it on in the header.
- **Consequences:** the Three.js pollen scene, its `hero-scene` flag, its size budget, the `three` dependency, the spotlight, the orchid mark and the responsive-picture part of ADR-017 (`Picture`, `MediaSlot`, the manifest, the videos) are removed; the media pipeline keeps the stable files and icons, and `pnpm --filter @orkide/web brand` draws their originals from the tokens. The `hero-scene` flag can be deleted from the Flagship dashboard. Every interface string is still a Paraglide message (the panel's labels are new messages); the hero's words stay admin-editable (ADR-030).
- **Update 2026-10-20:** replaced by the Blueprint skin (ADR-032).

## 2026-10-20 — Blueprint

### ADR-032 · The Blueprint skin

- **Context:** the Instrument skin (ADR-031) made the site a hand-built device. It was too particular for a template: a product deriving from Orkide had to strip the device before it could look like itself, and a product that kept its own design could no longer exchange changes with Orkide without conflicts in every page. Orkide needs a look that reads as a template and that products restyle through the skin alone.
- **Decision:** every page is a sheet of a drawing set on blueprint paper, in a frame with zones, a status line and a title block. The home page is the cover sheet (G-001): the stack as an exploded isometric with a parts list, Section A–A (the request's stages with this page load's own timings, ADR-031's `stack`), a schedule and general notes ("Inside Orkide"), the drawing index of posts, plates of projects (line art generated per project), the assembly steps for deriving a product (now ending in merging upstream) and a request-for-information teaser. The blog is the drawing index (G-002), the portfolio the plates (G-003), contact an RFI (G-004); posts and projects are detail sheets numbered from their date (`D-YYMMDD`, `P-YYMMDD`), errors are void sheets (X-404, X-500) and the admin is the drafting table (A-201). The blue print is the default, also without JavaScript; the white print is the visitor's choice (`.light` on `<html>`, stored as `orkide-theme=light`), exposed by a lamp sweeping across the sheet. The skin keeps ADR-031's structure in `packages/ui` (tokens built into `tokens.css`, `tokens.ts` and the contrast table; `kit.css`, now in `@layer components` so utilities win; the React kit on Base UI; motion and effects) with new values and three fonts: Archivo with its width axis, Chivo Mono, and Shantell Sans for redline notes. The hero's site-content schema gains the parts list (`parts`, nine rows) and `deriveCta`/`sourceCta`.
- **Motion:** at rest every drawing is complete; motion only draws it. The cover's first plot is CSS, so it starts with the first paint. The rest (`shared/motion/blueprint.ts` and the drawing's own motion) loads after first paint when `motionAllowed()`: a CAD cursor with object snap on fine pointers, magnetic buttons, sections that arrive, plates plotted by pen, counters, a revision cloud around the newest post, and the drawing's orbit, explode, packet and purge. Reduced motion finishes every animation at once, without delays.
- **Consequences:** sound, the knobs, tilt, the LED display and the meters are gone with their presets and messages. The theme is two prints instead of system, light and dark, so `prefers-color-scheme` no longer chooses it. A stored hero saved under the Instrument schema no longer validates, so the shipped hero shows until the owner saves the section again (ADR-030). A product that keeps its own skin merges the design commits with `git merge -s ours`, then the rest of `main`, so only the template's other changes arrive.

## 2026-10-27 — Blueprint refinements and the design atlas

### ADR-033 · Blueprint refinements: readable labels, arrivals and directed page changes

- **Context:** using the kit for presentation sheets read across a room showed what the blue print lacks at a distance: the secondary ink was too faint for labels, the grid competed with the text, thin weights broke up, and sentences set in the secondary ink read as labels. The sheets' motion also had more life than the site's: lists arriving item by item, stamps landing, accents drawn in.
- **Decision:** tokens: `ink-2` #C4D7F2 on the blue print and #34547E on the white (7.1:1 on both, from 5.8 and 5.2), a fainter grid, display and condensed widths of 70 % and 76 %, mono tracking of 0.06–0.1 em, light and normal weights of 400 and 450. Sentences (leads, notes, stages, schedule labels, row summaries, plate and step text, empty states) are set in the main ink; `ink-2` is for labels. The kit gains `o-two`, `o-case`, `o-meters`, `o-anatomy` with `data-parts-set`, and a title accent (`<em>`). Motion: when a section scrolls in, its list parts arrive one after another and its badges land like stamps (never what is on screen at load, so first paint is unchanged); every sheet's header arrives at load with transforms only; plates lift like slips of paper, row numbers step forward, the brand mark redraws on hover, the status line flashes on a new section, Section A–A keeps a request travelling and the last derive command's cursor blinks. Page changes slide the other way when going back or up a level, and an opened post row or plate morphs its number and title into the detail sheet.
- **Consequences:** products on the Blueprint skin get the new values through `tokens.json`; one with its own skin merges as before (`-s ours` on the design commits). The `back` direction and the morphs need cross-document view transitions (Chromium, Safari 18.2+); other browsers change pages as before.

### ADR-034 · The design atlas as a page and a source of truth

- **Context:** the Web Experiment Atlas, the catalog of web techniques with live previews that each skin was chosen from (ADR-031), lived as a standalone page outside the repository, with its entry list copied into an agent skill. Adding a design, a reference or a pairing meant editing both by hand, nothing validated them, and nobody else could see it.
- **Decision:** the atlas is an Orkide page (`/atlas`, sheet G-005) and its catalog lives in the repository: one file per specimen in `apps/web/src/modules/atlas/specimens/<slug>.ts` (plus an optional stylesheet), exporting its entry and its live preview. Entries are validated by `@orkide/validators/atlas`: permanent family-coded IDs, a fit rating, a runtime weight, pairings, references, a translated name and description, and an English prompt starter. A unit test checks every entry, file name and stylesheet prefix. Picks form a mix (the first is the hero) kept in the browser and in a `#mix=` link fragment, so the page stays one cached HTML for everyone; the tray copies the brief an agent builds from. `/atlas.json` serves the whole catalog to agents. Previews keep their own palettes inside drawn frames, load when their stage nears the screen, share the page's one animation loop and draw a still when motion is off. Prompts and the brief stay in English because they are written for agents; the words inside a preview are part of its artwork.
- **Consequences:** products receive the page with their next merge of `main`; one that doesn't want it removes `pages/atlas.astro`, `pages/atlas.json.ts` and the two nav links. The workspace's `atlas-design` skill now edits these files instead of the standalone page. Every specimen is a small lazy chunk loaded only on `/atlas`; the page script has its own size budget, and the budget for all client JavaScript (ADR-025) rises from 380 to 400 kB to make room for the catalog to grow.
- **Update 2026-11-12:** removed. The page, `/atlas.json`, the catalog, its schema, messages and tests and the workspace skill are gone, with the `o-anatomy` parts set (ADR-033) that only the atlas used, and the client JavaScript budget is back to 380 kB.

## 2026-11-12 — Security gates

### ADR-035 · The API only behind the web Worker, and gates at the edge

- **Context:** a security review found the zone's protection could be walked around. The API Worker answered on its own workers.dev address and on public preview URLs of every uploaded version (old versions and branch builds included, with production bindings), and the web Worker forwarded `/api/*` on its workers.dev address before redirecting. Neither address is in the custom domain's zone, so no WAF or rate-limiting rule applies there. The workers.dev redirect also resolved the path as a URL, so `//evil.example/x` sent visitors to another host.
- **Decision:** the API Worker has no workers.dev address and no preview URLs (`workers_dev: false`, `preview_urls: false`); the Service Binding is its only door. The web Worker keeps its workers.dev address for old links but no preview URLs, and redirects every request there first (301 for GET and HEAD, 308 otherwise), building the target on the public origin with `onSite()` so the path stays a path. At the edge, the zone runs Full (strict) TLS with 1.2 as the minimum, DNSSEC, CAA records for Cloudflare's certificate authorities, SPF `-all` and DMARC `p=reject` (the products send mail from their mail provider's domain), one custom rule that blocks exploit-path probes (PHP, WordPress, dotfiles, CGI) and the one free rate-limiting rule on the form and sign-in endpoints. The Workers' rate-limit bindings stay as the per-isolate first line (ADR-026). Bot Fight Mode stays off: no rule can skip it, and its injected script conflicts with the hashed CSP.
- **Consequences:** branch builds still upload versions, but without a reachable URL. A product that wants preview links protects them with Cloudflare Access instead. A product that later sends mail from its own domain updates SPF and DMARC before switching.

## 2026-11-28 — treefy derives from Orkide

### ADR-036 · treefy's repository is an Orkide-derived monorepo

- **Context:** treefy (a PR and codebase review toolset for agentic development: a TypeScript core, a CLI, a local web app, a VS Code extension and a Claude Code mod) was a Bun project of its own. Its plan needs a landing page with a small stats backend, a preview of prebuilt snapshots on `treefy.ouzx.me`, and later a desktop app, beside the tools that exist. The owner wanted treefy's history kept, its repository (`Ouzx/treefy`) kept, and Orkide's tooling from then on.
- **Decision:** treefy's parts moved into Orkide's layout (`packages/core` as `@treefy/core`; `apps/cli`, `apps/local`, `apps/vscode` as `@treefy/cli`, `@treefy/local`, `@treefy/vscode`), then Orkide's `main` was merged in with `--allow-unrelated-histories`: a real merge, Orkide the `upstream` remote with push disabled, so its fixes keep merging. treefy's parts moved from Bun's test runner and APIs to pnpm workspaces with the strict catalog, Vitest on Node, `node:` APIs (a small `node:http` adapter for the local server) and Vite for the app and the extension; Ultracite lints and formats them, with the Orkide rules that would change their behaviour or force rewrites off for their folders (`oxlint.config.ts`). Bun stays the runtime that runs the CLI and the local server, and links the packages through tsconfig paths in a plain clone, the plugin's. `apps/web` and `apps/api` stay Orkide's, renamed `treefy-web` and `treefy-api`, every inherited Cloudflare id a `TODO-treefy-*` placeholder until treefy's own resources are created. The mod, the hooks, the plugin's manifest and the skills stay at the root, as the plugin installs from the repository itself. The repository is MIT-licensed, with a `CITATION.cff` that asks for a citation without requiring one.
- **Consequences:** `pnpm check`, `typecheck`, `test` and `build` cover Orkide's and treefy's parts alike, and CI installs Bun beside Node. Orkide's rules (Paraglide strings, the hashed CSP, edge-cached pages, `@orkide/logger`) hold for `apps/web` and `apps/api` only; treefy's parts keep treefy's own rules (`CLAUDE.md`). A landing page replaces Orkide's site in `apps/web` later; `apps/desktop` (Rust) joins as an app of its own.

### ADR-037 · English only, without a prefix

- **Context:** treefy's site is in English only, at `treefy.ouzx.me`. Orkide serves English under `/en` and Turkish under `/tr`.
- **Decision:** as ouzx.me did (its ADR-038): the site serves English at unprefixed paths (`/`, `/blog/<slug>`, `/rss.xml`). Paraglide keeps both locales; English's URL patterns have no prefix and Turkish's keep theirs, listed first, since the English catch-all would match them too. The middleware moves a Turkish address to the same path in English for good (301, shared-cacheable); having never been served, treefy needs no move for `/en` paths nor a lookup of Turkish slugs. `siteLocales` (`shared/lib/i18n.ts`) is the list of served languages: `hreflang` alternates, the sitemap, `llms.txt` and the cover's languages follow it. The header's language switch is gone. The content, the admin and `tr.json` keep Turkish, so upstream merges stay clean.
- **Consequences:** bringing Turkish back is adding it to `siteLocales`, dropping the middleware's move and restoring the switch.

## 2026-11-29 — The landing page

### ADR-038 · Stats: who, where, when and what, downloads counted on their way

- **Context:** the owner wants a small backend that only grabs statistics: who, where, when and what. Orkide already counts page views and Web Vitals without cookies (a daily-rotating visitor hash, the country, the path, the referrer's host). treefy's site has three clicks that matter: a release download, the link to the repository, and the copy of the CLI's install line.
- **Decision:** the beacon gains a named event (`type: "event"`, `repo` or `copy_command`, with a short `detail` such as `header` or `install`), written to Analytics Engine in the columns page views use (blob3 the name, blob4 the detail). Downloads are counted by the API, never by a browser: the web Worker forwards `/dl/<what>/<os>/<arch>` and `/install.sh` to `/api/dl/…`, which records a `download` event and redirects (302, never cached) to the file on the latest GitHub release, as `downloads` in `@orkide/validators/stats` names it. Bots are redirected but not counted; a build that doesn't exist (Windows on ARM) answers 404. The dashboard's stats page reads the events and the countries visits come from (`/api/admin/stats/events`), beside Orkide's page counts and vitals.
- **Consequences:** a retried download counts twice, so GitHub's own download counts stay the releases' truth. Nothing is stored in the browser and nothing in the HTML differs per visitor. A new release file is an entry in `downloads` and a link on the page.

### ADR-039 · treefy's skin: the web app's look, drawn with its own parts

- **Context:** the site sells treefy, so it should look like the product: the local web app's tokens, type and motion, its tree drawing, its diff colors and its review session's violet-to-blue, light and dark alike; not a SaaS template, and not Orkide's Blueprint.
- **Decision:** public pages leave `@orkide/ui`'s Blueprint for `shared/styles/treefy.css`: the web app's tokens on `:root`, value for value (the type scale in whole pixels, the 4px grid, colors measured to AA in both themes, transitions.dev's motion), its controls (buttons, badges, chips, segmented controls with a sliding pill, round checks whose mark draws in, panes) and its tree drawing (each level's line, elbows, a dot a node, steps as badges); each demo keeps its own rules beside it. Geist and Geist Mono come self-hosted through the Astro Fonts API. The site adds what the app has no use for: one display size for the hero, and the page's rail, the hero as the root node and each part hanging from it on an elbow, its dot checked once read. Trees are written in the treefy format, as messages so they translate, and drawn on the server from treefy's own core (`@treefy/core`'s `lines`, the app's layout reproduced in `shared/tree`); code is colored on the server in GitHub's colors, as Shiki writes inline styles the CSP refuses. The demos show a made-up repo, `shoebox`. The theme is the app's setting: the system's, light or dark, set before paint as `data-theme` (and `.light`, which the dashboard's Blueprint reads). Interaction is a few vanilla scripts in the Astro components, no framework on public pages; motion is the app's (150, 250 and 350 ms, the spring, transform and opacity), and nothing moves with reduced motion. The dashboard keeps Blueprint.
- **Consequences:** the tokens are a copy of `apps/local/app/styles.css`'s; a change to the app's look is made in both until they share a stylesheet. Public pages ship no React. The brand pictures (`scripts/brand.ts`) are drawn in the same tokens.

### ADR-040 · One landing page, and no other public surface

- **Context:** the owner wants a landing page and nothing more: no blog, no content management.
- **Decision:** the site serves the landing page (`/`), the license (`/license`: a short tree, then the repository's `LICENSE` word for word), a 404 and a 500 in the same voice, and its machine files (`robots.txt`, `sitemap.xml`, `llms.txt`). The blog, the portfolio, the contact page, their feeds and Markdown alternates are gone, and so are the public routes of the API's post, project, taxonomy and contact modules; their admin routes, services and jobs stay, as do Orkide's packages (`@orkide/content`…), so upstream merges stay practical. `/admin` is the owner's place to read the statistics, sign-in and the stats page, and is never linked from the site. The site's Tiptap and feed dependencies left with the pages.
- **Consequences:** Orkide's changes to the deleted pages and dashboard screens arrive as modify/delete conflicts, resolved by keeping the deletion. The site-content and media modules keep their public routes, which the site doesn't use.

## 2026-11-29 — The preview, and the first deploy

### ADR-041 · The preview: snapshots in R2, served under their own policy, counted on the way

- **Context:** the plan's web view is a preview of prebuilt snapshots only (`apps/local/snapshot.ts`: one HTML page holding the built app and a repo's data, all inline). The site's pages run under Astro's hashed CSP, which a snapshot's inline scripts don't match; the samples should change by upload, with no code; opening one is a click worth counting (ADR-038).
- **Decision:** a snapshot lives in the media bucket as `previews/<sample>.html` (outside `media/`, which `/api/media` serves; no bucket of its own). `GET /api/previews/<sample>` reads it and computes its policy: `default-src 'none'`, its inline scripts and stylesheets by SHA-256 (computed on a cache miss from the bytes served, so the policy can't drift from the page), the app's fonts from Google Fonts (`apps/local/app/index.html` loads them; the only other origin; since 2026-11-29 the app serves Geist itself and a snapshot holds it as data, so `font-src data:` alone and no other origin), `style-src-attr 'unsafe-inline'` (the app writes positions as style attributes, which run no script), `base-uri`, `form-action` and `frame-ancestors` none. The API's security middleware overwrites any CSP with its deny-all, so the policy travels in `treefy-preview-csp`. The response is `shareable("previews")` in the API's cache. The web Worker serves `/try/<sample>`: it fetches that route through the binding, sends the policy as the page's CSP with the site's other headers and `private, max-age=60`, never caches it itself, and posts a `preview_open` event (the sample's name) to `/api/track` with the visitor's address, agent and country, so bots stay out. An unknown sample is the site's 404. The bucket's event notification for `previews/` (created or deleted) goes to the jobs queue, whose consumer purges the `previews` tag through its own `ctx.cache`. The landing page links the samples without prefetch (a page is about 5 MB). `scripts/preview/publish.sh` rebuilds and uploads them.
- **Consequences:** a preview page loads Geist from Google, the one place the site lets a visitor's browser reach a third party; inlining the fonts into the snapshot would end that. The direct `/api/previews/<sample>` URL is also kept by the web Worker's cache when someone opens it, and that copy isn't purged by an upload (nothing links it). `preview_open` is accepted from any beacon, as the other named clicks are. The API starts without the secrets the owner hasn't made yet (GitHub sign-in off, Resend made on use, an unset Analytics token read as empty), so production never holds placeholders.

## 2026-11-29 — One app

### ADR-042 · The CLI and the web app only (supersedes the GPUI desktop app and the VS Code extension)

- **Context:** beside the CLI, the local web app and the Claude Code mod, treefy had two more apps. The desktop app (`apps/desktop`, chosen in the plan on 2026-11-28 and built on plain GPUI by 2026-11-29) was 47,857 lines of Rust re-implementing a 22,745-line Preact UI, kept in step by fixtures, with its own toolchain, its own CI job, and packages for five platforms that registered `treefy://` links. The VS Code extension (`apps/vscode`) drew trees in the Markdown preview, the flows over the code, the review session as comment threads and the app in a webview panel. The owner judged that the extra apps cost more than they gained.
- **Decision:** both are deleted, with the release's packaging scripts and the server's routes only the desktop app read (`/api/outline`, `/api/nodes`, `/api/facts`, `/api/units`, `/api/atlas`, `POST /api/parse`). The app's window is a browser's: `treefy web` opens the app in a Chromium-family browser's `--app` window, else a default-browser tab, and a second `treefy web` hands its repo to the one already serving. The mod's **Open in treefy** asks that server to connect and show the review. With no webview to frame it, every page sends `frame-ancestors 'none'` and a cross-site frame's request is refused like any other. VS Code's agents, and any MCP client, get treefy's tools from `treefy mcp`, configured as an MCP server. A release holds the five CLI binaries, `install.sh` and `SHA256SUMS`; the site offers only the CLI.
- **Consequences:** one UI to build and test, in TypeScript; CI and the release lose their Rust jobs. There are no `treefy://` links, no tree rendering in VS Code's Markdown preview and no review marks in its gutter. The v0.1.x releases keep their desktop downloads; v0.2.0 is the first with the CLI alone. Coming back to a native app means starting from the web app as it is then, not from the deleted crate, which stays in the history.
- **Update 2026-11-29:** the landing page and the README show the app itself, recorded headless from the public `/try/hyper-sync` preview (`apps/web/scripts/capture.ts`): a looping video on the landing, its one copy per theme encoded by ADR-017's pipeline (video returns after ADR-031 removed it), and the README's pictures and animated walk in `apps/web/public/media/readme/`, which the site serves too.
- **Update 2026-11-29:** the mod's **Open in treefy** is gone with the pane (ADR-044).
- **Update 2026-11-30:** the landing's video is gone: its hero plays the app live, drawn by the site (ADR-047). The README's walk is recorded as the frames Chromium paints, twice as dense, and encoded sharper.

### ADR-043 · The app: `treefy app`, installed with the CLI

- **Context:** with the desktop app gone (ADR-042), treefy's app was "the local web app" that `treefy web` opened, and the installer put in a command alone. Visitors could take treefy for a CLI only, and nothing put the app where people open apps.
- **Decision:** the local web app is "the app" and its command is `treefy app`; `treefy web` is gone. The installers put in the CLI and the app together. `install.sh` (Linux and macOS) adds a menu entry that runs `treefy app` and a desktop shortcut on Linux, and `treefy.app` in `~/Applications` with a desktop link on macOS. A new `install.ps1` (`irm https://treefy.ouzx.me/install.ps1 | iex`) installs `treefy.exe` on the user's PATH with a Start menu entry and a desktop shortcut. A release carries both installers, `treefy.png` (the site's mark) and `treefy.ico`. Started outside a repo with none connected, as from a menu, `treefy app` serves no repo and the app opens on its connect form. The pane's **Open in treefy** starts the app when it isn't running. The app and the CLI collect no data, which the landing and the README now say. The v0.1.x releases and tags were deleted.
- **Consequences:** a menu entry and a shortcut on every OS, each opening the same app. The browser stays an implementation detail, named only in a note about the window. `install.ps1` hasn't run on a real Windows yet.
- **Update 2026-11-29:** the pane's **Open in treefy** is gone with the pane (ADR-044); the app starts from its menu entry or `treefy app`.

## 2026-11-29 — The plugin does one thing

### ADR-044 · The Claude plugin: the trees in Claude's apps, and the skill

- **Context:** the plugin had grown into a second review inside Claude Code: beside the trees in replies on every surface, the review pane (`/treefy-review`) with the review session, the tour, the PRs and **Open in treefy**; a band above the prompt with the session's and the tour's catch-up; agent tools (`mcp__treefy__notes`, `resolve`, `tour`, `review`, `docs`); a right-click row that added the words picked to the review session; the nodes an edit touched, under its row; hooks that handed an agent a file's tree-doc nodes at its first edit and held a stop while flags were open or no tour was saved; and a tour-writer subagent. The review is the app's (ADR-043), and Claude already explains flows in trees. The owner wants the plugin to do one thing well.
- **Decision:** the plugin draws each tree in Claude's replies as a view to fold, search and copy, its changes marked, in Claude's desktop and phone apps, and carries the treefy skill; nothing more. The mod is one `ui.render` hook on `AssistantMessage` for those two surfaces, with copy, `ui.fault` and `ui.message` (`mod/register.tsx`), the desktop's Client (`mod/client.tsx`) and the view (`mod/view.tsx`). The review lives in the app. The skill runs the installed `treefy` command, not Bun on the plugin's copy, and gives the one-line install when it is missing; a section of its own helps set treefy up in a repo; it names no plugin hooks. Trees are fenced as `tree`: treefy writes them so and the skill asks agents to, and any fence whose lines are a tree still reads, older docs' `text` fences included (`FORMAT.md`).
- **Consequences:** no `/treefy-review`, no band and no catch-up; no agent tools in the plugin: agents run the CLI (`treefy docs`, `treefy review`, `treefy notes`, `treefy tour`, …) as the skill says, or call `treefy mcp`, as VS Code's agents and any other MCP client do. No guard hooks and no tour writer: an agent keeps the docs true by the skill's steps and its own `treefy review`, and nothing holds its stop. The terminal and the editors show a reply's trees as Claude's plain text. `mod/pane.tsx`, `mod/catchup.tsx`, `mod/tools.ts`, `mod/guard.ts`, `mod/prs.ts`, `mod/io.ts` and `mod/store.ts` are deleted with their tests, and `docs/pane.md` with them. The view is to be redrawn next, like the app's trees, in Claude's own style.
- **Update 2026-11-29:** the view is redrawn as the app draws trees ([docs/reply.md](reply.md)): a line a row, its rails and dot a picture per row in the host's ink, its step a badge, its name, what it says quieter after a `·`, its code as chips; the text view is Claude's own code block, a diff tree drawn as a diff. Both apps draw it from the hook, its state in `$.state`: the desktop's `Client` is gone with its keys, since the desktop draws a Client's buttons as filled native buttons, leaves out its links and gives its pictures no ink. The plugin is 0.5.0.
- **Update 2026-11-29:** one link back to the app: on the desktop, each tree's **Review in treefy** runs the installed `treefy app --review` in the session's folder, which opens the app at the change `treefy review` reads there (the plugin 0.6.0, the CLI 0.4.0).
- **Update 2026-11-29:** after the owner's review in the real apps, the view is for reading: no search, no Open to 1 / 2 / 3 / All, no path above the tree, no card under a picked line, no Text, Tidy or Copy. A tree draws whole; only a node's number badge folds it, or its dot when it has none, and a press on a row's name marks it as where you read, one line a tree, in Claude's clay, for the session. Markers draw as pills in their hue with their number, and a tree with a `Legend:` line gets them as its only filters, named by the legend. A tree's name, the words after `tree` on its fence line, is its card's title, with **Review in treefy** beside it on the desktop; code references are quiet mono chips with a mark; trees in a row stand apart. The text view stays only for a tree too long to draw whole ([docs/reply.md](reply.md)). The plugin is 0.7.0.
- **Update 2026-11-30:** after the owner's second look: a press anywhere on a row marks it, a transparent button over the row's full width beneath the fold presses, so the name is plain words that keep their looks; the filters start with **All**, legend names show with a capital first letter, and a marker no line uses gets no filter; the title is underlined. Options join the format beside steps: `A.` to `H.` at the start of a node (FORMAT.md, `option` spans in the core), drawn as a square tinted in the letter's own hue in the plugin and the app, and the skill says to lay out a decision's options so, the person answering by letter, or to ask with the agent's own question tool where it has one ([docs/reply.md](reply.md)). The plugin is 0.8.0.
- **Update 2026-11-30:** the reading mark is gone, after the owner saw it in the desktop app: its press over the row drew its label, "Mark as where you read", across every row's words, and the owner didn't want the mark. A row is words, with no press and no pointer's tint; only a badge or a dot folds it. The landing's view of the plugin drops it too. The plugin is 0.8.1.

## 2026-11-29 — The app window

### ADR-045 · In the app window, the app's own menus and keys only

- **Context:** `treefy app` shows the app in a Chromium-family browser's `--app` window (ADR-043), which has no tabs or address bar but still opens the browser's context menu on a right-click anywhere and answers its shortcuts: Ctrl+P prints the page, Ctrl+S saves it, Ctrl+U shows its source, F12 opens the developer tools. In the window that reads as a web page, not an app. The same app also runs in a browser's tab, from its address by hand, and as the snapshot pages (`/try/<sample>`), where the browser's menu and keys are the visitor's own.
- **Decision:** treefy app tells the page it is in the app window only when it opens one: `showApp` puts `?app=1` on the opener page's address for a Chromium-family `--app` window (Edge's on Windows and the first Chromium-family app on a Mac too), never for the default browser's tab; the opener carries it on, and the app keeps it on its address, so a reload keeps it. A snapshot page never takes it. There, the app swallows the browser's context menu outside text fields (its own menus open as before, Shift with the right-click included) and the shortcuts a page can catch that break the app's feel: print, save, view source, open a file, history, downloads, bookmarks, clearing the browsing data, caret browsing, the menu bar, the browser's help and the developer tools' keys (`apps/local/app/lib/appwin.ts`). Zoom, reload, find in the page, text editing and the app's own keys stay. The dev server (`pnpm dev` in `apps/local`) keeps the developer tools' keys and the browser's menu. No package.
- **Consequences:** Chrome keeps the shortcuts it reserves for itself, which no page sees: Ctrl+N, Ctrl+Shift+N, Ctrl+T, Ctrl+Shift+T, Ctrl+W, Ctrl+Shift+W, Ctrl+Tab and Ctrl+Shift+Tab, Ctrl+PageUp and Ctrl+PageDown, F11, Alt+F4, and the developer tools from the window's own menu. A link to the app opened by hand, in any browser, behaves as a web page, which is what someone opening it there expects.

## 2026-11-30 — The app's keys and layers

### ADR-046 · A game's keymap, drawn one way; Esc and a click outside on the top layer alone

- **Context:** the app's keys mixed three habits: GitHub's and Gmail's `g` then a letter, vim's `j` and `k`, and letters by their initial (`x`, `c`, `r a`), drawn as bare letters in prose ("g and a"), with "Ctrl or ⌘" in the text. Many buttons had no key, and the ones that had said it in a native tooltip as a letter in brackets. Esc closed everything at once from one handler, and the tour closed first when Settings, opened during it, was on top.
- **Decision:** one keymap, laid out as a game's (`apps/local/app/lib/keys.ts`): the number row picks the views in the order the tabs show them; W and S, or ↑ and ↓, move through the list at hand (nodes, changes, steps, files, rows, flags); A and D, or ← and →, go out and in, back and on (a node's changes, the Wizard's steps, a folder); Q and E switch the tabs or panes within a view (Flows, Map and Flags; the files or the search; an atlas's shapes); Space does the main thing where you are (marks what was picked, checks the step, fits the atlas); Enter opens; Esc backs out. The rest sit around the left hand, where a game puts them: T the review session, as a game's chat key, F adds what you picked to it, R approves and Shift+R requests changes, P the settings (a game's pause), G the next change whose turn is yours, L the theme, M mutes the chime, Z and X the left and right panels, C the commits, V old beside new and Shift+V whitespace, Shift+W and Shift+S the flow before and after, B blame, Shift+F the files' filter, PgUp and PgDn a stack. ⌘K or /, ?, Alt+← and Alt+→, F12 and ⌘Z stay. Letters and digits match by where they sit (`KeyboardEvent.code`), so W A S D stay together on AZERTY or Dvorak; marks match what they type. No key fires while typing in a field; Space and Enter on a focused control stay the control's. Every key is drawn by one component, `Keys` (`apps/local/app/ui/bits.tsx`): caps, a chord's caps joined, a key's other keys after a quiet "or", as the OS labels them (⌘ ⌥ ⇧ on a Mac, Ctrl Alt Shift elsewhere); prose writes a key as `[[action]]`, so no key is ever a bare letter in a sentence. Every control with a key says it in a tooltip of the app's own, on glass, as the pointer rests or the keyboard focuses it (`Tip`, `tip`). What floats over the page is a layer, in the order it opened (`apps/local/app/lib/layers.ts`, `useLayer`): Esc closes the top one alone, and a click outside the top one closes it alone when it closes so; with none, Esc is the page's.
- **Update 2026-11-30:** Shift+Z folds the flow's tree in Review to a strip, the code taking its width, and back; kept in the browser.
- **Consequences:** `g` sequences, `r a` and `r n`, `j k n p x o c u y [ ]` are gone; the keys' dialog, the box's commands, the tour and the README say the new ones. A key is moved in one place and every drawing follows. Arrow keys and Space no longer scroll the Review and the Wizard, where they move and mark. A layer opened by code outside a component (a peek) is pushed by hand (`pushLayer`). Layers go on and off as they render (a layout effect), so Esc never meets one a frame late.

## 2026-11-30 — The landing, redesigned

### ADR-047 · The landing shows treefy at work, scales with the screen, and is built around a change read by its flows

- **Context:** the owner's look at the landing (2026-11-29): on a 2K screen at 100% the page read too small (140% felt right); it wanted much more translucency, backdrops, motion and pointer touches; the hero looked like a to-do or a tree viewer while treefy is a toolset; the video read low and should give way to the real components, played by a drawn pointer; the download should name its systems and offer a release and the source; Claude Code needed a section; the README's walk was blurry. Then three points to carry: agent output made short enough to read (trees, not walls of words), the questions a visitor asks, and the idea everything is built around: a change touches many places at once, and reads by the flows it changes, in the order the agent's tour gives, not as files A to Z. The review session is how you talk to your own agent, not an AI feature.
- **Decision:** every length on the site is in rem, the root `clamp(1rem, 0.4857rem + 0.5714vw, 1.6rem)`: 16px up to 1440px wide, so the app's pixel values hold there, 1.4 times at 2560px; hairlines stay 1px, sizes inside an SVG's viewBox keep its units, icons take their size as a class. Glass (`.glass`: a blurred, translucent surface with a lit edge and a light that follows the pointer) goes only where something shows through it; behind the page, three soft lights; behind the hero, a faint atlas of tree docs the pointer pushes aside, which settles and stops. Less transparency gives solid surfaces; less motion, a still page. The hero says what treefy does, installs it for Linux, macOS or Windows by their marks, and plays a stage below: Claude runs `treefy review` (the CLI's own words), its reply draws the change as the plugin draws trees, and Review in treefy brings the app forward, where a drawn cursor reviews the change. The app's window is the section's own review view (`ReviewView.astro`), drawn still; the cursor presses it through the same handlers a visitor's press reaches below (`review.ts`), and the visitor's own presses in the stage are swallowed. It plays only in view and with its tab shown, pauses on a button (WCAG 2.2.2), and holds one frame with less motion. The app's Preact components are not imported: its `Tree.tsx` reads the app's store and `Review.tsx` its whole runtime (the CLI's body, Shiki, the store), which would ship the app and its 8,600-line stylesheet to the page, so the site keeps drawing them with its mirrors (ADR-039). The sections, from the hero: the idea (one change A to Z, by flow, on the tour, moving between them), short answers (a wall of words beside its tree, each line lighting its words), who it's for, flows, review, the PR atlas, the review session as talking to your own agent, Claude Code (the plugin's view to fold, filter and mark, the skill, the install), the parts, the previews, three ways to get treefy (one line, a release, the source), the questions as a tree of disclosures, and free. The video is gone; the README's walk is recorded as the frames Chromium paints at twice the density and encoded at 1600 wide, 15 frames a second.
- **Consequences:** no media file on the landing; its scripts are the stage's (about 2 kB compressed) and a few small ones Astro inlines, all within the size budgets. The stage's sample is the review demo's: a change to `samples.ts` or the review messages shows in both. The site's tokens are rem now, the app's still px: the same values up to 1440px wide.

## 2026-11-30 — The app window's icon

### ADR-049 · The menu entry names the app window's Wayland app id; the window opens in the Default profile

- **Context:** on KDE Plasma (Wayland) the app window showed the generic Wayland icon in the taskbar, though `install.sh` installs `treefy.desktop` and its icon. Plasma finds a window's entry by its Wayland app id: an entry of that name, or one whose `StartupWMClass` is it. In a hidden KWin, Chrome gives an `--app` window the id `chrome-<host>_<path, each / a _>-<profile>`, from the page it opens: for treefy app's opener, `chrome-__home_<you>_.config_treefy_keys_8733.html-Default`. `--class` sets no id on Wayland for an app window, and the profile is the last one used unless named.
- **Decision:** `install.sh` writes `StartupWMClass=chrome-_<the opener's path, / as _>-Default` into the entry, the opener `${XDG_CONFIG_HOME:-$HOME/.config}/treefy/keys/8733.html`; `showApp` opens the window with `--profile-directory=Default` on Linux, so the id ends as the entry says. Checked in a hidden KWin, a temp `XDG_DATA_HOME`, with Plasma's task manager model: the window's task is `treefy`, its launcher `treefy.desktop`.
- **Consequences:** the id holds for Google Chrome, on the default port, with the opener where it is now; another Chromium-family browser names its windows after itself, so its window keeps the generic icon. Moving the opener page or the default port changes the id: both sides change together. The app window always opens in Chrome's Default profile, whichever one you used last; it needs nothing of that profile. An entry installed before has no class: installing again adds it.

# The Blueprint skin

```tree
The skin: tokens, a stylesheet of component classes, a React kit and one motion layer in packages/ui, so a product restyles by replacing the skin and touching no page (ADR-032)
├── 1. tokens → one JSON file of W3C design tokens is the source of truth; the blue print is the value, the white print an extension → packages/ui/src/tokens/tokens.json
│   ├── built → `pnpm --filter @orkide/ui tokens` writes the custom properties, the Tailwind theme, the typed tokens and the contrast table in the design doc → packages/ui/scripts/tokens.ts
│   ├── generated, never edited → the stylesheet of properties → packages/ui/src/styles/tokens.css
│   ├── and the typed copy → packages/ui/src/tokens/tokens.ts
│   └── the design doc → files, utilities, contrast, how to replace the skin → packages/ui/DESIGN_SYSTEM.md
├── 2. the stylesheet → `globals.css` imports Tailwind, the tokens, the page motion and the kit; the kit sits in `@layer components` so utilities win ← see [[docs/flows/pages]] → packages/ui/src/styles/globals.css
│   ├── the kit classes → the sheet frame, strip, buttons, switches, index, plates, the title block and the rest, shared by Astro markup and React → packages/ui/src/styles/kit.css
│   └── page-level motion → sheets slide out and in, back reverses; an opened row morphs into its sheet → packages/ui/src/styles/motion.css
├── 3. the React kit → Base UI's behaviour with the kit's classes, for islands and the admin ← see [[docs/flows/admin]] → packages/ui/components.md
│   ├── class merging → packages/ui/src/lib/utils.ts
│   ├── the parked shadcn set → components that nothing imports yet, kept untouched and ignored by Knip → packages/ui/components.json
│   └── the web app's shadcn aliases → apps/web/components.json
├── 4. motion → at rest every drawing is complete; motion only draws it, and only when allowed
│   ├── allowed → not when the visitor switched it off (`html.calm`) nor when the system asks for less → apps/web/src/shared/motion/motion.ts#motionAllowed
│   ├── the loop → one animation loop for everything that moves each frame, running only while something is registered and the tab is visible → apps/web/src/shared/motion/frame.ts#onFrame
│   ├── the site layer → rules and bubbles draw as sections arrive, plates are plotted, numbers count up, buttons lean toward the pointer, fine pointers get a CAD cursor → apps/web/src/shared/motion/blueprint.ts
│   ├── revision cloud → the scalloped outline around the newest entry → apps/web/src/shared/motion/cloud.ts
│   ├── values → easings, durations, staggers and springs for scripts → packages/ui/src/motion/motion.ts
│   └── presets → one typed object per effect → packages/ui/src/effects/axo.ts
├── 5. two prints → blue by default, also without JavaScript; white is the visitor's choice, stored in the browser so the cached HTML is the same for everyone
│   ├── before first paint → a hashed inline script applies the print and the motion choice, directs page changes and marks the first page of a visit → apps/web/src/shared/theme/theme-script.ts#themeScript
│   ├── where the script is inlined → apps/web/src/shared/theme/ThemeScript.astro
│   ├── the print switch → a double-throw switch whose blade points at the print in use; a lamp sweeps across the sheet → apps/web/src/shared/theme/ThemeSwitch.astro
│   ├── its storage → apps/web/src/shared/theme/theme.ts#storeWhite
│   ├── the motion switch → pressed means reduced; hidden for visitors whose system already asks for less → apps/web/src/shared/motion/MotionSwitch.astro
│   └── its storage → apps/web/src/shared/motion/motion.ts#storeCalm
├── 6. the cover drawing → the stack as an exploded isometric, pure geometry shared by the server and the browser ← see [[docs/flows/site-content]] → apps/web/src/modules/home/axo.ts#draw
│   ├── alive → it turns when dragged, and with motion spreads its layers on scroll and sends a request down the stack → apps/web/src/modules/home/axo-motion.ts
│   └── the readings → how long this page load took to reach each stage → apps/web/src/modules/home/stack.ts
└── 7. emails → they copy the white print's colours, as email clients take no custom properties ← see [[docs/flows/jobs]] → packages/email/src/layout.tsx
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/motion/motion.ts`
- `apps/web/src/shared/motion/frame.ts`
- `apps/web/src/shared/theme/theme-script.ts`
- `apps/web/src/shared/theme/theme.ts`
- `apps/web/src/modules/home/axo.ts`

## tokens

The skin is three fonts (Archivo with its width axis, Chivo Mono, Shantell Sans for redline notes), the colours of two prints, type and motion scales, and shadows. Utilities such as `bg-paper`, `text-ink-2`, `font-display` and `ease-spring` come from the theme blocks.

## the React kit

| Kit component | Classes |
| --- | --- |
| `packages/ui/src/kit/button.tsx` | `o-btn` |
| `packages/ui/src/kit/toggle.tsx`, `packages/ui/src/kit/toggle-group.tsx` | `o-tabs`, `o-tab` |
| `packages/ui/src/kit/switch.tsx`, `packages/ui/src/kit/checkbox.tsx` | `o-toggle`, `o-check` |
| `packages/ui/src/kit/input.tsx`, `packages/ui/src/kit/textarea.tsx`, `packages/ui/src/kit/label.tsx` | `o-input`, `o-label` |
| `packages/ui/src/kit/badge.tsx`, `packages/ui/src/kit/avatar.tsx`, `packages/ui/src/kit/skeleton.tsx` | `o-badge`, `o-avatar`, `o-skeleton` |
| `packages/ui/src/kit/table.tsx`, `packages/ui/src/kit/tabs.tsx` | `o-table`, `o-tabs` |
| `packages/ui/src/kit/dialog.tsx`, `packages/ui/src/kit/alert-dialog.tsx`, `packages/ui/src/kit/sheet.tsx` | `o-card`, `o-backdrop` |
| `packages/ui/src/kit/dropdown-menu.tsx` | `o-popup`, `o-item` |
| `packages/ui/src/kit/sonner.tsx` | `o-toaster` |

The kit's declaration for the sonner stylesheet is `packages/ui/src/css.d.ts`. The sonner patch (`patches/sonner.patch`) ships its styles as a file instead of a runtime `<style>`, which the hashed CSP would block ([[docs/flows/workspace]]).

## the parked shadcn set

Untouched components with their tokens aliased onto the skin in `globals.css`; whatever stays unused is ignored by Knip, not deleted.

- `packages/ui/src/shadcn/alert-dialog.tsx`
- `packages/ui/src/shadcn/avatar.tsx`
- `packages/ui/src/shadcn/badge.tsx`
- `packages/ui/src/shadcn/button.tsx`
- `packages/ui/src/shadcn/card.tsx`
- `packages/ui/src/shadcn/checkbox.tsx`
- `packages/ui/src/shadcn/dialog.tsx`
- `packages/ui/src/shadcn/dropdown-menu.tsx`
- `packages/ui/src/shadcn/field.tsx`
- `packages/ui/src/shadcn/input.tsx`
- `packages/ui/src/shadcn/label.tsx`
- `packages/ui/src/shadcn/select.tsx`
- `packages/ui/src/shadcn/separator.tsx`
- `packages/ui/src/shadcn/sheet.tsx`
- `packages/ui/src/shadcn/skeleton.tsx`
- `packages/ui/src/shadcn/sonner.tsx`
- `packages/ui/src/shadcn/switch.tsx`
- `packages/ui/src/shadcn/table.tsx`
- `packages/ui/src/shadcn/tabs.tsx`
- `packages/ui/src/shadcn/textarea.tsx`
- `packages/ui/src/shadcn/toggle-group.tsx`
- `packages/ui/src/shadcn/toggle.tsx`
- `packages/ui/src/shadcn/tooltip.tsx`

## motion

The visitor's motion choice lives in `localStorage` (`orkide-motion`), the print in `orkide-theme`. The pointer-driven effects are `packages/ui/src/effects/cad.ts` (the CAD cursor with its object snap), `packages/ui/src/effects/magnet.ts` (buttons leaning toward the pointer) and `packages/ui/src/effects/plot.ts` (the admin's plot). New motion checks `motionAllowed()`.

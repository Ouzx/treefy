# The Blueprint skin

```tree
The skin: tokens, a stylesheet of component classes, a React kit and one motion layer in packages/ui, so a product restyles by replacing the skin and touching no page (ADR-032); the dashboard keeps it
├── 1. Tokens → one JSON file of W3C design tokens is the source of truth; the blue print is the value, the white print an extension → packages/ui/src/tokens/tokens.json
│   ├── Built → `pnpm --filter @orkide/ui tokens` writes the custom properties, the Tailwind theme, the typed tokens and the contrast table in the design doc → packages/ui/scripts/tokens.ts
│   ├── Generated, never edited → the stylesheet of properties → packages/ui/src/styles/tokens.css
│   ├── And the typed copy → packages/ui/src/tokens/tokens.ts
│   └── The design doc → files, utilities, contrast, how to replace the skin → packages/ui/DESIGN_SYSTEM.md
├── 2. The stylesheet → `globals.css` imports Tailwind, the tokens, the page motion and the kit; the kit sits in `@layer components` so utilities win → packages/ui/src/styles/globals.css
│   ├── The kit classes → the sheet frame, strip, buttons, switches, index, plates, the title block and the rest, shared by Astro markup and React → packages/ui/src/styles/kit.css
│   └── Page-level motion → sheets slide out and in, back reverses; an opened row morphs into its sheet → packages/ui/src/styles/motion.css
├── 3. The React kit → Base UI's behaviour with the kit's classes, for islands and the admin ← see [[docs/flows/admin]] → packages/ui/components.md
│   ├── Class merging → packages/ui/src/lib/utils.ts
│   ├── The parked shadcn set → components that nothing imports yet, kept untouched and ignored by Knip → packages/ui/components.json
│   └── The web app's shadcn aliases → apps/web/components.json
├── 4. Motion → values and presets for scripts
│   ├── Values → easings, durations, staggers and springs for scripts → packages/ui/src/motion/motion.ts
│   └── Presets → one typed object per effect → packages/ui/src/effects/axo.ts
└── 5. Emails → they copy the white print's colours, as email clients take no custom properties ← see [[docs/flows/jobs]] → packages/email/src/layout.tsx
```

Whole files, for a change outside the symbols the nodes name:


## Tokens

The skin is three fonts (Archivo with its width axis, Chivo Mono, Shantell Sans for redline notes), the colours of two prints, type and motion scales, and shadows. Utilities such as `bg-paper`, `text-ink-2`, `font-display` and `ease-spring` come from the theme blocks.

## The React kit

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

## The parked shadcn set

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

## Motion

The pointer-driven effects are `packages/ui/src/effects/cad.ts` (the CAD cursor with its object snap), `packages/ui/src/effects/magnet.ts` (buttons leaning toward the pointer) and `packages/ui/src/effects/plot.ts` (the admin's plot).

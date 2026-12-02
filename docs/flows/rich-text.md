# A document's body

```tree
Rich text: a Tiptap document is the one source of truth, and everything readers see is derived from it by one extension set (the dashboard has no editor, ADR-040) (packages/content)
├── 1. The shape → a ProseMirror document, checked on the wire for the types it may hold and for safe links → packages/db/src/rich-text.ts#richTextDocumentSchema
│   ├── Recursion → one lazy node reference, so the OpenAPI generator can name it instead of expanding it forever → packages/db/src/rich-text.ts#richTextNodeReference
│   └── Links → `http`, `https`, `mailto` or a relative URL; `javascript:` and `data:` are rejected → packages/validators/src/common.ts#safeRichTextDocumentSchema
├── 2. The extensions → StarterKit plus an image node backed by the media library, shared by any editor and every renderer → packages/content/src/extensions.ts#contentExtensions
│   ├── Why one set → editing with one and rendering with another would silently drop content
│   ├── Links → the editor and the validators apply the same rule → packages/content/src/extensions.ts#isSafeHref
│   └── Images → a media id, intrinsic size and alt, so a render can pick variants and avoid layout shift → packages/content/src/extensions.ts#MediaImage
├── 3. Rendered on save → HTML, Markdown and a reading time, pure and DOM-free ← see [[docs/flows/publishing]] → packages/content/src/render.ts#renderDocument
│   ├── Reading time → words per 220 per minute, rounded up, never below one → packages/content/src/render.ts#readingTime
│   ├── Code blocks → highlighted on the server as `hljs-*` classes, so no highlighter reaches the browser; an unknown language is a plain block (Orkide's ADR-038) → packages/content/src/highlight.ts#renderCodeBlock
│   └── Re-rendered → when the renderer changes, stored bodies are derived again by a script → apps/api/scripts/rerender-documents.ts
└── 4. Slugs → a title becomes a URL slug, transliterating Turkish and other accented letters → packages/content/src/slug.ts#slugify
    ├── The rule → lowercase ASCII, digits and single dashes, at most 96 characters → packages/content/src/slug.ts#SLUG_PATTERN
    └── Used by → the validators, and the admin's forms while a title is typed ← see [[docs/flows/types-contract]]
```

Whole files, for a change outside the symbols the nodes name:

- `packages/db/src/rich-text.ts`
- `packages/validators/src/common.ts`
- `packages/content/src/extensions.ts`
- `packages/content/src/render.ts`
- `packages/content/src/highlight.ts`
- `packages/content/src/slug.ts`

## The shape

Content is stored as JSON (`content`), with `html` and `markdown` derived columns beside it ([[docs/flows/database]]). The wire schema accepts any node shape; the renderer knows the editor's node and mark types and throws on anything else, which the API turns into a 422.

## Rendered on save

`renderDocument` is platform-agnostic, so it runs in Workers, Node and browsers.

## Code blocks

highlight.js with only the bundled grammars (TypeScript, JavaScript, JSON, Bash, CSS, HTML, SQL, Rust, Python, YAML, TOML, diff and Markdown, with their aliases). treefy's site renders no post or project, so nothing shows the classes; the API derives them all the same, as Orkide does.

## Re-rendered

`pnpm --filter @orkide/api db:rerender --local` (or `--remote`) re-renders every post and project translation from its JSON and writes only the rows whose output changed and that were not saved again since it read them (`updated_at` unchanged). treefy shows none of them, so it has nothing to re-render today.

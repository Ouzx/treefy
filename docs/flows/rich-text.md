# A document's body

```tree
Rich text: a Tiptap document is the one source of truth, and everything readers see is derived from it by the same extension set the editor uses (packages/content)
├── 1. the shape → a ProseMirror document, checked on the wire for the types it may hold and for safe links → packages/db/src/rich-text.ts#richTextDocumentSchema
│   ├── recursion → one lazy node reference, so the OpenAPI generator can name it instead of expanding it forever → packages/db/src/rich-text.ts#richTextNodeReference
│   └── links → `http`, `https`, `mailto` or a relative URL; `javascript:` and `data:` are rejected → packages/validators/src/common.ts#safeRichTextDocumentSchema
├── 2. the extensions → StarterKit plus an image node backed by the media library, shared by the editor and every renderer → packages/content/src/extensions.ts#contentExtensions
│   ├── why one set → editing with one and rendering with another would silently drop content
│   ├── links → the editor and the validators apply the same rule → packages/content/src/extensions.ts#isSafeHref
│   └── images → a media id, intrinsic size and alt, so a render can pick variants and avoid layout shift → packages/content/src/extensions.ts#MediaImage
├── 3. edited → the admin's editor, a toolbar over the same extensions, with images chosen from the media library ← see [[docs/flows/admin]] → apps/web/src/modules/admin/editor/rich-text-editor.tsx
├── 4. rendered on save → HTML, Markdown and a reading time, pure and DOM-free ← see [[docs/flows/publishing]] → packages/content/src/render.ts#renderDocument
│   └── reading time → words per 220 per minute, rounded up, never below one → packages/content/src/render.ts#readingTime
└── 5. slugs → a title becomes a URL slug, transliterating Turkish and other accented letters → packages/content/src/slug.ts#slugify
    ├── the rule → lowercase ASCII, digits and single dashes, at most 96 characters → packages/content/src/slug.ts#SLUG_PATTERN
    └── used by → the validators, and the admin's forms while a title is typed ← see [[docs/flows/types-contract]]
```

Whole files, for a change outside the symbols the nodes name:

- `packages/db/src/rich-text.ts`
- `packages/validators/src/common.ts`
- `packages/content/src/extensions.ts`
- `packages/content/src/render.ts`
- `packages/content/src/slug.ts`

## the shape

Content is stored as JSON (`content`), with `html` and `markdown` derived columns beside it ([[docs/flows/database]]). The wire schema accepts any node shape; the renderer knows the editor's node and mark types and throws on anything else, which the API turns into a 422.

## rendered on save

`renderDocument` is platform-agnostic, so it runs in Workers, Node and browsers. The Markdown also feeds the `.md` alternate of every document page and `llms-full.txt` ([[docs/flows/seo-discovery]]).

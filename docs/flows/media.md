# Media upload and serving

```tree
Legend: ① must read
Media: an admin uploads a file (through the API; treefy's dashboard has no media screen, ADR-040), the API verifies the bytes and stores it by content, and every reader gets a resized, metadata-free variant
├── 1. ① Guarded → `upload` permission, the strict rate limit, then the file middleware ← see [[docs/flows/api-request]] → apps/api/src/modules/media/media.routes.ts#mediaRoutes
├── 2. ① Verified → before any handler runs; the declared type is ignored, the bytes decide → apps/api/src/core/middleware/upload.ts#uploadedFile
│   ├── Size → the byte ceiling is enforced on the raw body before buffering, and on the file
│   ├── Type → sniffed from the magic bytes against an allow-list: no SVG, HTML, executables or archives → packages/validators/src/limits.ts#ALLOWED_MEDIA_TYPES
│   └── Digest → the SHA-256 that names the object and finds duplicates
├── 3. ① Stored → the same bytes resolve to the existing item, so storage never duplicates → apps/api/src/modules/media/media.service.ts#upload
│   ├── Object → R2 key `media/<sha256>.<extension>`, immutable cache headers
│   ├── Image → an image over 20 MB is refused; the rest get dimensions and a 16 px WebP placeholder, computed once → apps/api/src/modules/media/media.service.ts#describeImage
│   ├── Row → the item and its per-language alt text and captions in one batch → apps/api/src/modules/media/media.repository.ts#create
│   └── Created or found → 201 for new bytes, 200 for bytes already stored
├── 4. Served → `GET /api/media/{sha256}.{ext}`; the name alone says whether it is an image → apps/api/src/modules/media/media.service.ts#serve
│   ├── An image → never the original: the width snaps up to the next allowed one, the format is the best the client accepts, metadata is stripped → apps/api/src/modules/media/media.service.ts#serveImage
│   │   ├── Variants → each (image, width, format) is transformed once and kept in R2
│   │   └── Revalidation → the ETag is known up front, so a 304 touches neither R2 nor the Images binding
│   └── Any other file → streamed with Range and conditional requests → apps/api/src/modules/media/media.service.ts#serveFile
├── 5. Edited → alt text and captions per language; documents embed them, so posts and projects are purged → apps/api/src/modules/media/media.service.ts#updateTranslations
└── 6. Deleted → the row first, so the item disappears at once, then the object and its variants, then every cached copy; a file served `immutable` would otherwise stay → apps/api/src/modules/media/media.service.ts#remove
      the file's own path is purged because it carries no tag ← see [[docs/flows/http-cache]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/media/media.routes.ts`
- `apps/api/src/core/middleware/upload.ts`
- `packages/validators/src/limits.ts`
- `apps/api/src/modules/media/media.service.ts`
- `apps/api/src/modules/media/media.repository.ts`

## Verified

| Check | Result |
| --- | --- |
| No file in the `file` field | 400 `bad_request` |
| Empty or over `MAX_UPLOAD_BYTES` (25 MB) | 413 `payload_too_large` |
| Bytes of a type outside the allow-list | 415 `unsupported_media_type` |

The original name is kept for display only, never used to build a storage key.

## Stored

The allowed types are PDF, AVIF, GIF, JPEG, PNG, WebP, MP4 and WebM. Images the Images binding can decode (all but PDF and video) go through variants; GIFs keep their animation.

## Served

`IMAGE_WIDTHS` (320 to 2560) bounds the number of billable transformations. A request without `w` gets 1280.

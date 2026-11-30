# Media upload and serving

```tree
Media: an admin uploads a file (through the API; treefy's dashboard has no media screen, ADR-040), the API verifies the bytes and stores it by content, and every reader gets a resized, metadata-free variant
├── 1. guarded → `upload` permission, the strict rate limit, then the file middleware ← see [[docs/flows/api-request]] → apps/api/src/modules/media/media.routes.ts#mediaRoutes
├── 2. verified → before any handler runs; the declared type is ignored, the bytes decide → apps/api/src/core/middleware/upload.ts#uploadedFile
│   ├── size → the byte ceiling is enforced on the raw body before buffering, and on the file
│   ├── type → sniffed from the magic bytes against an allow-list: no SVG, HTML, executables or archives → packages/validators/src/limits.ts#ALLOWED_MEDIA_TYPES
│   └── digest → the SHA-256 that names the object and finds duplicates
├── 3. stored → the same bytes resolve to the existing item, so storage never duplicates → apps/api/src/modules/media/media.service.ts#upload
│   ├── object → R2 key `media/<sha256>.<extension>`, immutable cache headers
│   ├── image → an image over 20 MB is refused; the rest get dimensions and a 16 px WebP placeholder, computed once → apps/api/src/modules/media/media.service.ts#describeImage
│   ├── row → the item and its per-language alt text and captions in one batch → apps/api/src/modules/media/media.repository.ts#create
│   └── created or found → 201 for new bytes, 200 for bytes already stored
├── 4. served → `GET /api/media/{sha256}.{ext}`; the name alone says whether it is an image → apps/api/src/modules/media/media.service.ts#serve
│   ├── an image → never the original: the width snaps up to the next allowed one, the format is the best the client accepts, metadata is stripped → apps/api/src/modules/media/media.service.ts#serveImage
│   │   ├── variants → each (image, width, format) is transformed once and kept in R2
│   │   └── revalidation → the ETag is known up front, so a 304 touches neither R2 nor the Images binding
│   └── any other file → streamed with Range and conditional requests → apps/api/src/modules/media/media.service.ts#serveFile
├── 5. edited → alt text and captions per language; documents embed them, so posts and projects are purged → apps/api/src/modules/media/media.service.ts#updateTranslations
└── 6. deleted → the row first, so the item disappears at once, then the object and its variants, then every cached copy; a file served `immutable` would otherwise stay → apps/api/src/modules/media/media.service.ts#remove
      the file's own path is purged because it carries no tag ← see [[docs/flows/http-cache]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/modules/media/media.routes.ts`
- `apps/api/src/core/middleware/upload.ts`
- `packages/validators/src/limits.ts`
- `apps/api/src/modules/media/media.service.ts`
- `apps/api/src/modules/media/media.repository.ts`

## verified

| Check | Result |
| --- | --- |
| No file in the `file` field | 400 `bad_request` |
| Empty or over `MAX_UPLOAD_BYTES` (25 MB) | 413 `payload_too_large` |
| Bytes of a type outside the allow-list | 415 `unsupported_media_type` |

The original name is kept for display only, never used to build a storage key.

## stored

The allowed types are PDF, AVIF, GIF, JPEG, PNG, WebP, MP4 and WebM. Images the Images binding can decode (all but PDF and video) go through variants; GIFs keep their animation.

## served

`IMAGE_WIDTHS` (320 to 2560) bounds the number of billable transformations. A request without `w` gets 1280.

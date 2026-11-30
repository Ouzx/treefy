# Media upload and serving

```tree
Media: an admin uploads a file, the API verifies the bytes and stores it by content, and every reader gets a resized, metadata-free variant
├── 1. uploaded → the admin's library takes a file and posts it as multipart ← see [[docs/flows/admin]]
│   ├── the call → plain `fetch`, as the typed client does not model multipart; a failure carries the problem's title → apps/web/src/modules/admin/media/upload.ts#uploadMedia
│   ├── the library → a grid with search, upload, alt text and captions per language, delete → apps/web/src/modules/admin/media/media-page.tsx#MediaGrid
│   └── a picker → the same grid as a dialog that answers with the chosen item, for covers and editor images → apps/web/src/modules/admin/media/media-picker.tsx#useMediaPicker
├── 2. guarded → `upload` permission, the strict rate limit, then the file middleware ← see [[docs/flows/api-request]] → apps/api/src/modules/media/media.routes.ts#mediaRoutes
├── 3. verified → before any handler runs; the declared type is ignored, the bytes decide → apps/api/src/core/middleware/upload.ts#uploadedFile
│   ├── size → the byte ceiling is enforced on the raw body before buffering, and on the file
│   ├── type → sniffed from the magic bytes against an allow-list: no SVG, HTML, executables or archives → packages/validators/src/limits.ts#ALLOWED_MEDIA_TYPES
│   └── digest → the SHA-256 that names the object and finds duplicates
├── 4. stored → the same bytes resolve to the existing item, so storage never duplicates → apps/api/src/modules/media/media.service.ts#upload
│   ├── object → R2 key `media/<sha256>.<extension>`, immutable cache headers
│   ├── image → an image over 20 MB is refused; the rest get dimensions and a 16 px WebP placeholder, computed once → apps/api/src/modules/media/media.service.ts#describeImage
│   ├── row → the item and its per-language alt text and captions in one batch → apps/api/src/modules/media/media.repository.ts#create
│   └── created or found → 201 for new bytes, 200 for bytes already stored
├── 5. served → `GET /api/media/{sha256}.{ext}`; the name alone says whether it is an image → apps/api/src/modules/media/media.service.ts#serve
│   ├── an image → never the original: the width snaps up to the next allowed one, the format is the best the client accepts, metadata is stripped → apps/api/src/modules/media/media.service.ts#serveImage
│   │   ├── variants → each (image, width, format) is transformed once and kept in R2
│   │   └── revalidation → the ETag is known up front, so a 304 touches neither R2 nor the Images binding
│   └── any other file → streamed with Range and conditional requests → apps/api/src/modules/media/media.service.ts#serveFile
├── 6. shown → an `img` with a `srcset` of the allowed widths, a blurred placeholder under it, or a video with controls → apps/web/src/shared/media/MediaImage.astro
├── 7. edited → alt text and captions per language; documents embed them, so posts and projects are purged → apps/api/src/modules/media/media.service.ts#updateTranslations
└── 8. deleted → the row first, so the item disappears at once, then the object and its variants, then every cached copy; a file served `immutable` would otherwise stay → apps/api/src/modules/media/media.service.ts#remove
      the file's own path is purged because it carries no tag ← see [[docs/flows/http-cache]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/modules/admin/media/upload.ts`
- `apps/web/src/modules/admin/media/media-page.tsx`
- `apps/web/src/modules/admin/media/media-picker.tsx`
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

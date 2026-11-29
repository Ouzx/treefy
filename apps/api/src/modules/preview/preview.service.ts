import { z } from "@hono/zod-openapi";
import { cache, env } from "cloudflare:workers";

import { purge } from "../../core/cache.ts";
import { ApiError } from "../../core/errors.ts";

/** Where a sample's snapshot lives in the media bucket: `previews/<sample>.html`, outside `media/`, which `/api/media` serves. */
export const PREFIX = "previews/";

const digest = async (text: string) =>
  `'sha256-${new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  ).toBase64()}'`;

/** Where the web app's page gets Geist and Geist Mono (`apps/local/app/index.html`): the one other place a snapshot reads from. */
const GOOGLE_FONTS = {
  css: "https://fonts.googleapis.com",
  files: "https://fonts.gstatic.com",
} as const;

/** A directive's sources: each hash once, or none at all. */
const sources = (list: { hash: string }[]) =>
  list.length
    ? [...new Set(list.map((each) => each.hash))].join(" ")
    : "'none'";

/**
 * The policy a snapshot page runs under: its own inline scripts and stylesheets by hash, the app's fonts and its style
 * attributes, and nothing else (no other script or request, no frame around it). A snapshot inlines everything (`apps/local/snapshot.ts`), escaping `</script` and
 * `</style` inside them, so each tag ends where the first closing tag after it is. The parser reads CRLF as LF before hashing.
 */
export const policy = async (html: string): Promise<string> => {
  // Each tag is found by its opening, then its closing, as two plain scans: one lazy regex over a body of tens of megabytes (a big
  // repo's snapshot) overflows the regex engine's stack as soon as the body holds a surrogate pair.
  const opening = /<(?<tag>script|style)\b[^>]*>/giu;
  const tags: { body: string; tag: string }[] = [];
  for (let found = opening.exec(html); found; found = opening.exec(html)) {
    const tag = (found.groups?.tag ?? "").toLowerCase();
    const closing = new RegExp(`</${tag}>`, "giu");
    closing.lastIndex = opening.lastIndex;
    const end = closing.exec(html);
    if (!end) {
      break;
    }
    tags.push({ body: html.slice(opening.lastIndex, end.index), tag });
    opening.lastIndex = closing.lastIndex;
  }
  const hashes = await Promise.all(
    tags.map(async ({ body, tag }) => ({
      hash: await digest(body.replaceAll(/\r\n?/gu, "\n")),
      style: tag === "style",
    }))
  );
  return [
    "default-src 'none'",
    `script-src ${sources(hashes.filter((each) => !each.style))}`,
    `style-src ${sources(hashes.filter((each) => each.style))} ${GOOGLE_FONTS.css}`,
    // The app draws positions and sizes as style attributes (Preact writes them as markup); an attribute runs no script.
    "style-src-attr 'unsafe-inline'",
    "img-src data: blob:",
    `font-src data: ${GOOGLE_FONTS.files}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
};

/** A sample's snapshot page and its policy, or `not_found` for a sample never uploaded. */
export const page = async (sample: string) => {
  const object = await env.MEDIA.get(`${PREFIX}${sample}.html`);
  if (!object) {
    throw new ApiError("not_found");
  }
  const html = await object.text();
  return { csp: await policy(html), html };
};

/** An R2 event notification, as the bucket sends it to the jobs queue for an object under `previews/`. */
const uploadSchema = z.object({
  action: z.string(),
  bucket: z.string(),
  object: z.object({ key: z.string().startsWith(PREFIX) }),
});

/** Whether a queue message is the bucket telling of a snapshot uploaded or deleted. */
export const isUpload = (body: unknown) => uploadSchema.safeParse(body).success;

/**
 * A snapshot changed: every cached preview page goes, so the next visit reads the new one. A queue consumer purges through its
 * own context's cache; whether there was one to purge (none locally) is returned for the log.
 */
export const onUpload = async (ctx: ExecutionContext) => {
  const own = (ctx as Partial<{ cache: typeof cache }>).cache;
  if (typeof own?.purge === "function") {
    const result = await own.purge({ tags: ["previews"] });
    if (!result.success) {
      throw new Error("Cache purge failed for previews", {
        cause: result.errors,
      });
    }
    return "context";
  }
  await purge("previews");
  return typeof cache?.purge === "function" ? "module" : "none";
};

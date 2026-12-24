import { createHash } from "node:crypto";

export const fail = (status: number, error: string) =>
  Response.json({ error }, { status });

/**
 * An image's bytes under its own type, never sniffed as another, and a policy that runs nothing, so an SVG's script never runs, even
 * opened on its own.
 */
export const imageSent = (bytes: Uint8Array, type: string) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": type,
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "cache-control": "no-store",
    },
  });

/** A short name for some text, or its bytes, as a tag or a folder's name. */
export const hashOf = (text: string | Uint8Array) =>
  createHash("sha256").update(text).digest("base64url").slice(0, 16);
export const message = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

/** A PR as notes and links name one: pr:<number>, or a branch with none, branch:<name>; with its repo's path in a workspace (packages/core/src/pr-id.ts). */
export const PR =
  /^(pr:([^:\n]{1,250}:)?\d{1,9}|branch:([^:\n]{1,250}:)?\S{1,250})$/;

export const ISO =
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;

/** A request as a route reads it: the request, its URL, and each parameter of its query, "" when it has none. */
export interface Ask {
  req: Request;
  url: URL;
  q: (key: string) => string;
}

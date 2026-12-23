import { createHash } from "node:crypto";

export const fail = (status: number, error: string) =>
  Response.json({ error }, { status });

/** A short name for some text, as a tag or a folder's name. */
export const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("base64url").slice(0, 16);
export const message = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

/** A PR as notes and links name one: pr:<number>, or a branch with none, branch:<name>; with its repo's path in a workspace (app/shared/pr-id.ts). */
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

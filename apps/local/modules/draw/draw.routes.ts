import { treesIn } from "@treefy/core";

import { fail, hashOf } from "../../shared/http";
import type { Ask } from "../../shared/http";
import type { Served } from "../repos/repo";

/** A tree handed over to draw on a page of its own, kept for the run, and given back. */
export async function drawRoutes(
  { req, url, q }: Ask,
  { drawn }: Served
): Promise<Response | undefined> {
  switch (`${req.method} ${url.pathname}`) {
    case "POST /api/draw": {
      const { text } = ((await req.json().catch(() => undefined)) ??
        {}) as Record<string, unknown>;
      if (typeof text === "string" && text.length > 1024 * 1024) {
        return fail(413, "a tree of at most 1 MB");
      }
      if (typeof text !== "string" || !treesIn(text).length) {
        return fail(400, 'a text that holds a tree, as {"text": "…"}');
      }
      const id = hashOf(text);
      drawn.delete(id);
      drawn.set(id, text);
      for (const old of drawn.keys()) {
        if (drawn.size <= 50) {
          break;
        }
        drawn.delete(old);
      }
      return Response.json({ id });
    }
    case "GET /api/draw": {
      const text = drawn.get(q("id"));
      return text === undefined
        ? fail(
            404,
            `no tree ${q("id")}: treefy keeps a tree only while it runs`
          )
        : Response.json({ text });
    }
  }
  return undefined;
}

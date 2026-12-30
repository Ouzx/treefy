import { fail } from "../../shared/http";
import type { Ask } from "../../shared/http";
import type { Served } from "../repos/repo";

/** The app's run: its version, its end, its window shown at a project and a route, and a web page shown in your browser. */
export async function appRoutes(
  { req, url }: Ask,
  { version, started, end, repos, open, visit, front }: Served
): Promise<Response | undefined> {
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/version": {
      // And the repo it started with, which the page offers no disconnect for
      return Response.json({ version, started });
    }
    case "POST /api/front": {
      // A page that came in front or left it, by the name it gave itself: several windows, and the last word of each
      const { page, front: on } = ((await req.json().catch(() => undefined)) ??
        {}) as Record<string, unknown>;
      if (
        typeof page !== "string" ||
        !/^[\w-]{1,40}$/.test(page) ||
        typeof on !== "boolean"
      ) {
        return fail(400, 'a page says {"page", "front"}');
      }
      front(page, on);
      return new Response(null, { status: 204 });
    }
    case "POST /api/quit": {
      // It answers, then ends
      setTimeout(end, 0);
      return new Response(null, { status: 204 });
    }
    case "POST /api/open": {
      const { project: wanted, route } = ((await req
        .json()
        .catch(() => undefined)) ?? {}) as Record<string, unknown>;
      if (
        wanted !== undefined &&
        (typeof wanted !== "string" || !repos.has(wanted))
      ) {
        return fail(404, `no project ${String(wanted)}`);
      }
      // A route as the app writes one in its address (app/store.ts#toHash): a view, then its query
      if (
        route !== undefined &&
        (typeof route !== "string" || !/^\w+(\?[^\s#]*)?$/.test(route))
      ) {
        return fail(400, "a route is a view and its query, as review?entry=…");
      }
      open(wanted as string | undefined, route as string | undefined);
      return new Response(null, { status: 204 });
    }
    case "POST /api/visit": {
      // A web page alone, by its whole address: the system would open a file or start a program by another
      const { url: to } = ((await req.json().catch(() => undefined)) ??
        {}) as Record<string, unknown>;
      const page = typeof to === "string" ? URL.parse(to) : null;
      if (!page || !/^https?:$/.test(page.protocol)) {
        return fail(400, 'a web page is {"url": "https://…"}');
      }
      return (await visit(page.href))
        ? new Response(null, { status: 204 })
        : fail(502, "the system opened no browser");
    }
  }
  return undefined;
}

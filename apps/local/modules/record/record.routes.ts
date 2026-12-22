import { fail } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { dropRecorded, isUsed, record, recorded, setRecorded } from "./record";

/** How you use treefy, recorded while you ask for it (ADR-138): whether it is, turned on or off, written to, and deleted. */
export async function recordRoutes({
  req,
  url,
}: Ask): Promise<Response | undefined> {
  if (url.pathname !== "/api/record") {
    return undefined;
  }
  const body: unknown =
    req.method === "GET" ? undefined : await req.json().catch(() => undefined);
  switch (req.method) {
    case "GET": {
      return Response.json(recorded());
    }
    case "PUT": {
      const on = (body as { on?: unknown } | undefined)?.on;
      return typeof on === "boolean"
        ? Response.json(setRecorded(on))
        : fail(400, 'send {"on": true or false}');
    }
    case "POST": {
      if (!recorded().on) {
        return fail(409, "treefy doesn't record: turn it on in the settings");
      }
      if (!Array.isArray(body) || body.length > 500 || !body.every(isUsed)) {
        return fail(400, "a list of at most 500 events, each of a known shape");
      }
      record(body);
      return new Response(null, { status: 204 });
    }
    case "DELETE": {
      dropRecorded();
      return new Response(null, { status: 204 });
    }
  }
  return undefined;
}

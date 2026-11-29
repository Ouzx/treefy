import { createRoute, z } from "@hono/zod-openapi";
import {
  downloadParamsSchema,
  installParamsSchema,
  statsEventsSchema,
  statsOverviewSchema,
  statsRangeQuerySchema,
  trackEventSchema,
  webVitalNames,
} from "@orkide/validators/stats";

import { ApiError } from "../../core/errors.ts";
import { createRouter } from "../../core/factory.ts";
import { requirePermission } from "../../core/middleware/auth.ts";
import { json, problems } from "../../core/responses.ts";
import * as service from "./stats.service.ts";

const TrackEvent = trackEventSchema.openapi("TrackEvent");
const StatsOverview = statsOverviewSchema.openapi("StatsOverview");
const StatsEvents = statsEventsSchema.openapi("StatsEvents");
const WebVitals = z
  .array(
    z.object({
      name: z.enum(webVitalNames),
      p75: z.number(),
      samples: z.number(),
    })
  )
  .openapi("WebVitals");

const track = createRoute({
  description:
    "Cookie-less beacon for page views and Web Vitals. Bots are ignored.",
  method: "post",
  path: "/track",
  request: {
    body: {
      content: { "application/json": { schema: TrackEvent } },
      required: true,
    },
  },
  responses: {
    204: { description: "Recorded (or ignored)" },
    ...problems(422, 429),
  },
  summary: "Record a page view or Web Vital",
  tags: ["Stats"],
});

const overview = createRoute({
  method: "get",
  middleware: [requirePermission({ stats: ["read"] })] as const,
  path: "/admin/stats",
  request: { query: statsRangeQuerySchema },
  responses: {
    200: json(StatsOverview, "Traffic overview"),
    ...problems(401, 403),
  },
  security: [{ session: [] }],
  summary: "Traffic overview",
  tags: ["Admin · Stats"],
});

const vitals = createRoute({
  method: "get",
  middleware: [requirePermission({ stats: ["read"] })] as const,
  path: "/admin/stats/vitals",
  request: { query: statsRangeQuerySchema },
  responses: {
    200: json(WebVitals, "p75 per Core Web Vital"),
    ...problems(401, 403, 502),
  },
  security: [{ session: [] }],
  summary: "Field Web Vitals",
  tags: ["Admin · Stats"],
});

const download = createRoute({
  description:
    "The web Worker forwards `/dl/<what>/<os>/<arch>` here. Counts the download, then redirects to the file on the latest GitHub release.",
  method: "get",
  path: "/dl/{what}/{os}/{arch}",
  request: { params: downloadParamsSchema },
  responses: {
    302: { description: "To the release file" },
    ...problems(404, 422),
  },
  summary: "Download a release file",
  tags: ["Stats"],
});

const install = createRoute({
  description:
    "The web Worker forwards `/install.sh` here as `install` and `/install.ps1` as `install-ps1`. Counts it, then redirects to that install script on the latest GitHub release.",
  method: "get",
  path: "/dl/{script}",
  request: { params: installParamsSchema },
  responses: {
    302: { description: "To the install script" },
    ...problems(422),
  },
  summary: "Download an install script",
  tags: ["Stats"],
});

const eventsOverview = createRoute({
  method: "get",
  middleware: [requirePermission({ stats: ["read"] })] as const,
  path: "/admin/stats/events",
  request: { query: statsRangeQuerySchema },
  responses: {
    200: json(StatsEvents, "Named clicks, downloads and countries"),
    ...problems(401, 403, 502),
  },
  security: [{ session: [] }],
  summary: "Clicks, downloads and countries",
  tags: ["Admin · Stats"],
});

/** Who and where a request came from: its IP and user agent for the day's visitor hash, its country. */
const contextOf = (request: Request): service.TrackContext => ({
  // The runtime always attaches incoming `cf` properties; the Request type is generic over them.
  country:
    (request.cf as IncomingRequestCfProperties | undefined)?.country ?? "",
  ip: request.headers.get("cf-connecting-ip") ?? "",
  userAgent: request.headers.get("user-agent") ?? "",
});

export const statsRoutes = createRouter()
  .openapi(track, async (c) => {
    await service.track(c.req.valid("json"), contextOf(c.req.raw));
    return c.body(null, 204);
  })
  .openapi(download, async (c) => {
    const file = service.releaseFile(c.req.valid("param"));
    if (!file) {
      throw new ApiError("not_found");
    }
    await service.countDownload(file, contextOf(c.req.raw));
    return c.redirect(file.url, 302);
  })
  .openapi(install, async (c) => {
    const file = service.installScripts[c.req.valid("param").script];
    await service.countDownload(file, contextOf(c.req.raw));
    return c.redirect(file.url, 302);
  })
  .openapi(eventsOverview, async (c) =>
    c.json(await service.events(c.req.valid("query").days), 200)
  )
  .openapi(overview, async (c) =>
    c.json(await service.overview(c.req.valid("query").days), 200)
  )
  .openapi(vitals, async (c) =>
    c.json(await service.webVitals(c.req.valid("query").days), 200)
  );

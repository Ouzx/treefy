import { z } from "zod";

import { localeSchema } from "./common.ts";

/** Core Web Vitals reported by the browser (`web-vitals`). */
export const webVitalNames = ["CLS", "FCP", "INP", "LCP", "TTFB"] as const;

/**
 * The site's releases on GitHub, by what, OS and processor: the file each `/dl/<what>/<os>/<arch>` link redirects to, as the
 * release workflow names it. Only the CLI is built, the app inside it: the desktop app was dropped (ADR-042). Windows on ARM has no
 * build yet. The install scripts are below.
 */
export const downloads = {
  cli: {
    linux: { arm64: "treefy-cli-linux-arm64", x64: "treefy-cli-linux-x64" },
    macos: { arm64: "treefy-cli-macos-arm64", x64: "treefy-cli-macos-x64" },
    windows: { x64: "treefy-cli-windows-x64.exe" },
  },
} as const satisfies Record<
  string,
  Record<string, Partial<Record<"arm64" | "x64", string>>>
>;

export const downloadParamsSchema = z.object({
  arch: z.enum(["arm64", "x64"]),
  os: z.enum(["linux", "macos", "windows"]),
  what: z.enum(["cli"]),
});

/**
 * The install scripts, by the name each download is counted as (`/api/dl/<script>`): `install` for the site's `/install.sh`
 * (Linux and macOS), `install-ps1` for its `/install.ps1` (Windows).
 */
export const installParamsSchema = z.object({
  script: z.enum(["install", "install-ps1"]),
});

/**
 * The clicks that matter, named: a download (counted by the API as it redirects, never sent by a browser), the link to the
 * repository, a copied command and a preview opened (sent by the web Worker as it serves `/try/<sample>`). `detail` says which:
 * `cli/macos/arm64`, `header`, `install`, `hyper-sync`.
 */
export const eventNames = [
  "download",
  "repo",
  "copy_command",
  "preview_open",
] as const;
const detailSchema = z
  .string()
  .regex(/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/u)
  .max(64);

/** Beacon sent by the web app: a page view, one Web Vitals sample, or a named click. */
export const trackEventSchema = z.discriminatedUnion("type", [
  z.object({
    locale: localeSchema,
    path: z.string().startsWith("/").max(512),
    referrer: z.string().max(512).optional(),
    type: z.literal("pageview"),
  }),
  z.object({
    name: z.enum(webVitalNames),
    path: z.string().startsWith("/").max(512),
    rating: z.enum(["good", "needs-improvement", "poor"]),
    type: z.literal("vital"),
    value: z.number().nonnegative(),
  }),
  z.object({
    detail: detailSchema.optional(),
    name: z.enum(["repo", "copy_command", "preview_open"]),
    path: z.string().startsWith("/").max(512),
    type: z.literal("event"),
  }),
]);

export const statsRangeQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const statsOverviewSchema = z.object({
  daily: z.array(
    z.object({
      day: z.string(),
      views: z.number().int(),
      visitors: z.number().int(),
    })
  ),
  topPaths: z.array(z.object({ path: z.string(), views: z.number().int() })),
  totals: z.object({ views: z.number().int(), visitors: z.number().int() }),
});

/** Each named click over a range, and where page views came from: the stats page's "what" and "where". */
export const statsEventsSchema = z.object({
  countries: z.array(z.object({ country: z.string(), views: z.number() })),
  events: z.array(
    z.object({
      count: z.number(),
      detail: z.string(),
      name: z.enum(eventNames),
    })
  ),
});

export type TrackEvent = z.infer<typeof trackEventSchema>;
export type DownloadParams = z.infer<typeof downloadParamsSchema>;
export type InstallParams = z.infer<typeof installParamsSchema>;
export type StatsEvents = z.infer<typeof statsEventsSchema>;
export type StatsOverview = z.infer<typeof statsOverviewSchema>;

import { z } from "@hono/zod-openapi";
import type { TrackEvent } from "@orkide/validators/stats";
import { env } from "cloudflare:workers";

import { ApiError } from "../../core/errors.ts";
import { logger } from "../../core/logger.ts";

/**
 * Analytics Engine data point layout. Analytics Engine stores positional columns, so this module
 * is the only place that knows which blob/double holds what.
 *
 * | column  | pageview          | vital        | event                                   |
 * |---------|-------------------|--------------|-----------------------------------------|
 * | blob1   | "pageview"        | "vital"      | "event"                                 |
 * | blob2   | path              | path         | path (the page, or the download's link) |
 * | blob3   | locale            | metric name  | name (download, repo, copy_command, …)  |
 * | blob4   | referrer host     | rating       | detail (cli/macos/arm64, header…)       |
 * | blob5   | country           | country      | country                                 |
 * | blob6   | visitor hash      | visitor hash | visitor hash                            |
 * | double1 | 1                 | metric value | 1                                       |
 * | index1  | path (sampling key)                                                        |
 */
export const DATASET = "treefy_events";

export interface EventContext {
  readonly country: string;
  readonly visitor: string;
}

const referrerHost = (referrer: string | undefined): string => {
  if (!referrer) {
    return "";
  }
  return URL.parse(referrer)?.hostname ?? "";
};

/** What a data point records: a beacon's event, or a download the API counted as it redirected. */
export type RecordedEvent =
  | TrackEvent
  | { type: "event"; name: "download"; detail: string; path: string };

const columns = (event: RecordedEvent): [string, string, number] => {
  switch (event.type) {
    case "pageview": {
      return [event.locale, referrerHost(event.referrer), 1];
    }
    case "vital": {
      return [event.name, event.rating, event.value];
    }
    default: {
      return [event.name, event.detail ?? "", 1];
    }
  }
};

export const writeEvent = (
  event: RecordedEvent,
  { country, visitor }: EventContext
): void => {
  const [third, fourth, value] = columns(event);
  env.ANALYTICS.writeDataPoint({
    blobs: [event.type, event.path, third, fourth, country, visitor],
    doubles: [value],
    indexes: [event.path],
  });
};

const sqlResponseSchema = <T extends z.ZodType>(row: T) =>
  z.object({ data: z.array(row) });

const log = logger.child({ module: "analytics" });

/**
 * The SQL API needs an account id and an API token. The id ships in `cloudflare.config.ts`; the token is
 * a secret that is empty (`ANALYTICS_API_TOKEN=`) or unset wherever it was never provisioned, e.g. local dev.
 */
export const isQueryConfigured = (): boolean =>
  (env.ANALYTICS_API_TOKEN ?? "").trim() !== "" &&
  env.CLOUDFLARE_ACCOUNT_ID.trim() !== "";

let warnedNotConfigured = false;

/**
 * Runs a query against the Analytics Engine SQL API. Counts must use `SUM(_sample_interval)`:
 * Analytics Engine samples at high volume and records how many events each row represents.
 *
 * Without credentials there is nothing to ask, so the result is empty (logged once per isolate).
 * With credentials, an upstream failure is a real error and surfaces as an `ApiError`.
 */
export const query = async <T extends z.ZodType>(
  sql: string,
  row: T
): Promise<z.infer<T>[]> => {
  if (!isQueryConfigured()) {
    if (!warnedNotConfigured) {
      warnedNotConfigured = true;
      log.warn(
        "Analytics Engine SQL API is not configured (ANALYTICS_API_TOKEN / CLOUDFLARE_ACCOUNT_ID); returning empty results"
      );
    }
    return [];
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/analytics_engine/sql`,
    {
      body: `${sql} FORMAT JSON`,
      headers: { authorization: `Bearer ${env.ANALYTICS_API_TOKEN}` },
      method: "POST",
    }
  );
  if (!response.ok) {
    const upstream = await response.text();
    log.error(
      { body: upstream, status: response.status },
      "Analytics Engine SQL API request failed"
    );
    throw new ApiError("upstream_unavailable", {
      cause: new Error(`Analytics Engine SQL API responded ${response.status}`),
    });
  }
  return sqlResponseSchema(row).parse(await response.json()).data;
};

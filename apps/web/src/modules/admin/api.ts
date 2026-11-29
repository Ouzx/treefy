import { createApiClient } from "@orkide/api-client";
import type { Problem } from "@orkide/api-client";
import { queryOptions } from "@tanstack/react-query";
import { DetailedError, parseResponse } from "hono/client";

/** Browser client: same origin, so the session cookie and CSRF origin come for free. */
export const api = createApiClient(
  globalThis.location?.origin ?? "http://localhost"
);

export { parseResponse } from "hono/client";

/** Extracts the RFC 9457 problem body from a failed `parseResponse` call (`detail.data`). */
export const problemOf = (error: unknown): Partial<Problem> | undefined => {
  if (!(error instanceof DetailedError)) {
    return undefined;
  }
  const detail: unknown = error.detail;
  if (typeof detail !== "object" || detail === null || !("data" in detail)) {
    return undefined;
  }
  const { data } = detail;
  return typeof data === "object" && data !== null
    ? (data as Partial<Problem>)
    : undefined;
};

/** Query keys and fetchers, one place per resource (invalidate by the first segment). */
export const queries = {
  events: (days: number) =>
    queryOptions({
      queryFn: () =>
        parseResponse(
          api.api.admin.stats.events.$get({ query: { days: days.toString() } })
        ),
      queryKey: ["events", days],
    }),
  stats: (days: number) =>
    queryOptions({
      queryFn: () =>
        parseResponse(
          api.api.admin.stats.$get({ query: { days: days.toString() } })
        ),
      queryKey: ["stats", days],
    }),
  vitals: (days: number) =>
    queryOptions({
      queryFn: () =>
        parseResponse(
          api.api.admin.stats.vitals.$get({ query: { days: days.toString() } })
        ),
      queryKey: ["vitals", days],
    }),
};

/** Human-readable failure: the API's localized problem title, else the transport message. */
export const errorMessage = (error: unknown): string =>
  problemOf(error)?.title ??
  (error instanceof Error ? error.message : String(error));

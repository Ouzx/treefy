import { test as base } from "@playwright/test";

import { serve } from "./setup";

/**
 * A check with its worker's own sample and server, so the workers run side by side and what one marks, notes or syncs never shows in
 * another's. A worker started again after a failure gets fresh ones.
 */
export const test = base.extend<object, { served: undefined }>({
  served: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads what a fixture needs from this pattern
    async ({}, use) => {
      const stop = await serve();
      await use(undefined);
      await stop();
    },
    { auto: true, scope: "worker", timeout: 120_000 },
  ],
});

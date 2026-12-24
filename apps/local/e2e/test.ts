import { expect, test as base } from "@playwright/test";

import { serve } from "./setup";

/**
 * A check with its worker's own sample and server, so the workers run side by side and what one marks, notes or syncs never shows in
 * another's. A worker started again after a failure gets fresh ones.
 */
export const test = base.extend<object, { served: undefined }>({
  // And nothing a check does on its page breaks the policy the server sends with it (server.ts, POLICY)
  page: async ({ page }, check) => {
    const broken: string[] = [];
    await page.exposeFunction("brokePolicy", (what: string) =>
      broken.push(what)
    );
    await page.addInitScript(() =>
      document.addEventListener("securitypolicyviolation", (e) =>
        (
          window as unknown as { brokePolicy: (what: string) => void }
        ).brokePolicy(`${e.violatedDirective}: ${e.blockedURI} ${e.sample}`)
      )
    );
    await check(page);
    expect(broken).toEqual([]);
  },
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

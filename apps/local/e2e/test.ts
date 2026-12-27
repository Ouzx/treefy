import { rmSync } from "node:fs";
import { join } from "node:path";

import { expect, test as base } from "@playwright/test";

import { serve } from "./setup";

/**
 * A check with its worker's own sample and server, so the workers run side by side and what one marks, notes or syncs never shows in
 * another's, nor what it marked or noted in a later one of its own: a card marked long before was folded, its strip never drawn, whichever
 * order the workers took them in. A worker started again after a failure gets fresh ones.
 */
export const test = base.extend<object, { served: undefined }>({
  // And nothing a check does on its page breaks the policy the server sends with it (server.ts, POLICY)
  page: async ({ page }, check) => {
    const store = join(
      process.env.TREEFY_E2E_TEAPOT!,
      "../tea-timer/.git/treefy"
    );
    for (const kept of ["review.json", "sessions"]) {
      rmSync(join(store, kept), { force: true, recursive: true });
    }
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
    // One still on its way as the check ends is no failure, and would be the whole run's
    await page.unrouteAll({ behavior: "ignoreErrors" });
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

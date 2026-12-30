import { rmSync } from "node:fs";
import { join } from "node:path";

import { expect, test as base } from "@playwright/test";

import { restore, serve } from "./setup";

/**
 * The worker's server and what it keeps as they came: the sample's repo alone, in no order of yours, each store as it was made, and no
 * time read or picture kept.
 */
async function asItCame() {
  const { origin, searchParams } = new URL(process.env.TREEFY_E2E_URL!);
  const headers = { authorization: `Bearer ${searchParams.get("key")}` };
  const projects = `${origin}/api/projects`;
  const served = (await (
    await fetch(projects, { headers })
  ).json()) as string[];
  for (const name of served.filter((x) => x !== "tea-timer")) {
    const r = await fetch(`${projects}?name=${encodeURIComponent(name)}`, {
      headers,
      method: "DELETE",
    });
    expect(r.status, name).toBe(204);
  }
  restore();
  for (const kept of ["cfg/treefy/order.json", "data/treefy"]) {
    rmSync(join(process.env.TREEFY_E2E_HOME!, kept), {
      force: true,
      recursive: true,
    });
  }
}

/**
 * A check with its worker's own sample and server, so the workers run side by side and what one marks, notes or syncs never shows in
 * another's, nor what it marked or noted in a later one of its own: a card marked long before was folded, its strip never drawn, whichever
 * order the workers took them in. The repos one connects, their order and the time it read are gone before the next as well, so a file runs
 * after any other. A worker started again after a failure gets fresh ones.
 */
export const test = base.extend<{ came: undefined }, { served: undefined }>({
  // Before a file's own hooks, which may write to a store
  came: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads what a fixture needs from this pattern
    async ({}, use) => {
      await asItCame();
      await use(undefined);
    },
    { auto: true },
  ],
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

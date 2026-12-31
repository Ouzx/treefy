import { defineConfig, devices } from "@playwright/test";

// Ports of their own when another checkout runs its e2e at the same time
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4322);
const API_PORT = Number(process.env.E2E_API_PORT ?? 8788);

/** Widths the layouts are verified at: phone, tablet, laptop and large desktop. */
export const viewports = [375, 768, 1440, 2560] as const;

/**
 * Runs against the web Worker's production build (`pnpm build` first) and the API's `preview`,
 * which rebuilds it in the `e2e` mode so that its secrets and local values come from `.dev.vars`
 * (a production build fixes the values as text and declares only `BETTER_AUTH_SECRET` and
 * `OWNER_EMAIL`, `apps/api/cloudflare.config.ts`). Both are served by `astro preview`/`vite
 * preview` on Miniflare, joined by the same Service Binding as in production. The local D1 database
 * must be migrated and seeded (`pnpm e2e:prepare`).
 */
export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  projects: viewports.map((width) => ({
    name: `${width}px`,
    use: {
      ...devices["Desktop Chrome"],
      viewport: { height: width < 1000 ? 900 : 1100, width },
    },
  })),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  retries: process.env.CI ? 1 : 0,
  testDir: "e2e",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `pnpm --filter @orkide/api preview --port ${API_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      url: `http://localhost:${API_PORT}/api/health`,
    },
    {
      command: `pnpm --filter @orkide/web preview --port ${WEB_PORT} --ignore-lock`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      url: `http://localhost:${WEB_PORT}/`,
    },
  ],
  // Each preview server is one single-threaded Miniflare process: more workers only queue
  // requests behind each other (seconds per request at 16), which times out multi-step tests.
  workers: process.env.CI ? 2 : 4,
});

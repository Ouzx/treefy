import { bindings, defineConfig } from "cf/config";

/** The web Worker: it owns the public domain and forwards `/api/*` to the API Worker. */
export default defineConfig({
  worker: {
    name: "treefy-web",
    compatibilityDate: "2026-09-30",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/worker.ts",
    workersDev: true,
    previewUrls: false,
    // Rendered pages opt in through Astro route caching (`Cloudflare-CDN-Cache-Control` + `Cache-Tag`).
    cache: { enabled: true },
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true },
      traces: { enabled: true },
    },
    // The public origin (`site` in astro.config.ts). A product sets its own domain here.
    domains: ["treefy.ouzx.me"],
    env: {
      // This Worker's workers.dev address: its pages redirect to the public origin (src/worker.ts).
      WORKERS_DEV_HOST: bindings.text("treefy-web.ouzx.workers.dev"),
      // `/api/*` is forwarded to the API Worker in-process: same origin, no CORS, no network hop.
      API: bindings.worker({ worker: "treefy-api" }),
      // Lets the cache provider tag responses with the deployed version.
      CF_VERSION_METADATA: bindings.versionMetadata(),
      ASSETS: bindings.assets(),
    },
  },
});

import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const top = join(import.meta.dirname, "..", "..");
const config = join(import.meta.dirname, "vite.config.ts");

/** The text of some files and folders of the repo, by their paths from its top, each file's path before it, in order. */
export const sources = (paths: string[]) =>
  paths
    .flatMap((p) =>
      statSync(join(top, p)).isDirectory()
        ? readdirSync(join(top, p), { recursive: true, encoding: "utf-8" }).map(
            (f) => join(p, f)
          )
        : [p]
    )
    .filter((f) => statSync(join(top, f)).isFile())
    .sort()
    .map((f) => `${f}\0${readFileSync(join(top, f), "utf-8")}`)
    .join("\0");

/** What a build is made from, as a hash: the app, the core's code it bundles, the look's tokens it imports, the build itself, and the packages' lock. */
export const source = () =>
  createHash("sha256")
    .update(
      sources([
        "apps/local/app",
        "packages/core/src",
        "packages/look",
        "apps/local/build.ts",
        "apps/local/vite.config.ts",
        "pnpm-lock.yaml",
      ])
    )
    .digest("base64url");

/** A build in `dist` made from the code as it is now: not one from before a pull that changed the app, nor one with no stamp. */
export const fresh = (dist = join(import.meta.dirname, "dist")) =>
  existsSync(join(dist, "index.html")) &&
  existsSync(join(dist, "source")) &&
  readFileSync(join(dist, "source"), "utf-8") === source();

/**
 * Builds the app into `dist` with Vite (vite.config.ts): the page the server serves, the worker beside it; and in page/, the page a
 * snapshot inlines, all in one script, since it opens where there is no server to read another file from. Each file is named by
 * what it holds; and `source`, what it was made from (source).
 */
export async function build(dist = join(import.meta.dirname, "dist")) {
  const vite = await import("vite");
  rmSync(dist, { recursive: true, force: true });
  // Vite builds for production only when NODE_ENV says so or is unset, and a test's says test
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await vite.build({
      build: { outDir: dist },
      configFile: config,
      logLevel: "warn",
    });
    await vite.build({
      build: { outDir: join(dist, "page") },
      configFile: config,
      logLevel: "warn",
      mode: "page",
    });
  } finally {
    if (env === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = env;
    }
  }
  writeFileSync(join(dist, "source"), source());
}

// node build.ts, which pnpm build runs
if (import.meta.main) {
  await build();
}

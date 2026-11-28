import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const app = join(import.meta.dir, 'app')
const top = join(import.meta.dir, '..', '..')

/** What a build is made from, as a hash: the app, the core's and the CLI's code it bundles, the build itself, and its packages. */
export const source = () =>
  Bun.hash(
    [...new Bun.Glob('{apps/local/app/**/*,packages/core/src/**/*,apps/cli/**/*,apps/local/build.ts,apps/local/bun.lock}').scanSync({ cwd: top })]
      .sort()
      .map((f) => `${f}\0${readFileSync(join(top, f), 'utf8')}`)
      .join('\0'),
  ).toString(36)

/** A build in `dist` made from the code as it is now: not one from before a pull that changed the app, nor one with no stamp. */
export const fresh = (dist = join(import.meta.dir, 'dist')) =>
  existsSync(join(dist, 'index.html')) && existsSync(join(dist, 'source')) && readFileSync(join(dist, 'source'), 'utf8') === source()

/** The highlighter's worker, which Bun's HTML import leaves out: it reads each grammar from a file of its own the first time a file needs it. */
export const worker = { entrypoints: [join(app, 'worker.ts')], splitting: true }

/**
 * Builds the app into `dist`: the page the server serves, the worker beside it; and in page/, the page a snapshot inlines, all in
 * one script, since it opens where there is no server to read another file from. Each file is named by what it holds; and
 * `source`, what it was made from (source).
 */
export async function build(dist = join(import.meta.dir, 'dist')) {
  rmSync(dist, { recursive: true, force: true })
  const page = { entrypoints: [join(app, 'index.html')], minify: true, naming: { chunk: '[name]-[hash].[ext]', asset: '[name]-[hash].[ext]' } }
  await Bun.build({ ...page, entrypoints: [...page.entrypoints, ...worker.entrypoints], splitting: true, outdir: dist })
  await Bun.build({ ...page, outdir: join(dist, 'page') })
  writeFileSync(join(dist, 'source'), source())
}

// bun build.ts, which bun run build runs
if (import.meta.main) await build()

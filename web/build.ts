import { rmSync } from 'node:fs'
import { join } from 'node:path'

const app = join(import.meta.dir, 'app')

/** The highlighter's worker, which Bun's HTML import leaves out: it reads each grammar from a file of its own the first time a file needs it. */
export const worker = { entrypoints: [join(app, 'worker.ts')], splitting: true }

/**
 * Builds the app into `dist`: the page the server serves, the worker beside it; and in page/, the page a snapshot inlines, all in
 * one script, since it opens where there is no server to read another file from. Each file is named by what it holds.
 */
export async function build(dist = join(import.meta.dir, 'dist')) {
  rmSync(dist, { recursive: true, force: true })
  const page = { entrypoints: [join(app, 'index.html')], minify: true, naming: { chunk: '[name]-[hash].[ext]', asset: '[name]-[hash].[ext]' } }
  await Bun.build({ ...page, entrypoints: [...page.entrypoints, ...worker.entrypoints], splitting: true, outdir: dist })
  await Bun.build({ ...page, outdir: join(dist, 'page') })
}

// bun build.ts, which bun run build runs
if (import.meta.main) await build()

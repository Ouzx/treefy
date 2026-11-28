import type { Io } from '../src'

/** Every file the repo tracks, its submodules' too, as `git ls-files` lists them; at most `cap`, and whether there were more. */
export async function files(io: Io, root: string, cap = 50_000): Promise<{ files: string[]; cut: boolean }> {
  const all = (await io.git(['-C', root, 'ls-files', '-z', '--recurse-submodules'])).split('\0').filter(Boolean)
  return { files: all.slice(0, cap), cut: all.length > cap }
}

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * What a compiled binary carries: the app's build, each file of `dist` by its path there and the place inside the binary it is read
 * from, and a name for what the build was made from. The binary's entry (apps/cli/build-bin.ts writes it) sets this before the server
 * loads; a run from source leaves it empty and reads `dist` on disk.
 */
export const embedded: { files?: Record<string, string>; build?: string } = {};

/** Whether the app's build is there: in the binary, or in `dist`. */
export const built = (dist: string) =>
  embedded.files
    ? Object.hasOwn(embedded.files, "index.html")
    : existsSync(join(dist, "index.html"));

/** A file of the app's build by its path in `dist`, from the binary's own copy when it has one, else from `dist`; rejects when there is none. */
export async function asset(dist: string, path: string) {
  const { files } = embedded;
  if (!files) {
    return readFile(join(dist, path));
  }
  if (!Object.hasOwn(files, path)) {
    throw new Error(`no ${path} in the build`);
  }
  return readFile(files[path]!);
}

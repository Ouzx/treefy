/** A path's folders and file, with `.` and `..` read. */
export const normal = (path: string) =>
  path
    .split("/")
    .reduce<string[]>(
      (out, part) =>
        part === ".."
          ? out.slice(0, -1)
          : part === "." || !part
            ? out
            : [...out, part],
      []
    )
    .join("/");

/** The repo a file is in, of a workspace's by their paths from its top, "" the top's own: the innermost whose folder holds it. */
export const repoIn = (repos: readonly string[], path: string) =>
  repos
    .filter((r) => !r || path.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0];

/** A path's last part: a file's name. */
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** Each version's files by their name, made once a short reference asks, so each is checked against the files of its name alone. */
const byName = new WeakMap<Set<string>, Map<string, string[]>>();

/** The files a reference may name: the path from the repo's top, else from the doc's folder, else every file whose path ends with it. */
export function resolve(
  files: Set<string>,
  doc: string,
  path: string
): string[] {
  const p = normal(path);
  if (files.has(p)) {
    return [p];
  }
  const near = normal(`${doc.slice(0, doc.lastIndexOf("/") + 1)}${path}`);
  if (files.has(near)) {
    return [near];
  }
  let names = byName.get(files);
  if (!names) {
    names = new Map();
    for (const f of files) {
      const list = names.get(nameOf(f));
      if (list) {
        list.push(f);
      } else {
        names.set(nameOf(f), [f]);
      }
    }
    byName.set(files, names);
  }
  return (names.get(nameOf(p)) ?? []).filter((f) => f.endsWith(`/${p}`));
}

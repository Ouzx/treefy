import { batch } from "@preact/signals";

import { go, home, name, names, open, src, toast } from "../store";

/** Opens a repo here, at its Overview or a route: by its name when it's served, else connected by its folder first. */
export async function openRepo(
  { path, project }: { path: string; project?: string },
  at = home()
) {
  const s = src.value;
  try {
    const n = project ?? (await s.connect!(path)).name;
    names.value = await s.projects();
    if (n === name.value) {
      go(at);
    } else {
      // As the switcher does: the change open here is no change of that repo's
      // Together, so nothing sees the one project with the other's change
      await batch(() => {
        go(at);
        return open(n);
      });
    }
  } catch (e) {
    toast(`${path} didn't open: ${e instanceof Error ? e.message : String(e)}`);
  }
}

import { idOf } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import {
  prereview,
  savePrereview,
  saveTour,
  tour,
  tourFor,
  tourText,
} from "@treefy/local/shared/notes";

import { changeAt } from "../shared/repo";

/** The tour a word's change has, or its pre-review (`pre`), as Markdown; given Markdown, that one checked and saved instead. */
export async function tourOf(
  dir: string,
  word?: string,
  md?: string,
  pre = false
) {
  const { root, store, target } = await changeAt(dir, word);
  const [what, verb] = pre ? ["pre-review", "prereview"] : ["tour", "tour"];
  if (md !== undefined) {
    (pre ? savePrereview : saveTour)(
      store,
      await tourFor(io, root, target, md, pre)
    );
    return `Saved the ${what} for ${idOf(target)}.`;
  }
  const saved = (pre ? prereview : tour)(store, idOf(target));
  if (!saved) {
    throw new Error(
      `no ${what} for ${idOf(target)}: write one with treefy ${verb} --write -, the ${what} on stdin, or --write <${verb}.md>`
    );
  }
  return tourText(saved);
}

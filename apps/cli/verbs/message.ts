import { idOf } from "@treefy/core";
import { message, saveMessage } from "@treefy/local/shared/notes";

import { changeAt } from "../shared/repo";

/**
 * The review message a word's change has, as Markdown; given Markdown, that one saved instead (round 17): what the agent tells the
 * person reviewing in treefy, shown in Review's PR view in place of the PR's own description.
 */
export async function messageOf(dir: string, word?: string, md?: string) {
  const { store, target } = await changeAt(dir, word);
  const entry = idOf(target);
  if (md !== undefined) {
    const text = md.trim();
    if (!text) {
      throw new Error(
        "the review message is empty: write what the reviewer should know, as Markdown"
      );
    }
    saveMessage(store, { entry, text, written: new Date().toISOString() });
    return `Saved the review message for ${entry}.`;
  }
  const saved = message(store, entry);
  if (!saved) {
    throw new Error(
      `no review message for ${entry}: write one with treefy message --write -, the message on stdin, or --write <message.md>`
    );
  }
  return `${saved.text}\n`;
}

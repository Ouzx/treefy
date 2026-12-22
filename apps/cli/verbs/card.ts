import { CARD, cardFor, cardText, idOf } from "@treefy/core";
import { card, saveCard } from "@treefy/local/shared/notes";
import { cardEntry } from "@treefy/local/shared/ready";

import { changeAt } from "../shared/repo";

/** The Claude session that runs this, when one does: the card keeps it, so its notes find the agent that wrote the change. */
export const sessionHere = () => process.env.CLAUDE_CODE_SESSION_ID;

/**
 * The task card a word's change has, as Markdown; given Markdown, that one checked and saved instead (ADR-132): what it does, does it
 * work, what it needs from the person, and what merges before it.
 */
export async function cardOf(dir: string, word?: string, md?: string) {
  const { store, target } = await changeAt(dir, word);
  const entry = cardEntry(store, idOf(target));
  if (md !== undefined) {
    const session = sessionHere();
    saveCard(
      store,
      cardFor(md, {
        entry,
        written: new Date().toISOString(),
        ...(session && { session }),
      })
    );
    return `Saved the task card for ${entry}.`;
  }
  const saved = card(store, entry);
  if (!saved) {
    throw new Error(
      `no task card for ${entry}: write one with treefy card --write -, the card on stdin, or --write <card.md>. The format:\n\n${CARD}`
    );
  }
  return cardText(saved);
}

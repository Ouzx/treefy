import type { Item } from "../review/cards";
import type { Step } from "../wizard/steps";
import { urgent } from "../wizard/walk";

/** A stop that isn't of the change's own: no words of a node, no code, nothing to mark. */
const stop = (title: string, kind: Step["stop"]): Step => ({
  title,
  text: "",
  at: {},
  items: [],
  keys: [],
  part: "",
  stop: kind,
});

/**
 * Review+'s steps (ADR-134), the Wizard's in another order, under three heads: what needs you first, a tour's too; then the walk; then
 * what's folded. The task's card is read before them, and the verdict given after; a commit, which is no task, has neither.
 */
export function plusSteps(
  walk: readonly Step[],
  task: boolean,
  /** The pre-review's steps to look at, each found in the change: one whose place no change touches is in no step of the walk. */
  looks: readonly Step[] = []
): Step[] {
  const under = (part: string, of: (s: Step) => boolean, from = walk) =>
    from.filter(of).map((s) => ({ ...s, part }));
  const steps = [
    ...under("Needs you", (s) => !s.keys.length, looks),
    ...under("Needs you", (s) => !s.folds && urgent(s)),
    ...under("The walk", (s) => !(s.folds || urgent(s))),
    ...under("Folded", (s) => !!s.folds),
  ];
  return task
    ? [stop("The task", "card"), ...steps, stop("Your verdict", "verdict")]
    : steps;
}

/** A place in the trees: a node of a doc, by its id, or a file no node explains. */
export interface Place {
  doc?: string;
  node?: string;
  file?: string;
}

/**
 * The step a place of the trees is read in, with the change there to pick: a node's own, or its part of its flow's; else the first
 * step that holds one of the place's marks (`keys`), and the group it's folded in. None when no step reads it.
 */
export function stepAt(
  steps: readonly Step[],
  markOf: (x: Item) => string | undefined,
  { doc, node, file }: Place,
  keys: readonly string[]
): { step: number; pick?: string; fold?: string } | undefined {
  const flow = (s: Step) => s.v?.doc.path === doc && node !== undefined;
  const own = steps.findIndex((s) => flow(s) && s.node === node);
  if (own !== -1) {
    return { step: own };
  }
  const has = (x: Item) => keys.includes(markOf(x) ?? "");
  for (const [step, s] of steps.entries()) {
    const part = flow(s) && s.parts?.find((p) => p.node === node);
    if (part) {
      return { step, ...(part.items[0] && { pick: part.items[0].key }) };
    }
  }
  for (const [step, s] of steps.entries()) {
    const fold = s.folds?.find((f) => f.items.some(has));
    const item = (fold ?? s).items.find(has);
    if (item) {
      return { step, pick: item.key, ...(fold && { fold: fold.title }) };
    }
  }
  // A node changed in its words alone has no change to pick, nor has a call where nothing changed
  const words = steps.findIndex((s) =>
    keys.length
      ? s.keys.some((k) => keys.includes(k))
      : !s.stop && !s.keys.length && s.at.doc === doc && s.at.file === file
  );
  return words === -1 ? undefined : { step: words };
}

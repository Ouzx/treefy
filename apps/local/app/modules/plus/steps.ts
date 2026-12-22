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

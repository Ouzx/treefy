import type { Placed } from "../../types";

/** A project as the switcher lists it, with its submodules listed. */
export interface Node {
  name: string;
  parent?: string;
  kids: Node[];
}

/**
 * The projects as the switcher lists them: each submodule under its superproject, one step a level, as deep as they go; one whose
 * superproject isn't listed is a root. The roots, and each level's siblings, keep the list's order.
 */
export function nestOf(list: readonly Placed[]): Node[] {
  const names = new Set(list.map((p) => p.name));
  const nodes = new Map(
    list.map((p) => [
      p.name,
      {
        name: p.name,
        ...(p.parent && names.has(p.parent) && { parent: p.parent }),
        kids: [] as Node[],
      },
    ])
  );
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    (n.parent ? nodes.get(n.parent)!.kids : roots).push(n);
  }
  return roots;
}

/** The names as the switcher lists them, each followed by its submodules: the order kept. */
const flat = (nodes: Node[]): string[] =>
  nodes.flatMap((n) => [n.name, ...flat(n.kids)]);

/** The list a project sits in: its siblings, itself among them. */
function levelOf(nodes: Node[], name: string): Node[] | undefined {
  for (const n of nodes) {
    if (n.name === name) {
      return nodes;
    }
    const deeper = levelOf(n.kids, name);
    if (deeper) {
      return deeper;
    }
  }
  return undefined;
}

/** A project's siblings in their order, itself among them: where it can move. */
export const siblingsOf = (list: readonly Placed[], name: string) =>
  (levelOf(nestOf(list), name) ?? []).map((n) => n.name);

/**
 * The order after a project moves to place `at` among its siblings, its submodules with it: the names as the switcher then lists
 * them; none when it has nowhere to go there (past either end, or where it is).
 */
export function moveTo(
  list: readonly Placed[],
  name: string,
  at: number
): string[] | undefined {
  const roots = nestOf(list);
  const level = levelOf(roots, name);
  const from = level?.findIndex((n) => n.name === name) ?? -1;
  if (!level || at < 0 || at >= level.length || at === from) {
    return undefined;
  }
  level.splice(at, 0, ...level.splice(from, 1));
  return flat(roots);
}

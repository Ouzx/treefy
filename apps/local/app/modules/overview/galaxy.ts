/** A doc's place, by its row in the outline (shared/outline.ts). */
interface At {
  x: number;
  y: number;
}
/** The room each doc at the ends of the tree gets, a square this wide: the largest one and its nodes' dots. */
const EACH = 80;
/** How near the middle a doc sits at least, of the way out. */
const IN = 0.46;
/** The room kept between two docs, their nodes' dots in it. */
const GAP = 22;
/** The golden ratio's step: turns that never line up, as a sunflower sets its seeds. */
const STEP = 0.618034;

/** Moves docs that would lie over each other apart, each as little as it takes; one in the middle stays. */
function apart(all: readonly (At & { r: number })[]) {
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < all.length; i++) {
      const a = all[i]!;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const far = Math.hypot(dx, dy) || 1;
        const over = a.r + b.r + GAP - far;
        if (over > 0.5) {
          moved = true;
          const held = !a.x && !a.y;
          const push = over / far / (held ? 1 : 2);
          b.x += (dx || 1) * push;
          b.y += dy * push;
          if (!held) {
            a.x -= (dx || 1) * push;
            a.y -= dy * push;
          }
        }
      }
    }
    if (!moved) {
      return;
    }
  }
}

/**
 * Docs as a sky around their root, from the outline's rows, each with its size: each branch its share of the turn, by the docs at its
 * ends, those strewn from near the middle to the edge, so many fill the room a ring of them would leave empty; a doc that holds others
 * between them and the root. The first row is the middle, where it holds any.
 */
export function galaxy(rows: readonly { depth: number; r: number }[]): At[] {
  const ends = rows.map((r, i) => (rows[i + 1]?.depth ?? 0) <= r.depth);
  const n = ends.filter(Boolean).length;
  const far = Math.max(130, EACH * Math.sqrt(n / (Math.PI * (1 - IN ** 2))));
  let k = 0;
  // Its first end and its last, by their turn
  const span = rows.map(() => [0, 0] as [number, number]);
  const open: number[] = [];
  rows.forEach(({ depth }, i) => {
    open.length = depth;
    open.push(i);
    span[i]![0] = k;
    if (ends[i]) {
      for (const j of open) {
        span[j]![1] = k;
      }
      k++;
    }
  });
  const all = rows.map(({ depth, r }, i) => {
    if (i === 0 && !ends[0]) {
      return { x: 0, y: 0, r };
    }
    const [from, to] = span[i]!;
    const turn = ((from + to) / 2 / n) * 2 * Math.PI;
    const out = ends[i]
      ? n > 6
        ? IN + (1 - IN) * ((from * STEP) % 1)
        : 1
      : (IN * 0.62 * depth) / (depth + 0.4);
    return { x: Math.cos(turn) * out * far, y: Math.sin(turn) * out * far, r };
  });
  apart(all);
  return all.map(({ x, y }) => ({ x, y }));
}

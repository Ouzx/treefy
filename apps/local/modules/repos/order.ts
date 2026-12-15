import { dirname, join } from "node:path";

import type { Placed } from "../../app/types";

/** Where your order of the repos is kept: their folders, beside the list of the repos connected, out of any repo. */
export const orderFile = (list: string) => join(dirname(list), "order.json");

/**
 * The repos served in your order: each by its folder's place in the order kept, the ones it doesn't name after, as served; each with
 * the served repo it's a submodule of, by `sup`, its superproject's folder, as deep as submodules go.
 */
export function orderOf(
  served: readonly { name: string; top: string; sup: string }[],
  kept: readonly string[]
): Placed[] {
  const rank = (top: string) => {
    const i = kept.indexOf(top);
    return i === -1 ? kept.length : i;
  };
  return served
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r.top) - rank(b.r.top) || a.i - b.i)
    .map(({ r }) => {
      const parent = r.sup && served.find((x) => x.top === r.sup)?.name;
      return { name: r.name, ...(parent && { parent }) };
    });
}

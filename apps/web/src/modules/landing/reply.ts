import { railsOf } from "@/modules/landing/rails.ts";

/**
 * A tree as the Claude plugin lets you use it (ReplyTree.astro, live; docs/reply.md): a step's badge, or the dot of a node with none,
 * folds it, its dot ringed and what it hides counted, ± when a change is inside; a press anywhere else on a row highlights it, one
 * row a tree, and a press on it again clears it; a filter keeps its marker's lines and the lines above them, opened when it is
 * picked, folds held as in the plugin; All is the whole tree, and the picked filter pressed again is All. A marker's pill on a row
 * filters by it too, and names its legend under the pointer (mod/view.tsx, the plugin round of 2026-11-30). The rails are drawn
 * again for the rows that show, so a line ends at the last of them.
 */
const depthOf = (row: HTMLElement) => Number(row.dataset.depth);
const markersOf = (row: HTMLElement) =>
  new Set((row.dataset.markers ?? "").split(" ").filter(Boolean));
/** The column a rail line stands in, from its class (k0, k1, …). */
const columnOf = (line: Element) =>
  Number(/\bk(?<k>\d+)\b/u.exec(line.className)?.groups?.k);

const bind = (tree: HTMLElement) => {
  const rows = [...tree.querySelectorAll<HTMLElement>(".rp-row")];
  const shut = new Set<HTMLElement>();
  let filter = "";
  const filters = tree.querySelector("[data-filter]") !== null;

  /** The rows a row holds: the ones after it that sit deeper. */
  const under = (row: HTMLElement) => {
    const from = rows.indexOf(row) + 1;
    const end = rows.findIndex(
      (other, i) => i >= from && depthOf(other) <= depthOf(row)
    );
    return rows.slice(from, end === -1 ? rows.length : end);
  };
  /** The rows above a row, up to the root. */
  const above = (row: HTMLElement) => {
    const out: HTMLElement[] = [];
    let depth = depthOf(row);
    for (const other of rows.slice(0, rows.indexOf(row)).toReversed()) {
      if (depthOf(other) < depth) {
        out.push(other);
        depth = depthOf(other);
      }
    }
    return out;
  };

  const draw = () => {
    const hits = rows.filter((row) => markersOf(row).has(filter));
    const hidden = new Set([...shut].flatMap(under));
    // A fold holds under a filter too, as in the plugin: picking one opens only the lines above its hits
    const shown = new Set(
      (filter ? [...hits, ...hits.flatMap(above)] : rows).filter(
        (row) => !hidden.has(row)
      )
    );
    for (const row of rows) {
      const on = shown.has(row);
      row.classList.toggle("gone", !on);
      row.inert = !on;
    }
    const visible = rows.filter((row) => shown.has(row));
    const rails = railsOf(visible.map(depthOf));
    for (const [i, row] of visible.entries()) {
      const rail = rails[i];
      if (!rail) {
        continue;
      }
      const closed = shut.has(row);
      const changed = closed && under(row).some((each) => each.dataset.diff);
      const pass = new Set(rail.pass);
      for (const line of row.querySelectorAll<HTMLElement>(".rp-v")) {
        line.classList.toggle("on", pass.has(columnOf(line)));
      }
      row.querySelector(".rp-own")?.classList.toggle("on", !rail.last);
      row.querySelector(".rp-down")?.classList.toggle("on", rail.kids);
      row.classList.toggle("shut", closed);
      row.classList.toggle("inside", changed);
      row
        .querySelector(".rp-fold")
        ?.setAttribute("aria-expanded", String(!closed));
      const count = row.querySelector<HTMLElement>(".rp-count");
      if (count) {
        count.textContent = closed ? `+${under(row).length}` : "";
        if (changed) {
          const mark = document.createElement("b");
          mark.textContent = "±";
          count.append(mark);
        }
      }
    }
  };

  tree.addEventListener("click", (event) => {
    const target = event.target as Element;
    const fold = target.closest<HTMLElement>(".rp-fold");
    const pick = target.closest<HTMLElement>("[data-filter]");
    const pill = filters
      ? target.closest<HTMLElement>(".rp-row .rp-pill[data-marker]")
      : null;
    if (fold) {
      const row = fold.closest<HTMLElement>(".rp-row");
      if (row) {
        if (!shut.delete(row)) {
          shut.add(row);
        }
        draw();
      }
    } else if (pick || pill) {
      const asked = pick?.dataset.filter ?? pill?.dataset.marker ?? "";
      filter = asked === filter ? "" : asked;
      for (const hit of rows.filter((row) => markersOf(row).has(filter))) {
        for (const up of above(hit)) {
          shut.delete(up);
        }
      }
      for (const each of tree.querySelectorAll<HTMLElement>("[data-filter]")) {
        each.setAttribute(
          "aria-pressed",
          String((each.dataset.filter ?? "") === filter)
        );
      }
      draw();
    } else if (target.closest(".rp-in")) {
      const row = target.closest<HTMLElement>(".rp-row");
      const on = !row?.classList.contains("at");
      for (const each of rows) {
        each.classList.toggle("at", each === row && on);
      }
    }
  });

  const tip = document.createElement("span");
  tip.className = "rp-tip";
  tip.setAttribute("aria-hidden", "true");
  tree.append(tip);
  tree.addEventListener("pointerover", (event) => {
    const pill = (event.target as Element).closest<HTMLElement>(
      ".rp-row .rp-pill[data-tip]"
    );
    tip.classList.toggle("on", Boolean(pill));
    if (!pill) {
      return;
    }
    const box = tree.getBoundingClientRect();
    const at = pill.getBoundingClientRect();
    tip.textContent = pill.dataset.tip ?? "";
    tip.style.left = `${at.left + at.width / 2 - box.left}px`;
    tip.style.top = `${at.top - box.top}px`;
  });
  tree.addEventListener("pointerleave", () => tip.classList.remove("on"));
};

for (const tree of document.querySelectorAll<HTMLElement>(
  ".rtree[data-reply]"
)) {
  bind(tree);
}

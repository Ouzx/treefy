import { railsOf } from "@/modules/landing/rails.ts";

/**
 * A tree as the Claude plugin lets you use it (ReplyTree.astro, live; docs/reply.md): a step's badge, or the dot of a node with none,
 * folds it, its dot ringed and what it hides counted, ± when a change is inside; a press anywhere on a row marks it as where you
 * read, one row a tree, and again clears it; a filter keeps its marker's lines and the lines above them, open, and All the whole
 * tree. The rails are drawn again for the rows that show, so a line ends at the last of them.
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
    const shown = filter
      ? new Set([...hits, ...hits.flatMap(above)])
      : new Set(rows.filter((row) => !hidden.has(row)));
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
      const closed = !filter && shut.has(row);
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
    const mark = target.closest<HTMLElement>(".rp-mark");
    const pick = target.closest<HTMLElement>("[data-filter]");
    if (fold) {
      const row = fold.closest<HTMLElement>(".rp-row");
      if (row) {
        if (!shut.delete(row)) {
          shut.add(row);
        }
        draw();
      }
    } else if (mark) {
      const row = mark.closest<HTMLElement>(".rp-row");
      const on = !row?.classList.contains("at");
      for (const each of rows) {
        const at = each === row && on;
        each.classList.toggle("at", at);
        each
          .querySelector(".rp-mark")
          ?.setAttribute("aria-pressed", String(at));
      }
    } else if (pick) {
      const asked = pick.dataset.filter ?? "";
      filter = asked === filter ? "" : asked;
      for (const each of tree.querySelectorAll<HTMLElement>("[data-filter]")) {
        each.setAttribute(
          "aria-pressed",
          String((each.dataset.filter ?? "") === filter)
        );
      }
      draw();
    }
  });
};

for (const tree of document.querySelectorAll<HTMLElement>(
  ".rtree[data-reply]"
)) {
  bind(tree);
}

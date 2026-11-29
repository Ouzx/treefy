/**
 * A tree is one tab stop, as the ARIA tree pattern has it: the arrows move between its rows (ArrowDown and ArrowUp, Home and End),
 * and in a tree that folds, ArrowRight unfolds a row and ArrowLeft folds it or goes to its parent. Each demo handles Enter itself.
 */
const MOVES = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

const rowsOf = (tree: HTMLElement) =>
  [...tree.querySelectorAll<HTMLElement>(".grp[tabindex]")].filter(
    (row) => !row.classList.contains("gone")
  );

const focus = (tree: HTMLElement, row: HTMLElement | undefined) => {
  if (!row) {
    return;
  }
  for (const other of tree.querySelectorAll<HTMLElement>(".grp[tabindex]")) {
    other.tabIndex = other === row ? 0 : -1;
  }
  row.focus();
};

const next = (rows: HTMLElement[], row: HTMLElement, key: string) => {
  const at = rows.indexOf(row);
  if (key === "Home") {
    return rows[0];
  }
  if (key === "End") {
    return rows.at(-1);
  }
  return rows[key === "ArrowDown" ? at + 1 : at - 1];
};

/** The row a folded child goes back to: the nearest row above it that sits higher. */
const parentOf = (rows: HTMLElement[], row: HTMLElement) => {
  const depth = Number(row.dataset.depth);
  return rows
    .slice(0, rows.indexOf(row))
    .findLast((other) => Number(other.dataset.depth) < depth);
};

for (const tree of document.querySelectorAll<HTMLElement>(".ftree")) {
  tree.addEventListener("keydown", (event) => {
    const row = (event.target as Element).closest<HTMLElement>(
      ".grp[tabindex]"
    );
    if (!row) {
      return;
    }
    const rows = rowsOf(tree);
    const open = row.getAttribute("aria-expanded");
    if (MOVES.has(event.key)) {
      event.preventDefault();
      focus(tree, next(rows, row, event.key));
    } else if (event.key === "ArrowRight" && open === "false") {
      event.preventDefault();
      row.click();
    } else if (event.key === "ArrowLeft" && open === "true") {
      event.preventDefault();
      row.click();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focus(tree, parentOf(rows, row));
    }
  });
  // A row picked with the mouse becomes the tree's tab stop too
  tree.addEventListener("click", (event) => {
    const row = (event.target as Element).closest<HTMLElement>(
      ".grp[tabindex]"
    );
    if (row) {
      for (const other of tree.querySelectorAll<HTMLElement>(
        ".grp[tabindex]"
      )) {
        other.tabIndex = other === row ? 0 : -1;
      }
    }
  });
}

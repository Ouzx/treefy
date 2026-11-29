const plural = (n: number, one: string) =>
  n ? `${n} ${one}${n === 1 ? "" : "s"}` : `no ${one}s`;

/** The status bar item: the open notes, the flags when there are any, and what a press does. */
export const statusOf = (open: number, flags: number) => ({
  text: `$(comment-discussion) ${open}${flags ? ` $(warning) ${flags}` : ""}`,
  tooltip: `treefy: ${plural(open, "open note")}, ${plural(flags, "flag")}. Open in treefy`,
});

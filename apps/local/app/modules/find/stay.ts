import { placeRoute } from "../../shared/from";
import { peek } from "../../shared/named";
import type { Peeked } from "../../shared/named";
import { model } from "../../shared/tree";
import { fill, go, project, reviews, route, shown } from "../../store";
import type { Route } from "../../store";
import { wide } from "../review/Panes";
import { showFile } from "./FindBar";

/** Opens something over the page, in its middle, as no control on the page named it. */
const over = (what: Peeked) =>
  void requestAnimationFrame(() => peek(what, document.createRange()));

/**
 * Goes to a place from anywhere, but never off a change being read, in Review, the Wizard or Diff (ADR-156): a changed file is its card
 * there, a flow the change touches its row in Review, another change the same view of it, and what the page doesn't hold, a file, a
 * symbol, a doc, opens in a card over it. A view, a PR or a project is where it is.
 */
export function stay(to: Route): void {
  const { view, entry } = route.value;
  const reads = view === "review" || view === "wizard" || view === "diff";
  if (!entry || !reads || to.view === "prs") {
    go(to);
    return;
  }
  if (to.entry && to.entry !== entry) {
    go(to.view === "review" ? { ...to, view } : to);
    return;
  }
  const review = reviews.value.get(shown.value ?? "");
  const at = { entry, side: to.side ?? ("head" as const) };
  const { file, line, symbol, doc } = to;
  if (file) {
    const here = () => over({ path: file, line, symbol, at });
    if (symbol) {
      here();
    } else {
      void showFile(file, line ? [line, to.to ?? line] : undefined).then(
        (has) => has || here()
      );
    }
    return;
  }
  // The change's message, in Review's own header
  if (view === "review" && to.mode === "pr") {
    fill({ mode: "pr" });
    return;
  }
  if (!doc) {
    go(to);
    return;
  }
  const changed = review?.docs.find((d) => d.path === doc);
  const flow = project.value?.catalog.flows.find((f) => f.path === doc);
  // Its id is one of the tree the route is of: the docs' as they are here, or the review's
  const tree = to.view === "docs" ? flow?.tree : (changed ?? flow)?.tree;
  const node = to.node && tree ? model(tree).names.get(to.node) : undefined;
  if (view === "review" && changed) {
    wide.value = false;
    go(placeRoute({ doc, node }, entry, { review }));
  } else {
    over({ doc, node, at });
  }
}

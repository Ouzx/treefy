import { titleOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo } from "preact/hooks";

import { FlowTree } from "../../shared/FlowTree";
import { prParts } from "../../shared/md";
import { prsHere } from "../../shared/prs";
import { model } from "../../shared/tree";
import { go, loadMessage, messages, route } from "../../store";
import { usePrBodies } from "./PrView";

/**
 * The trees a change's PRs and its agent's review message draw, in the place of the flow no doc has (ADR-144): an agent often draws
 * there what it left out of the docs. A code reference picks its change beside them, or opens its file where the change leaves it alone.
 * Where a flow explains some of it, or its PR draws none, the words it holds.
 */
export function SaidTrees({
  review,
  onFile,
  children,
}: {
  review: Review;
  onFile: (path: string) => void;
  children: ComponentChildren;
}) {
  const id = route.value.entry ?? "";
  const texts = usePrBodies(prsHere().get(id) ?? []);
  useEffect(() => void (id && loadMessage(id)), [id]);
  const said = [messages.value.get(id)?.text, ...texts];
  const trees = useMemo(
    () =>
      said.flatMap((text) =>
        prParts(text ?? "").flatMap((p) =>
          "tree" in p
            ? [{ name: titleOf(p.tree), tree: model(p.tree).tree }]
            : []
        )
      ),
    [said.join("\0")]
  );
  if (review.links.length || !trees.length) {
    return <>{children}</>;
  }
  return (
    <div class="saidtrees">
      <p>
        No tree doc explains this change yet, so here is what its PR draws. A
        file named in it goes to its change.
      </p>
      {trees.map(({ name, tree }, i) => (
        <div class="treecard" key={i} style={{ "--i": i }}>
          {name && <div class="tch">{name}</div>}
          <FlowTree
            tree={tree}
            full
            onRef={({ path, line, symbol }) => {
              // Written from its repo's top: in a workspace, the change has it under that repo's folder
              const f = review.files.find(
                (x) => x.path === path || x.path.endsWith(`/${path}`)
              );
              if (f) {
                onFile(f.path);
              } else {
                go({
                  view: "files",
                  file: path,
                  line,
                  symbol,
                  entry: id,
                  side: "head",
                });
              }
            }}
          />
        </div>
      ))}
    </div>
  );
}

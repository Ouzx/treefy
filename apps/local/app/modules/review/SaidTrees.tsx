import { titleOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo } from "preact/hooks";

import { FlowTree } from "../../shared/FlowTree";
import { prParts } from "../../shared/md";
import { openRef } from "../../shared/named";
import { prsHere } from "../../shared/prs";
import { model } from "../../shared/tree";
import { loadMessage, messages, route } from "../../store";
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
  const prs = prsHere().get(id) ?? [];
  const texts = usePrBodies(prs);
  useEffect(() => void (id && loadMessage(id)), [id]);
  // Each text with its repo: its trees name files from that repo's top; the review message's, from the workspace's or any of them
  const said = [
    { repo: "", text: messages.value.get(id)?.text },
    ...prs.map((p, i) => ({ repo: p.repo ?? "", text: texts[i] })),
  ];
  const trees = useMemo(
    () =>
      said.flatMap(({ repo, text }) =>
        prParts(text ?? "").flatMap((p) =>
          "tree" in p
            ? [{ name: titleOf(p.tree), repo, tree: model(p.tree).tree }]
            : []
        )
      ),
    [JSON.stringify(said)]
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
      {trees.map(({ name, repo, tree }, i) => (
        <div class="treecard" key={i} style={{ "--i": i }}>
          {name && <div class="tch">{name}</div>}
          <FlowTree
            tree={tree}
            full
            onRef={({ path, line, symbol }) => {
              const own =
                repo && !path.startsWith(`${repo}/`) ? `${repo}/${path}` : path;
              const f =
                review.files.find((x) => x.path === own) ??
                (repo
                  ? undefined
                  : review.files.find((x) => x.path.endsWith(`/${path}`)));
              if (f) {
                onFile(f.path);
              } else {
                void openRef(
                  repo ? `${repo}/.` : ".",
                  { path, line, symbol },
                  { entry: id, side: "head" },
                  review
                );
              }
            }}
          />
        </div>
      ))}
    </div>
  );
}

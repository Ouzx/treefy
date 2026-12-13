import type { Catalog, Review } from "@treefy/core";
import { useState } from "preact/hooks";

import { Badge } from "../../shared/bits";
import { model } from "../../shared/tree";
import { plural, zoomOf } from "../../shared/util";
import type { lighting } from "./stars";

/** The tip of the doc under the pointer, beside it; it alone draws again as the pointer moves. */
export function DocTip({
  api,
  stage,
  ...rest
}: {
  api: { current?: (path?: string, e?: PointerEvent) => void };
  stage: { current: HTMLDivElement | null };
  cat: Catalog;
  lit: ReturnType<typeof lighting>;
  review?: Review;
}) {
  const [at, setAt] = useState<{ path: string; x: number; y: number }>();
  api.current = (path, e) => {
    const [b, z] = [stage.current?.getBoundingClientRect(), zoomOf()];
    setAt(
      path && e && b
        ? { path, x: (e.clientX - b.left) / z, y: (e.clientY - b.top) / z }
        : undefined
    );
  };
  return at ? (
    <Tip {...at} w={stage.current?.clientWidth ?? 0} {...rest} />
  ) : null;
}

function Tip({
  path,
  x,
  y,
  w,
  cat,
  lit,
  review,
}: {
  path: string;
  x: number;
  y: number;
  w: number;
  cat: Catalog;
  lit: ReturnType<typeof lighting>;
  review?: Review;
}) {
  const f = cat.flows.find((x) => x.path === path);
  const l = lit.docs.get(path);
  const tones = { add: 0, del: 0, flag: 0 };
  for (const n of l?.nodes ?? []) {
    if (n.tone) {
      tones[n.tone]++;
    }
  }
  const nodes = l?.nodes.length ?? (f?.tree ? model(f.tree).order.length : 0);
  const left = x + 260 > w ? x - 250 : x + 16;
  return (
    <div class="tip" style={{ left: `${left}px`, top: `${y + 14}px` }}>
      <div class="t">{f?.title ?? path}</div>
      <div class="p">{path}</div>
      <div class="row">
        <Badge>{plural(nodes, "node")}</Badge>
        {f?.attach.length ? (
          <Badge tone="purple">attaches {f.attach.length}</Badge>
        ) : null}
        {l && l.status !== "unchanged" && (
          <Badge tone="amber">{l.status}</Badge>
        )}
        {tones.add ? <Badge tone="green">+{tones.add}</Badge> : null}
        {tones.del ? <Badge tone="red">−{tones.del}</Badge> : null}
        {tones.flag ? (
          <Badge tone="amber">{plural(tones.flag, "flag")}</Badge>
        ) : null}
      </div>
      <div
        class="faint"
        style={{ marginTop: "8px", fontSize: "var(--text-sm)" }}
      >
        {review && l
          ? "Press to read it, twice to review this flow"
          : "Press to read it"}
      </div>
    </div>
  );
}

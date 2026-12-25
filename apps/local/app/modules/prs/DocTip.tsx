import type { Catalog } from "@treefy/core";
import { useState } from "preact/hooks";

import { zoomOf } from "../../shared/util";

/** Which doc is under the pointer, beside it: its name, which a map seen from far leaves out; it alone draws again as the pointer moves. */
export function DocTip({
  api,
  stage,
  cat,
}: {
  api: { current?: (path?: string, e?: PointerEvent) => void };
  stage: { current: HTMLDivElement | null };
  cat: Catalog;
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
  if (!at) {
    return null;
  }
  const { path, x, y } = at;
  const wide = stage.current?.clientWidth ?? 0;
  return (
    <div
      class="tip"
      style={{
        left: `${x + 260 > wide ? x - 250 : x + 16}px`,
        top: `${y + 14}px`,
      }}
    >
      <div class="t">{cat.flows.find((f) => f.path === path)?.title}</div>
      <div class="p">{path}</div>
    </div>
  );
}

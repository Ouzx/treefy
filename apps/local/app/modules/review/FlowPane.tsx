import { useMemo, useState } from "preact/hooks";

import { Badge, Seg } from "../../shared/bits";
import { hk } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { nodeCalls } from "../../shared/first";
import { FlowTree } from "../../shared/FlowTree";
import type { Decor } from "../../shared/FlowTree";
import { X } from "../../shared/icons";
import { shareOf, stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { render as md } from "../../shared/md";
import { openRef } from "../../shared/named";
import { rootOf } from "../../shared/tree";
import { toggle } from "../../shared/util";
import {
  active,
  marks,
  notes,
  notesOn,
  prereviews,
  project,
  route,
  toast,
  writeNote,
  reviews,
} from "../../store";
import { resolveDoc } from "../docs/Docs";

/** The flow: the doc's tree as blocks, each node's review state, its chips, and what opens under it. */
export function FlowPane({
  v,
  u,
  sel,
  linked,
  closed,
  setClosed,
  onPress,
  onCheck,
  onOpenDoc,
}: {
  v: DocView;
  u: Units;
  sel?: string;
  linked: ReadonlySet<string>;
  closed: ReadonlySet<string>;
  setClosed: (f: (c: ReadonlySet<string>) => ReadonlySet<string>) => void;
  onPress: (id: string) => void;
  onCheck: (id: string) => void;
  onOpenDoc: (doc: string) => void;
}) {
  const p = project.value!;
  const m = marks.value;
  const open = notes.value;
  const changed = useMemo(() => new Set(v.changed), [v]);
  const codes = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const l of v.links) {
      out.set(l.node, (out.get(l.node) ?? new Set()).add(hk(l.file, l.hunk)));
    }
    return out;
  }, [v]);
  const pre = prereviews.value.get(active.value ?? "");
  const root = rootOf(v.m.order);
  const decor = (id: string): Decor => {
    const sec = v.sections.get(id);
    const keys = u.node.get(`${v.doc.path}#${id}`);
    // The root stands for its whole flow: its check is the flow's
    const mine = id === root ? u.doc.get(v.doc.path) : keys;
    return {
      // Must read: shown where it starts, and on each node under it with something to review
      must:
        v.must.has(id) &&
        (!!keys || !v.must.has(id.split(".").slice(0, -1).join("."))),
      calls: nodeCalls(pre, v.doc.path, v.m.names.get(id) ?? id),
      state: stateOf(mine, m),
      share: shareOf(mine, m),
      changed: changed.has(id),
      section: sec && { changed: !!sec.change },
      flags: v.flags.get(id)?.length,
      codes: codes.get(id)?.size,
      notes: notesOn(open, { doc: v.doc.path, node: v.m.names.get(id) ?? id })
        .length,
      hidden: closed.has(id)
        ? v.m.order.filter((x) => x.startsWith(`${id}.`)).length
        : 0,
    };
  };
  return (
    <>
      <FlowTree
        tree={v.m.tree}
        doc={v.doc.path}
        closed={closed}
        sel={sel}
        linked={linked}
        decor={decor}
        onPress={onPress}
        onFold={(id) => setClosed((c) => toggle(c, id))}
        onCheck={onCheck}
        onComment={(id) =>
          writeNote({ doc: v.doc.path, node: v.m.names.get(id) ?? id })
        }
        onRef={(pl) =>
          void openRef(
            v.doc.path,
            pl,
            { entry: route.value.entry, side: "head" },
            reviews.value.get(route.value.entry ?? "")
          )
        }
        onWiki={(l) => {
          const to = resolveDoc(p.catalog, l.doc);
          if (to) {
            onOpenDoc(to);
          } else {
            toast(`No tree doc named ${l.doc}`);
          }
        }}
      />
      {v.loose.length > 0 && (
        <div style={{ padding: "0 16px 20px" }}>
          {v.loose.map((s) => (
            <Section
              key={s.heading}
              heading={s.heading || "(under the tree)"}
              lines={s.lines}
              change={s.change}
            />
          ))}
        </div>
      )}
    </>
  );
}

export function Section({
  heading,
  lines,
  change,
  onClose,
}: {
  heading: string;
  lines: string[];
  change?: string;
  onClose?: () => void;
}) {
  // A section added whole reads better as text; a changed or removed one as its diff
  const [as, setAs] = useState<"diff" | "read">(
    change === "~" || change === "-" ? "diff" : "read"
  );
  const after = lines
    .filter((l) => l[0] !== "-")
    .map((l) => l.slice(1))
    .join("\n");
  return (
    <div class="section" onClick={(e) => e.stopPropagation()}>
      <div class="sh">
        <span>§ {heading}</span>
        {change && (
          <Badge
            tone={change === "+" ? "green" : change === "-" ? "red" : "amber"}
          >
            {change === "+" ? "added" : change === "-" ? "removed" : "changed"}
          </Badge>
        )}
        <Seg
          value={as}
          onChange={setAs}
          options={[
            { value: "read", label: "Read" },
            { value: "diff", label: "Diff" },
          ]}
        />
        {onClose && (
          <button
            type="button"
            class="iconbtn"
            style={{ width: "24px", height: "24px" }}
            onClick={onClose}
            aria-label="Close the section"
          >
            <X size={14} />
          </button>
        )}
      </div>
      <div class="sb">
        {as === "read" ? (
          <div
            class="prose"
            style={{ marginTop: 0, fontSize: "var(--text-base)" }}
            dangerouslySetInnerHTML={{ __html: md(after) }}
          />
        ) : (
          <pre class="sd">
            {lines.map((l, i) => (
              <span
                key={i}
                class={`l ${l[0] === "+" ? "add" : l[0] === "-" ? "del" : ""}`}
              >
                {l.slice(1) || " "}
              </span>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}

import type { Review } from "@treefy/core";
import { Fragment } from "preact";
import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";

import { Empty } from "../../shared/bits";
import { hk } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { TreeLine } from "../../shared/FlowTree";
import { Alert, Grid } from "../../shared/icons";
import { count, stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { groups } from "../../shared/tree";
import { store as kept, plural, splitPath } from "../../shared/util";
import { marks, patch, project } from "../../store";
import { docRows, LOOSE } from "./Review";

/**
 * The map: each flow drawn as its tree, only the nodes the change touches and the ones above them, against the changed files.
 * A cell counts the changes a node explains in a file; it turns green once they are reviewed.
 */
export function MapView({
  review,
  views,
  u,
}: {
  review: Review;
  views: DocView[];
  u: Units;
}) {
  const p = project.value!;
  const m = marks.value;
  const rows = useMemo(() => docRows(p.catalog, review), [p, review]);
  const shown = useMemo(() => {
    const rank = new Map(rows.map((x, i) => [x.path, i]));
    return [...views]
      .sort(
        (a, b) => (rank.get(a.doc.path) ?? 1e9) - (rank.get(b.doc.path) ?? 1e9)
      )
      .filter((v) => v.changed.length || v.links.length);
  }, [views, rows]);
  const files = review.files;
  const cells = useMemo(() => {
    const out = new Map<string, { hunks: Set<number>; symbol: boolean }>();
    for (const l of review.links) {
      const k = `${l.doc}#${l.node}|${l.file}`;
      const c = out.get(k) ?? { hunks: new Set(), symbol: false };
      c.hunks.add(l.hunk);
      if (l.by === "symbol") {
        c.symbol = true;
      }
      out.set(k, c);
    }
    return out;
  }, [review]);
  const looseBy = useMemo(() => {
    const linked = new Set(review.links.map((l) => hk(l.file, l.hunk)));
    return new Map(
      files.map((f) => [
        f.path,
        (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).filter(
          (i) => !linked.has(hk(f.path, i))
        ),
      ])
    );
  }, [review, files]);
  const marked = (file: string, hunks: Iterable<number>) =>
    [...hunks].every((i) => m.has(u.change.get(hk(file, i)) ?? ""));
  if (!files.length || !shown.length) {
    return (
      <Empty icon={<Grid />} title="Nothing to map">
        The map puts each flow's nodes against the files they explain. This
        change has {files.length ? "no flow nodes" : "no code"} to map.
      </Empty>
    );
  }
  const pick = (doc: string, node?: string, file?: string, hunk?: number) =>
    patch({ mode: "split", doc, node, file, hunk });
  const allLoose = [...looseBy.values()].some((l) => l.length);
  return (
    <div class="map">
      <ViewHelp
        id="map"
        what={
          <>
            Which part of each flow explains which changed file. Rows are the
            nodes of the flows this change touches, with the nodes above them;
            columns are the changed files; a number counts the changes that node
            explains in that file.
          </>
        }
        steps={[
          <>
            Read down a file's column: the flows its changes belong to. A file
            under many nodes is doing many things.
          </>,
          <>Read along a node's row: the code that part of the flow touches.</>,
          <>
            The last row is code no node explains: each wants a node, or an
            answer in Flags.
          </>,
          <>
            Press a number to review those changes; it turns green as you check
            them.
          </>,
        ]}
      />
      <div class="map-intro">
        <span class="legend2">
          <span class="mpill symbol">2</span> by symbol{" "}
          <span class="mpill path">1</span> by path{" "}
          <span class="mpill done">1</span> reviewed{" "}
          <span class="mpill warn">1</span> no node
        </span>
      </div>
      <div class="mapwrap">
        <table class="mtable2">
          <thead>
            <tr>
              <th class="corner">
                {plural(shown.length, "flow")} · {plural(files.length, "file")}
              </th>
              {files.map((f) => {
                const { dir, name: base } = splitPath(f.path);
                return (
                  <th key={f.path} class="fcol" title={f.path}>
                    <span class="d">
                      {dir.split("/").slice(-3, -1).join("/") || " "}
                    </span>
                    <span class="n">{base}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((v) => {
              const rel = new Set(
                v.m.order.filter(
                  (id) =>
                    v.changed.includes(id) || v.links.some((l) => l.node === id)
                )
              );
              const keep = (id: string) =>
                [...rel].some((x) => x === id || x.startsWith(`${id}.`));
              const keys = u.doc.get(v.doc.path) ?? [];
              return (
                <Fragment key={v.doc.path}>
                  <tr class="mdoc">
                    <th colSpan={files.length + 1}>
                      <button type="button" onClick={() => pick(v.doc.path)}>
                        {v.doc.title}
                      </button>
                      <span class="mono faint">{v.doc.path}</span>
                      {keys.length > 0 && (
                        <span class="num faint">
                          {count(keys, m)}/{keys.length} reviewed
                        </span>
                      )}
                    </th>
                  </tr>
                  {groups(v.m.tree, new Set(), keep).map((g) => {
                    const st = stateOf(u.node.get(`${v.doc.path}#${g.id}`), m);
                    const unbacked = v.flags
                      .get(g.id)
                      ?.some((f) => f.kind === "unbacked");
                    return (
                      <tr
                        key={g.id}
                        class={`mrow2 ${rel.has(g.id) ? "" : "anc"}`}
                      >
                        <th class="ftree modern dense">
                          <TreeLine
                            g={g}
                            d={{
                              state: st === "done" ? "done" : undefined,
                              changed: v.changed.includes(g.id),
                              codes: v.links.some((l) => l.node === g.id)
                                ? 1
                                : 0,
                            }}
                            onPress={() => pick(v.doc.path, g.id)}
                          />
                          {unbacked && (
                            <span
                              class="dot amber"
                              title="Changed with no code behind it"
                            />
                          )}
                        </th>
                        {files.map((f) => {
                          const c = cells.get(
                            `${v.doc.path}#${g.id}|${f.path}`
                          );
                          return (
                            <td key={f.path}>
                              {c && (
                                <button
                                  type="button"
                                  class={`mpill ${marked(f.path, c.hunks) ? "done" : c.symbol ? "symbol" : "path"}`}
                                  title={`${v.m.names.get(g.id)} · ${f.path}`}
                                  onClick={() =>
                                    pick(
                                      v.doc.path,
                                      g.id,
                                      f.path,
                                      [...c.hunks][0]
                                    )
                                  }
                                >
                                  {c.hunks.size}
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
            {allLoose && (
              <tr class="mloose2">
                <th>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        mode: "split",
                        doc: LOOSE,
                        node: undefined,
                        file: undefined,
                        hunk: undefined,
                      })
                    }
                  >
                    <Alert size={13} /> Code no node explains
                  </button>
                </th>
                {files.map((f) => {
                  const l = looseBy.get(f.path) ?? [];
                  return (
                    <td key={f.path}>
                      {l.length > 0 && (
                        <button
                          type="button"
                          class={`mpill ${marked(f.path, l) ? "done" : "warn"}`}
                          onClick={() =>
                            patch({
                              mode: "split",
                              doc: LOOSE,
                              node: undefined,
                              file: f.path,
                              hunk: l[0],
                            })
                          }
                        >
                          {l.length}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th>Reviewed</th>
              {files.map((f) => {
                const keys = (
                  f.hunks.length ? f.hunks.map((_, i) => i) : [-1]
                ).flatMap((i) => u.change.get(hk(f.path, i)) ?? []);
                const k = count(keys, m);
                return (
                  <td
                    key={f.path}
                    class={`num ${k === keys.length ? "ok" : ""}`}
                  >
                    {k}/{keys.length}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** What a view is for and how to use it, in a block that folds away and stays folded in this browser. */
export function ViewHelp({
  id,
  what,
  steps,
}: {
  id: string;
  what: ComponentChildren;
  steps: ComponentChildren[];
}) {
  const key = `treefy:help:${id}`;
  return (
    <details
      class="vhelp"
      open={kept.get(key, true)}
      onToggle={(e) =>
        kept.set(key, (e.currentTarget as HTMLDetailsElement).open)
      }
    >
      <summary>What this is, and how to use it</summary>
      <p>{what}</p>
      <ol>
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    </details>
  );
}

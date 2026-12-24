import type { Review } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { Empty, Seg } from "../../shared/bits";
import { hk } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { checkedAll } from "../../shared/first";
import { Check, FileIcon, PanelRight } from "../../shared/icons";
import { filesDone, filesOf, shareOf, stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import type { Noise } from "../../shared/noise";
import { hidden, NoiseMenu } from "../../shared/NoiseMenu";
import { Keys, tip } from "../../shared/Tip";
import { rootOf } from "../../shared/tree";
import { plural } from "../../shared/util";
import { marks } from "../../store";
import { cardsOf } from "./cards";
import type { Item, Scope } from "./cards";
import { ChangeCard } from "./ChangeCard";
import { NodeCard } from "./NodeCard";
import { AllButton, checkAll, short } from "./Review";

/** The changes for what is picked: a node's, a flow's, a file's, the loose ones, or all; each with its check. */
export function ChangesPane({
  review,
  views,
  cur,
  u,
  scope,
  items,
  listed,
  node,
  file,
  sel,
  wide,
  titles,
  onWide,
  onBack,
  onPick,
  onCheck,
  onCheckNode,
  onPickNode,
  onNode,
  showFiles,
  onFiles,
  noise,
}: {
  review: Review;
  views: DocView[];
  cur?: DocView;
  u: Units;
  scope: Scope;
  items: Item[];
  /** The list before the filter, and the noise in it, by kind. */
  listed: Item[];
  noise: Record<Noise, number>;
  node?: string;
  file?: string;
  sel?: string;
  wide: boolean;
  titles: ReadonlyMap<string, string>;
  onWide: (w: boolean) => void;
  onBack: () => void;
  onPick: (it: Item) => void;
  onCheck: (it: Item) => void;
  /** A node's own check, as its tree row has it; the root's, its flow's. */
  onCheckNode: (id: string) => void;
  onPickNode: () => void;
  onNode: (doc: string, id: string) => void;
  showFiles: boolean;
  onFiles: () => void;
}) {
  const m = marks.value;
  const keys = items.flatMap((x) => u.change.get(x.key) ?? []);
  const all = listed.flatMap((x) => u.change.get(x.key) ?? []);
  const off = listed.length - items.length;
  // Files, as the header counts them: the changes listed here, by file, a file done once each of them is
  const byFile = filesOf(
    items.map((x) => ({ path: x.f.path, mark: u.change.get(x.key) }))
  );
  const done = filesDone(byFile, m);
  const label =
    node === undefined ? undefined : short(cur?.m.names.get(node) ?? node);
  const root = cur && node !== undefined && node === rootOf(cur.m.order);
  // The node card always holds the node's own check, as its tree row does: the root's is its flow's
  const own =
    cur && node !== undefined
      ? root
        ? u.doc.get(cur.doc.path)
        : u.node.get(`${cur.doc.path}#${node}`)
      : undefined;
  const under =
    cur && node !== undefined && !root && !items.length
      ? new Set(
          cur.links
            .filter((l) => l.node.startsWith(`${node}.`))
            .map((l) => hk(l.file, l.hunk))
        ).size
      : 0;
  const title =
    scope === "node"
      ? label
      : scope === "flow"
        ? (cur?.doc.title ?? "This flow")
        : scope === "file"
          ? file
          : scope === "loose"
            ? "Code no node explains"
            : "All changes";
  const names = useMemo(
    () => new Map(views.map((v) => [v.doc.path, v.m.names])),
    [views]
  );
  return (
    <>
      <div class="phead">
        <div class="pt">
          <div class="t" title={title}>
            {scope === "file" ? <span class="mono">{title}</span> : title}
          </div>
          <div class="p">
            {scope === "node"
              ? root
                ? "everything its flow explains, in its order"
                : "what this node explains"
              : scope === "flow"
                ? "everything this flow explains, in its order"
                : scope === "file"
                  ? "every change in this file"
                  : scope === "loose"
                    ? "changes no tree doc names"
                    : u.must.size
                      ? "every change, must-read first, then by file"
                      : "every change, by file"}
            {items.length > 0 &&
              ` · ${done}/${plural(byFile.size, "file")} reviewed`}
          </div>
        </div>
        <div class="r">
          {scope === "file" && !wide && (
            <button
              type="button"
              class="btn small ghost"
              onClick={onBack}
              {...tip("Back to what the flow picked", "close")}
            >
              Back
            </button>
          )}
          {scope !== "loose" && (
            <Seg
              value={wide ? "all" : "sel"}
              onChange={(v) => onWide(v === "all")}
              options={[
                { value: "sel", label: "Picked" },
                { value: "all", label: "All" },
              ]}
            />
          )}
          {listed.length > 1 && (
            <AllButton
              done={checkedAll(all, u.must, m)}
              held={all.filter((k) => u.must.has(k) && !m.has(k)).length}
              what="every change listed here"
              // With a node picked, the keys take the node's changes, whatever else is listed
              keyed={node === undefined || scope === "node"}
              onClick={() => checkAll(all, keys, u, titles)}
            />
          )}
          <NoiseMenu counts={noise} off={off} what="changes" />
          <button
            type="button"
            class="iconbtn ptoggle"
            onClick={onFiles}
            aria-pressed={showFiles}
            aria-label="The changed files' panel"
            {...tip(
              showFiles
                ? "The changed files' panel is on: hide it"
                : "Show the changed files' panel",
              "rightPanel"
            )}
          >
            <PanelRight />
          </button>
        </div>
      </div>
      {scope === "node" && cur && node !== undefined && (
        <NodeCard
          v={cur}
          id={node}
          has={items.length > 0}
          sel={sel === undefined}
          onPick={onPickNode}
          check={
            own?.length
              ? {
                  state: stateOf(own, m)!,
                  share: shareOf(own, m),
                  onCheck: () => onCheckNode(node),
                }
              : undefined
          }
        />
      )}
      {under > 0 && (
        <div class="ncunder faint">
          {own?.length
            ? "No code of its own: its check marks its own lines. "
            : "No code of its own. "}
          The nodes under it explain {plural(under, "change")}, and{" "}
          <Keys k="down" /> walks them.
        </div>
      )}
      {items.length ? (
        <div class="chglist">
          {cardsOf(items).map(({ its, lead }) => (
            <ChangeCard
              key={its[0]!.key}
              its={its}
              review={review}
              u={u}
              names={names}
              titles={titles}
              cur={cur}
              sel={its.some((x) => x.key === sel)}
              lead={lead}
              skip={
                scope === "node" && cur && node !== undefined
                  ? {
                      doc: cur.doc.path,
                      node: names.get(cur.doc.path)?.get(node) ?? node,
                    }
                  : undefined
              }
              here={
                scope === "node" && cur && node !== undefined
                  ? { doc: cur.doc.path, id: node }
                  : undefined
              }
              onPick={() => onPick(its.find((x) => x.key === sel) ?? its[0]!)}
              onCheck={() => onCheck(its[0]!)}
              onNode={onNode}
            />
          ))}
        </div>
      ) : off ? (
        <Empty
          icon={<Check size={20} />}
          title={`${plural(off, "change")} hidden`}
        >
          The filter hides everything listed here.{" "}
          <button
            type="button"
            class="linkish"
            onClick={() => (hidden.value = [])}
          >
            Show everything
          </button>
        </Empty>
      ) : scope === "node" ? null : (
        <Empty
          icon={<FileIcon />}
          title={
            review.files.length ? "No code changes here" : "No code changed"
          }
        >
          {scope === "flow" && cur
            ? cur.changed.length
              ? "This flow changed in its doc only. Pick a node to read its section."
              : "No node of this flow explains a change. Pick a node to see the code it names."
            : review.files.length
              ? "Nothing to list for this pick."
              : "This change only touches tree docs."}
        </Empty>
      )}
    </>
  );
}

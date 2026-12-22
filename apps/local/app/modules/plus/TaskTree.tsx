import type { Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { hk, docView } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { CheckButton, FlowTree } from "../../shared/FlowTree";
import type { Decor } from "../../shared/FlowTree";
import { Message, PathIcon } from "../../shared/icons";
import { shareOf, stateOf, units } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import {
  bareOf,
  flowsOf,
  needCount,
  needsOf,
  touchedIn,
} from "../../shared/needs";
import type { Bare, Needs } from "../../shared/needs";
import { asked, excusedIn, explainAsk } from "../../shared/prs";
import { plural, splitPath } from "../../shared/util";
import {
  askAgent,
  errors,
  go,
  loadPrereview,
  loadReview,
  marks,
  notes,
  prereviews,
  reviews,
  toast,
} from "../../store";
import type { Task } from "../../types";
import { doubtsOf } from "../review/Review";
import type { Place } from "./steps";

/** A change as its trees are drawn from it. */
interface Drawn {
  review: Review;
  views: DocView[];
  u: Units;
  needs: Needs;
}

/** What draws a change's trees and what's marked in them. */
interface TreeProps extends Drawn {
  entry: string;
  /** The places read now, `doc#id` or a file's path: lit; and the one picked. */
  lit?: ReadonlySet<string>;
  sel?: string;
  /** Goes to a place, with the marks of what it holds. */
  onGo: (at: Place, keys: readonly string[]) => void;
  /** Marks a place's changes reviewed, or not; left out, the trees show no check. */
  onCheck?: (keys: readonly string[], kind: "tree" | "code") => void;
}

/** How many files no node explains a change lists at first. */
const FEW = 8;

/** What a call where nothing changed is lit by. */
export const callKey = ({ title }: { title: string }) => `call ${title}`;

/**
 * A change by its trees (ADR-137): each flow it touches with the nodes it changed, or whose code it did, the rest of the flow folded to
 * a line; the places that need you marked (shared/needs.ts); under them the code no node explains. A press on one goes to it. The
 * queue's card shows it, and Review+ has it down its side.
 */
export function TaskTree(p: TreeProps) {
  const { entry, review, views, u, needs, onGo } = p;
  const [every, setEvery] = useState(false);
  const [others, setOthers] = useState(false);
  const at = useMemo(
    () => flowsOf(views, u, needs, p.lit),
    [views, u, needs, p.lit]
  );
  // The flows that wait, once asked for, each by its root till it's opened
  const flows = others
    ? views.flatMap((v) => {
        const its = at.flows.find((x) => x.v === v);
        return its ?? (at.rest.includes(v) ? { v, first: new Set(["0"]) } : []);
      })
    : at.flows;
  const several = review.repos.some((r) => r.path);
  const repoOf = (path: string) =>
    review.repos
      .map((r) => r.path)
      .filter((r) => r && path.startsWith(`${r}/`))
      .sort((a, b) => b.length - a.length)[0] ?? "";
  const bare = bareOf(review, excusedIn(entry, review));
  const files = bare
    .filter((b) => !b.why || needs.files.has(b.f.path))
    .sort(
      (a, b) =>
        Number(needs.files.has(b.f.path)) - Number(needs.files.has(a.f.path))
    );
  // One read now among those past the first few shows too
  const far = files.find((b) => p.lit?.has(b.f.path));
  const spare = bare.filter((b) => !files.includes(b));
  const kinds = [...new Set(spare.map((b) => b.why!))];
  const n = needCount(needs);
  return (
    <div class="ttree">
      {p.onCheck && n > 0 && (
        <p class="tt-need">
          {plural(n, "place to look at", "places to look at")}
        </p>
      )}
      {flows.length ? (
        flows.map(({ v, first }, k) => {
          const repo = repoOf(v.doc.path);
          return (
            <div key={v.doc.path}>
              {several && (!k || repo !== repoOf(flows[k - 1]!.v.doc.path)) && (
                <h4 class="tt-repo">{repo || "The workspace"}</h4>
              )}
              <Flow {...p} v={v} first={first} />
            </div>
          );
        })
      ) : (
        <NoTree entry={entry} review={review} />
      )}
      {at.rest.length > 0 && (
        <button
          type="button"
          class="linkish tt-more tt-others"
          aria-expanded={others}
          onClick={() => setOthers(!others)}
        >
          {others
            ? "Fewer flows"
            : `${plural(at.rest.length, "more flow", "more flows")} changed`}
        </button>
      )}
      {files.length > 0 && (
        <>
          <h4 class="tt-repo">No node explains</h4>
          {files
            .filter((b, i) => every || i < FEW || b === far)
            .map((b) => (
              <BareFile key={b.f.path} {...p} b={b} />
            ))}
          {files.length > FEW && (
            <button
              type="button"
              class="linkish tt-more"
              aria-expanded={every}
              onClick={() => setEvery(!every)}
            >
              {every
                ? "Fewer files"
                : plural(files.length - FEW, "more file", "more files")}
            </button>
          )}
        </>
      )}
      {needs.rest.map((s) => (
        <div
          key={s.title}
          class={`tt-file need ${p.lit?.has(callKey(s)) ? "on" : ""}`}
        >
          <button
            type="button"
            class="tt-go"
            title={s.text}
            onClick={() => onGo({ doc: s.at.doc, file: s.at.file }, [])}
          >
            <span class="tt-name">
              {s.title} <span class="faint">where nothing changed</span>
            </span>
          </button>
          <CallPop calls={[s]} />
        </div>
      ))}
      {spare.length > 0 && (
        <button
          type="button"
          class={`tt-file faint ${spare.some((b) => p.lit?.has(b.f.path)) ? "on" : ""}`}
          title={spare.map((b) => `${b.f.path}: ${b.why}`).join("\n")}
          onClick={() => onGo({ file: spare[0]!.f.path }, keysOf(u, spare[0]!))}
        >
          {plural(spare.length, "file needs", "files need")} no node:{" "}
          {kinds.length < 4 ? kinds.join(", ") : `${kinds.length} reasons`}
        </button>
      )}
    </div>
  );
}

const keysOf = (u: Units, { f, hunks }: Bare) =>
  hunks.flatMap((i) => u.change.get(hk(f.path, i)) ?? []);

/** One flow: the nodes shown at first (`first`), then all the change touches with those above them, then the whole flow, a press each. */
function Flow({
  v,
  first,
  u,
  needs,
  lit,
  sel,
  onGo,
  onCheck,
}: TreeProps & { v: DocView; first: ReadonlySet<string> }) {
  const [asked, setAsked] = useState<"first" | "touched" | "all">("first");
  const touched = useMemo(() => touchedIn(v, u), [v, u]);
  const show =
    asked === "first" && first.size === touched.size ? "touched" : asked;
  const kept = show === "first" ? first : touched;
  const [more, words] =
    show === "first"
      ? [touched.size - first.size, "changed"]
      : [v.m.order.length - touched.size, "unchanged"];
  const keyOf = (id: string) => `${v.doc.path}#${id}`;
  const m = marks.value;
  const changed = useMemo(() => new Set(v.changed), [v]);
  const decor = (id: string): Decor => {
    const need = needs.nodes.get(keyOf(id));
    const keys = u.node.get(keyOf(id));
    return {
      changed: changed.has(id),
      codes: new Set(
        v.links.flatMap((l) => (l.node === id ? [hk(l.file, l.hunk)] : []))
      ).size,
      need: !!need,
      must: need?.must,
      calls: need?.calls,
      doubts: need?.doubts,
      ...(onCheck && { state: stateOf(keys, m), share: shareOf(keys, m) }),
    };
  };
  return (
    <>
      <FlowTree
        tree={v.m.tree}
        doc={v.doc.path}
        keep={show === "all" ? undefined : (id) => kept.has(id)}
        sel={v.m.order.find((id) => keyOf(id) === sel)}
        linked={new Set(v.m.order.filter((id) => lit?.has(keyOf(id))))}
        decor={decor}
        onPress={(id) => {
          // One with nothing of its own goes to the first under it that has
          const to = u.node.has(keyOf(id))
            ? id
            : v.m.order.find(
                (x) => x.startsWith(`${id}.`) && u.node.has(keyOf(x))
              );
          if (to !== undefined) {
            onGo({ doc: v.doc.path, node: to }, u.node.get(keyOf(to))!);
          }
        }}
        onCheck={onCheck && ((id) => onCheck(u.node.get(keyOf(id))!, "tree"))}
        dense
      />
      {(more > 0 || show === "all") && (
        <button
          type="button"
          class="linkish tt-more"
          aria-expanded={show === "all"}
          onClick={() =>
            setAsked(
              show === "all" ? "first" : show === "first" ? "touched" : "all"
            )
          }
        >
          {show === "all"
            ? "Only what changed"
            : `${plural(more, "more node", "more nodes")}, ${words}`}
        </button>
      )}
    </>
  );
}

/** A file with code no node explains: its name, its lines, your agent's marks on it, its check. */
function BareFile({
  b,
  u,
  needs,
  lit,
  onGo,
  onCheck,
}: TreeProps & { b: Bare }) {
  const { path, hunks } = b.f;
  const keys = keysOf(u, b);
  const need = needs.files.get(path);
  const { dir, name } = splitPath(path);
  const lines = b.hunks.flatMap((i) => hunks[i]?.lines ?? []);
  const count = (sign: string) => lines.filter((l) => l[0] === sign).length;
  return (
    <div
      class={`tt-file ${need ? "need" : ""} ${lit?.has(path) ? "on" : ""}`}
      data-file={path}
    >
      <button
        type="button"
        class="tt-go"
        title={path}
        onClick={() => onGo({ file: path }, keys)}
      >
        <PathIcon path={path} size={14} />
        <span class="tt-name">
          <span class="faint">{dir}</span>
          {name}
        </span>
        <span class="num">
          <span class="plus">+{count("+")}</span>{" "}
          <span class="minus">−{count("-")}</span>
        </span>
      </button>
      {need && <CallPop calls={need.calls} doubts={need.doubts} />}
      {onCheck && (
        <CheckButton
          state={stateOf(keys, marks.value) ?? "todo"}
          share={shareOf(keys, marks.value)}
          label="its changes"
          onClick={() => onCheck(keys, "code")}
        />
      )}
    </div>
  );
}

/** No flow of the repo's docs covers the change: its agent asked, in a press, for the nodes. */
function NoTree({ entry, review }: { entry: string; review: Review }) {
  const ask = explainAsk(review);
  const sent = ask && asked(notes.value, entry, ask.text);
  return (
    <p class="tt-none faint">
      No tree covers this yet.{" "}
      {ask && (
        <button
          type="button"
          class="linkish"
          disabled={sent}
          onClick={() =>
            void askAgent(ask.text, {}, ask.kind, entry).catch((e: unknown) =>
              toast(
                `The ask wasn't saved: ${e instanceof Error ? e.message : String(e)}`
              )
            )
          }
        >
          <Message size={12} />{" "}
          {sent ? "Asked its agent for one" : "Ask its agent for one"}
        </button>
      )}
    </p>
  );
}

/** A task's trees on its card, each of its branches read as its card is shown; a press opens Review+ there. */
export const CardTrees = ({ t }: { t: Task }) => (
  <>
    {t.branches.map((b) => (
      <section class="tc-s" key={b.entry}>
        <h3>
          Where it is
          {t.branches.length > 1 && <span class="mono"> {b.name}</span>}
        </h3>
        <BranchTree entry={b.entry} />
      </section>
    ))}
  </>
);

function BranchTree({ entry }: { entry: string }) {
  useEffect(() => {
    loadReview(entry).catch(() => {});
    void loadPrereview(entry);
  }, [entry]);
  const review = reviews.value.get(entry);
  const pre = prereviews.value.get(entry);
  const why = errors.value.get(entry);
  const doubted = review && doubtsOf(review);
  const drawn = useMemo((): Drawn | undefined => {
    if (!review || pre === undefined) {
      return undefined;
    }
    const views = review.docs.map((d) => docView(review, d));
    return {
      review,
      views,
      u: units(review, views),
      needs: needsOf(review, views, pre, doubted ?? []),
    };
  }, [review, pre, doubted]);
  return drawn ? (
    <TaskTree
      {...drawn}
      entry={entry}
      onGo={(at) => go({ view: "plus", entry, ...at })}
    />
  ) : (
    <p class="faint">{why ?? "Reading its trees…"}</p>
  );
}

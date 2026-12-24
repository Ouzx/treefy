import { leads } from "@treefy/core";
import type { Review } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { CheckButton } from "../../shared/FlowTree";
import { Check } from "../../shared/icons";
import { enterOpens } from "../../shared/keys";
import { count, shareOf, stateOf } from "../../shared/marks";
import type { Units } from "../../shared/marks";
import { Outline } from "../../shared/outline";
import type { OutlineRow } from "../../shared/outline";
import { PrRefs } from "../../shared/PrMark";
import { openIn, prsHere } from "../../shared/prs";
import { tip } from "../../shared/Tip";
import { marks, patch, project, route } from "../../store";
import { check, LOOSE } from "./Review";

/**
 * The root tree: every tree doc, the ones the change touches lit, each one's review state, all of it under it included; above it, the
 * change's PR, where it has one, a press opening the PR's view (ADR-118).
 */
export function RootPane({
  rows,
  review,
  u,
  sub,
  titles,
  path,
  onOpen,
}: {
  rows: OutlineRow[];
  review: Review;
  u: Units;
  sub: Map<string, string[]>;
  titles: ReadonlyMap<string, string>;
  path?: string;
  onOpen: (path: string) => void;
}) {
  const p = project.value!;
  const m = marks.value;
  const changed = useMemo(
    () =>
      new Set(
        review.docs.filter((d) => d.status !== "unchanged").map((d) => d.path)
      ),
    [review]
  );
  const explains = useMemo(
    () =>
      new Set(
        review.docs.filter((d) => d.status === "unchanged").map((d) => d.path)
      ),
    [review]
  );
  const lit = useMemo(
    () =>
      leads(
        new Map(
          p.catalog.flows.map((f) => [f.path, f.attach.map((a) => a.doc)])
        ),
        new Set([...changed, ...explains])
      ),
    [p, changed, explains]
  );
  const loose = stateOf(u.loose, m);
  // Amber while some of it misses its node; the rest needs none, or its agent said why
  const missing = openIn(route.value.entry ?? "", review).some(
    (f) => f.kind === "unexplained"
  );
  const prs = prsHere().get(route.value.entry ?? "");
  return (
    <div class="rtree">
      {prs && (
        <button
          type="button"
          class={`prrow ${route.value.mode === "pr" ? "on" : ""}`}
          onClick={() => patch({ mode: "pr" })}
          {...tip(
            "The PR: its own description, then treefy's part",
            "description"
          )}
        >
          <span class="prrow-t">
            <span class="faint">
              <PrRefs prs={prs} />
            </span>{" "}
            {prs[0]!.title}
          </span>
        </button>
      )}
      <div class="psec">
        Root tree <span class="n">{rows.length}</span>
      </div>
      <Outline
        rows={rows}
        current={path}
        onOpen={onOpen}
        kind={(row) =>
          changed.has(row.path)
            ? "chg"
            : explains.has(row.path)
              ? "code"
              : lit.has(row.path)
                ? "lit"
                : ""
        }
        done={(row) => stateOf(sub.get(row.path) ?? [], m) === "done"}
        side={(row) => {
          const keys = sub.get(row.path) ?? [];
          const st = stateOf(keys, m);
          return (
            <>
              {keys.length > 0 && st !== "done" && (
                <span class="rn num">
                  {count(keys, m)}/{keys.length}
                </span>
              )}
              {st && (
                <CheckButton
                  size={16}
                  state={st}
                  share={shareOf(keys, m)}
                  label={`everything in ${row.title}`}
                  onClick={() => check(keys, st !== "done", u, titles, "tree")}
                />
              )}
            </>
          );
        }}
      />
      {u.loose.length > 0 && (
        <div class="ftree modern dense" style={{ marginTop: "12px" }}>
          <div
            class={`grp one press loosedoc ${path === LOOSE ? "sel" : ""} ${loose === "done" ? "done" : ""}`}
            style={{ "--d": 0 }}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(LOOSE)}
            onKeyDown={(e) => enterOpens(e, () => onOpen(LOOSE))}
          >
            <div class="gl">
              <span class="gt">
                {missing ? "Code no node explains" : "Code that needs no node"}
              </span>
              <span class="gside">
                {loose !== "done" && (
                  <span class="rn num">
                    {count(u.loose, m)}/{u.loose.length}
                  </span>
                )}
                {loose && (
                  <CheckButton
                    size={16}
                    state={loose}
                    share={shareOf(u.loose, m)}
                    label="the code no node explains"
                    onClick={() =>
                      check(u.loose, loose !== "done", u, titles, "code")
                    }
                  />
                )}
              </span>
            </div>
            <span class="guides">
              <span
                class={`tm ${loose === "done" ? "done" : missing ? "warn" : ""}`}
                style={{ "--k": 0 }}
              >
                {loose === "done" && <Check size={9} />}
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

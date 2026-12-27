import type { ComponentChildren } from "preact";

import { CheckButton } from "../../shared/FlowTree";
import { ChevronRight } from "../../shared/icons";
import { shareOf, stateOf } from "../../shared/marks";
import { plural, splitPath } from "../../shared/util";
import { marks } from "../../store";
import type { Item } from "../review/cards";
import type { Part } from "../review/one";
import { NodeList } from "../review/Title";
import type { Fold } from "./walk";

/** A group's key among the step's stops: no change's key starts so. */
export const FOLD = "@fold:";
export const foldKey = (f: Fold) => `${FOLD}${f.title}`;

/**
 * The closing step: everything that needs no reading of its own, a line a group that says why, with its own check; open, the reasons
 * your agent gave and the changes, as cards, or the nodes it's of.
 */
export function Folds({
  folds,
  open,
  pick,
  onFold,
  onCheck,
  onNode,
  draw,
}: {
  folds: Fold[];
  open: ReadonlySet<string>;
  pick?: string;
  onFold: (f: Fold) => void;
  onCheck: (f: Fold) => void;
  onNode: (x: Part) => void;
  draw: (items: Item[]) => ComponentChildren;
}) {
  const m = marks.value;
  return (
    <div class="wfolds">
      {folds.map((f) => {
        const on = open.has(f.title);
        const said = f.files.filter((x) => x.why);
        return (
          <section
            class={`wfold ${on ? "open" : ""} ${pick === foldKey(f) ? "sel" : ""}`}
            key={f.title}
            data-fold={foldKey(f)}
          >
            <div class="wfold-h">
              <button
                type="button"
                class="wfold-b"
                aria-expanded={on}
                onClick={() => onFold(f)}
              >
                <ChevronRight size={14} />
                <b>{f.title}</b>
                <span class="num">
                  {f.nodes
                    ? plural(f.nodes.length, "node")
                    : plural(f.files.length, "file")}
                </span>
                <span class="faint">{f.why}</span>
              </button>
              {/* Its check's end of the line checks it too, so a press just off the circle isn't a miss */}
              <span class="wfold-c" onClick={() => onCheck(f)}>
                <CheckButton
                  state={stateOf(f.keys, m) ?? "todo"}
                  share={shareOf(f.keys, m)}
                  label={f.title.toLowerCase()}
                  onClick={() => onCheck(f)}
                />
              </span>
            </div>
            {on && (
              <div class="wfold-in">
                {said.length > 0 && (
                  <ul class="wsaid">
                    {said.map((x) => (
                      <li key={x.path}>
                        <span class="mono">
                          <span class="faint">{splitPath(x.path).dir}</span>
                          {splitPath(x.path).name}
                        </span>
                        <span>{x.why}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {f.nodes ? (
                  <div class="says prose">
                    <NodeList nodes={f.nodes} goTo={onNode} />
                  </div>
                ) : (
                  draw(f.items)
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

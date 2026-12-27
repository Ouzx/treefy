import { Fragment } from "preact";
import { useMemo } from "preact/hooks";

import { CallPop } from "../../shared/AgentCall";
import { MustMark, Words } from "../../shared/bits";
import { CheckButton } from "../../shared/FlowTree";
import { shareOf, stateOf } from "../../shared/marks";
import { marks } from "../../store";
import { covers, marksOf } from "./one";
import type { One, Part } from "./one";
import { renamed } from "./prose";

/** A node's name, and where the change gave it another, what that did to the one it had (`before`), marked in it. */
export const Named = ({ name, before }: { name: string; before?: string }) =>
  before === undefined ? (
    <Words text={name} />
  ) : (
    <span dangerouslySetInnerHTML={{ __html: renamed(before, name) }} />
  );

/** What the change did to a node that its marked words don't say, in a few of its own: that it moved, or, of one you read, that they are the same since. */
export const Quietly = ({
  o: { from, turned, since },
}: {
  o: Pick<One, "from" | "turned" | "since">;
}) =>
  from || turned || since ? (
    <span class="onesaid">
      {since === "chips"
        ? "only its chips changed since"
        : since
          ? "its words are the same since"
          : "moved"}
      {from && (
        <>
          {" "}
          from <Words text={from} />
        </>
      )}
    </span>
  ) : null;

/** A node's name as a title, and beside it, in a word, what the change did that its marked words don't say: new, removed, or moved. */
export const Called = ({ o }: { o: One }) => (
  <>
    <span class={o.kind === "del" ? "k-del" : ""}>
      <Named name={o.name} before={o.before} />
    </span>
    {o.kind === "add" ? (
      <span class="onesaid add">new</span>
    ) : o.kind === "del" ? (
      <span class="onesaid del">removed</span>
    ) : (
      <Quietly o={o} />
    )}
  </>
);

/** Where a node's changes are read, those another holds: each by its name, a press away. */
export const ReadUnder = <T extends { key: string; name: string }>({
  at,
  goTo,
}: {
  at: readonly T[];
  goTo: (x: T) => void;
}) =>
  at.length > 0 && (
    <p class="onehint">
      Its {at.length > 1 ? "changes are" : "change is"} read under{" "}
      {at.map((x, i) => (
        <Fragment key={x.key}>
          {i > 0 && (i === at.length - 1 ? " and " : ", ")}
          <button type="button" class="hereref" onClick={() => goTo(x)}>
            <Words text={x.name} />
          </button>
        </Fragment>
      ))}
      .
    </p>
  );

/** Nodes by their names as they are now, a line a doc, each a press away. */
export const NodeList = ({
  nodes,
  goTo,
}: {
  nodes: readonly Part[];
  goTo: (x: Part) => void;
}) => (
  <ul>
    {[...Map.groupBy(nodes, (x) => x.v)].map(([v, its]) => (
      <li key={v.doc.path}>
        {v.doc.title}:{" "}
        {its.map((x, i) => (
          <Fragment key={x.id}>
            {i > 0 && " · "}
            <button type="button" class="hereref" onClick={() => goTo(x)}>
              <Words text={v.m.names.get(x.id) ?? x.id} />
            </button>
          </Fragment>
        ))}
      </li>
    ))}
  </ul>
);

/** What a node's title has at its end, as its row does: must-read's sign, your agent's call, your check. */
export const Side = ({
  o,
  all = false,
  onCheck,
}: {
  o: One;
  /** Its check stands for every node under it, folded away. */
  all?: boolean;
  onCheck: () => void;
}) => (
  <span class="oneside">
    {o.must && <MustMark />}
    <CallPop calls={o.said} away />
    <Check o={o} all={all} onCheck={onCheck} />
  </span>
);

/** Your check of a node, its own as its row's: drawn again alone as marks change. */
function Check({
  o,
  all,
  onCheck,
}: {
  o: One;
  all: boolean;
  onCheck: () => void;
}) {
  const keys = useMemo(() => marksOf(covers(o, all)), [o, all]);
  const state = stateOf(keys, marks.value);
  return state ? (
    <CheckButton
      size={18}
      state={state}
      share={state === "part" ? shareOf(keys, marks.value) : undefined}
      label={o.name}
      onClick={onCheck}
    />
  ) : null;
}

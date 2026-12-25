import type { Review } from "@treefy/core";
import { useEffect, useMemo } from "preact/hooks";

import { EntryIcon } from "../../shared/bits";
import { ChevronRight } from "../../shared/icons";
import { reviewOf } from "../../shared/inbox";
import { Menu } from "../../shared/Menu";
import { PrMark, PrRefs } from "../../shared/PrMark";
import { graphs, prsHere, routeTo, stackIn } from "../../shared/prs";
import { go } from "../../store";
import type { Entry, Pr } from "../../types";
import { what } from "../review/Review";
import { readPrs } from "./Prs";

/** A PR by its number, a branch with none by its name. */
const Name = ({ p }: { p: Pr }) => (
  <>
    <PrMark prs={[p]} size={13} />
    <span class="chn-n">{p.number ? `#${p.number}` : p.head}</span>
  </>
);

/** The stops there's no room for, each with its title, behind how many they are. */
const More = ({ list, narrow }: { list: readonly Pr[]; narrow?: boolean }) =>
  list.length > 0 && (
    <span class={`chn-more ${narrow ? "narrow" : ""}`}>
      <Menu
        name="change"
        label="The rest of the stack"
        trigger={() => (
          <button
            type="button"
            class="chn-s"
            title={`${list.length} more in this stack`}
          >
            +{list.length}
          </button>
        )}
      >
        {(close) =>
          list.map((p) => (
            <button
              type="button"
              key={p.id}
              class="mi chn-mi"
              onClick={() => (close(), go(routeTo(p)))}
            >
              <Name p={p} />
              <span class="chn-t">{p.number ? p.title : ""}</span>
            </button>
          ))
        }
      </Menu>
    </span>
  );

const Stop = ({ p }: { p: Pr }) => (
  <button
    type="button"
    class="chn-s"
    title={p.number ? `${p.title}\n${p.head}` : p.title}
    onClick={() => go(routeTo(p))}
  >
    <Name p={p} />
  </button>
);

/**
 * What a change is, in its place: the chain from the branch it goes into, by what it's stacked on, to it, and on to what's stacked on it,
 * each a press away; it alone lit and by its title, so neither its name nor its branches are said twice (ADR-159). One not stacked is
 * the same with two stops. More than two on a side go behind their number but the nearest, and on a phone all of them do.
 */
export function Chain({
  entry,
  review,
  tight,
}: {
  entry?: Entry;
  review: Review;
  /** In a narrow place: its name, and the rest behind their number. */
  tight?: boolean;
}) {
  const all = graphs.value;
  const none = !all.length;
  useEffect(() => {
    if (none) {
      readPrs().catch(() => {});
    }
  }, [none]);
  const id = entry?.id;
  const chain = useMemo(() => {
    const me =
      id === undefined
        ? undefined
        : (stackIn(all, id) ??
          all.flatMap((g) => g.prs).filter((p) => reviewOf(p) === id));
    return me ?? [];
  }, [all, id]);
  const at = chain.findIndex((p) => reviewOf(p) === id);
  const [under, over] = [chain.slice(0, Math.max(0, at)), chain.slice(at + 1)];
  const few = (list: readonly Pr[]) => list.length <= 2;
  const prs = (id && prsHere().get(id)) || [];
  const [pr] = prs;
  const kind = entry?.target.kind;
  const sep = <ChevronRight size={12} class="chn-sep" />;
  return (
    <nav
      class={`chain ${tight ? "tight" : ""}`}
      aria-label="The change, and the stack it's in"
    >
      {at !== -1 && (
        <>
          <span class="chn-base mono" title="What it goes into">
            {chain[0]!.base}
          </span>
          {sep}
          {!few(under) && (
            <>
              <More list={under.slice(0, -1)} />
              {sep}
            </>
          )}
          {(few(under) ? under : under.slice(-1)).map((p) => (
            <span class="chn-l" key={p.id}>
              <Stop p={p} />
              {sep}
            </span>
          ))}
        </>
      )}
      <h1
        class="chn-here"
        title={
          pr ? `${pr.title}\n${pr.head} → ${pr.base}` : (entry?.subject ?? "")
        }
      >
        {pr ? (
          <span class="chn-id">
            <PrRefs prs={prs} size={15} />
          </span>
        ) : (
          <EntryIcon entry={entry} size={15} />
        )}
        <b>
          {pr?.title ??
            ((kind === "commit" && entry?.subject) ||
              (entry?.label ?? what(review)))}
        </b>
        <span class="chn-says">
          {pr
            ? pr.head
            : kind === "worktree"
              ? "Uncommitted changes"
              : kind === "commit"
                ? entry?.label
                : entry?.subject}
        </span>
      </h1>
      {at !== -1 &&
        (few(over) ? over : over.slice(0, 1)).map((p) => (
          <span class="chn-l" key={p.id}>
            {sep}
            <Stop p={p} />
          </span>
        ))}
      {!few(over) && (
        <>
          {sep}
          <More list={over.slice(1)} />
        </>
      )}
      <More list={[...under, ...over]} narrow />
    </nav>
  );
}

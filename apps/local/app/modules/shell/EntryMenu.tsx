import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { EntryIcon } from "../../shared/bits";
import { ChevronRight, GitHub, UpDown } from "../../shared/icons";
import { hit, inField } from "../../shared/keys";
import { Menu } from "../../shared/Menu";
import { works } from "../../shared/merge";
import { covered } from "../../shared/Modal";
import { NoPrYet, PrMark } from "../../shared/PrMark";
import {
  noPrYet,
  pickerGroups,
  placeMark,
  prsHere,
  refOf,
  reposOf,
  titleOf,
  withWorktrees,
} from "../../shared/prs";
import { namedAs } from "../../shared/tasks";
import { tip } from "../../shared/Tip";
import { openPr } from "../../shared/where";
import type { Entry, Pr } from "../../types";
import { readPrs } from "../prs/Prs";
import { prsRead } from "./Shell";

export function EntryMenu({
  entries,
  remote = [],
  current,
  onPick,
}: {
  entries: Entry[];
  /** The branches only origin has, listed after the ones here (ADR-121). */
  remote?: Entry[];
  current?: Entry;
  onPick: (e: Entry) => void;
}) {
  // A PR is what you review; its branch, its worktree and its commits are how it's made
  const by = withWorktrees(entries, prsHere());
  const now =
    current &&
    titleOf(current, by.get(current.id), reposOf(current), namedAs(current));
  const [pr] = (current && by.get(current.id)) ?? [];
  return (
    <Menu
      name="change"
      label="Switch the change under review"
      trigger={() => (
        <button
          type="button"
          class="switch"
          title={
            now &&
            // Its PR's own title too, which a task's stands for
            [
              now.title,
              now.title.includes(pr?.title ?? "") ? "" : pr!.title,
              now.sub,
            ]
              .filter(Boolean)
              .join("\n")
          }
        >
          {current && by.has(current.id) ? (
            <PrMark prs={by.get(current.id)!} />
          ) : (
            <EntryIcon entry={current} />
          )}
          <span
            class={`label ${current && by.has(current.id) ? "" : "mono"}`}
            style={{ fontSize: "var(--text-md)" }}
          >
            {now?.title ?? "Pick a change"}
          </span>
          {/* A PR's branch and the one it merges into, beside its title */}
          {current && by.has(current.id) && now?.sub && (
            <span class="sw-sub mono">{now.sub}</span>
          )}
          <UpDown size={14} class="chev" />
        </button>
      )}
    >
      {(close) => (
        <Picks
          entries={entries}
          remote={remote}
          current={current}
          onPick={(e) => (close(), onPick(e))}
        />
      )}
    </Menu>
  );
}

/**
 * The change's PR on GitHub, in your browser, by GitHub's mark beside its name or Shift and G, on every page that has the name; of PRs
 * in several repos, a menu of them in the order they merge. No PR, no button, and the key says so.
 */
export function OnGitHub({ entry }: { entry?: string }) {
  const its = (entry && prsHere().get(entry)) || [];
  const order = works.value.flatMap((w) => w.prs);
  // One merged or closed is in no order: after the others
  const at = (p: Pr) => (order.includes(p) ? order.indexOf(p) : order.length);
  const prs = its.filter((p) => p.url).sort((a, b) => at(a) - at(b));
  const [pr] = prs;
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (inField(e) || covered() || !hit(e, "github")) {
        return;
      }
      e.preventDefault();
      if (button.current) {
        button.current.click();
      } else {
        openPr(undefined);
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  if (!pr) {
    return null;
  }
  const says =
    prs.length > 1
      ? "Open one of its PRs on GitHub"
      : `Open ${refOf(pr)} on GitHub`;
  const mark = (
    <button
      ref={button}
      type="button"
      class="iconbtn roomy onhub"
      aria-label={says}
      onClick={() => openPr(pr.url)}
      {...tip(says, "github")}
    >
      <GitHub />
    </button>
  );
  return prs.length > 1 ? (
    <Menu name="github" label="Its PRs on GitHub" trigger={() => mark}>
      {(close) =>
        prs.map((p) => (
          <button
            key={p.id}
            type="button"
            class="mi"
            onClick={() => (close(), openPr(p.url))}
          >
            <PrMark prs={[p]} />
            {refOf(p, true)}
          </button>
        ))
      }
    </Menu>
  ) : (
    mark
  );
}

/**
 * The picker's list: the PRs, and the branches and worktrees with none, then the branches only origin has, each branch marked by
 * where it is (ADR-121); the commits behind Recent commits, or C, open while one is picked.
 */
function Picks({
  entries,
  remote,
  current,
  onPick,
}: {
  entries: Entry[];
  remote: Entry[];
  current?: Entry;
  onPick: (e: Entry) => void;
}) {
  const [commits, setCommits] = useState(current?.target.kind === "commit");
  // Its PRs asked for once it opens, if nothing has yet: it says they're loading until gh answers
  useEffect(() => {
    if (!prsRead()) {
      readPrs().catch(() => {});
    }
  }, []);
  // C while the picker is open is its own, before the view's (Review's commits)
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!inField(e) && hit(e, "commits")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setCommits((x) => !x);
      }
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, []);
  return (
    <>
      {pickerGroups(entries, prsHere(), !prsRead(), remote).map((g, i) => {
        const shut = i === 2 && !commits;
        return (
          <div key={g.title}>
            {i === 2 ? (
              <button
                type="button"
                class="mg mmore"
                aria-expanded={commits}
                onClick={() => setCommits(!commits)}
                {...tip(
                  commits
                    ? "Hide the recent commits"
                    : "Show the recent commits",
                  "commits"
                )}
              >
                <ChevronRight size={12} />
                Recent commits
              </button>
            ) : (
              <div class="mg">{g.title}</div>
            )}
            {!shut && !g.rows.length && g.empty && (
              <div class="mnone" aria-busy={g.loading}>
                {g.loading && <span class="spinner small" />}
                {g.empty}
              </div>
            )}
            {!shut &&
              g.rows.map(({ entry: e, prs }) => {
                const t = titleOf(e, prs, reposOf(e), namedAs(e));
                const pr = prs.length > 0;
                const at = placeMark(e);
                return (
                  <button
                    key={e.id}
                    type="button"
                    class={`mi ${e.id === current?.id ? "on" : ""}`}
                    onClick={() => onPick(e)}
                  >
                    {pr ? <PrMark prs={prs} /> : <EntryIcon entry={e} />}
                    <span style={{ minWidth: 0 }}>
                      <span
                        class={pr ? "" : "mono"}
                        style={{ fontSize: "var(--text-md)" }}
                      >
                        {t.title}
                      </span>
                      {t.sub && (
                        <span class={`sub ${pr ? "mono" : ""}`}>{t.sub}</span>
                      )}
                      {noPrYet(e.id).length > 0 && (
                        <span class="sub">
                          <NoPrYet entry={e.id} size={12} />
                        </span>
                      )}
                    </span>
                    {at ? (
                      <span class="place" title={at.title}>
                        {at.text}
                      </span>
                    ) : (
                      <span />
                    )}
                  </button>
                );
              })}
          </div>
        );
      })}
    </>
  );
}

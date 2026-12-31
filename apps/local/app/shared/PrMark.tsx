import type { Pr } from "../types";
import { Branch, PrIcon } from "./icons";
import { isWorkspace, noPrYet, refOf, repoName, standingOf } from "./prs";
import type { Standing } from "./prs";

/** Of several PRs, the one whose standing is drawn: what's in the way of merging them all first. */
const FIRST: readonly Standing["tone"][] = [
  "bad",
  "wait",
  "draft",
  "ok",
  "local",
  "closed",
  "merged",
];

/**
 * How merging a PR stands, beside each mention of it: its state as GitHub draws it (open, a draft, merged, closed), in the color of its
 * standing, a dot on it while something holds it; in words in its tooltip. For several at once, the one that holds the others, and
 * each in the tooltip.
 */
export function PrMark({
  prs,
  size = 14,
}: {
  prs: readonly Pr[];
  size?: number;
}) {
  const all = prs
    .map((p) => ({ p, ...standingOf(p) }))
    .sort((a, b) => FIRST.indexOf(a.tone) - FIRST.indexOf(b.tone));
  const [one] = all;
  if (!one) {
    return null;
  }
  const words = prs
    .map((p) => {
      const { words } = standingOf(p);
      return p.number ? `${refOf(p, isWorkspace())}: ${words}` : words;
    })
    .join("\n");
  return (
    <span
      key={one.tone}
      class={`prmk ${one.tone}`}
      role="img"
      title={words}
      aria-label={words}
    >
      {one.p.state === "local" ? (
        <Branch size={size} />
      ) : (
        <PrIcon state={one.p.state} size={size} />
      )}
    </span>
  );
}

/** A change's PRs by their numbers, each with its mark: `app #7 web #3`; `named` says the repo of one alone too. */
export const PrRefs = ({
  prs,
  size,
  named = prs.length > 1,
}: {
  prs: readonly Pr[];
  size?: number;
  named?: boolean;
}) => (
  <>
    {prs.map((p, i) => (
      <span class="prr" key={p.id}>
        {i > 0 && " "}
        <PrMark prs={[p]} size={size} />
        {refOf(p, named)}
      </span>
    ))}
  </>
);

/** Beside a change's PRs, the repos it's in with none yet, by name: `web · no PR yet`. */
export const NoPrYet = ({ entry, size }: { entry: string; size?: number }) => (
  <>
    {noPrYet(entry).map((p) => (
      <span class="prr noyet" key={p.id}>
        {" "}
        <PrMark prs={[p]} size={size} />
        {repoName(p.repo)} · no PR yet
      </span>
    ))}
  </>
);

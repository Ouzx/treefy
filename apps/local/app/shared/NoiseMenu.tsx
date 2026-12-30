import { effect, signal } from "@preact/signals";
import { generated } from "@treefy/core";
import type { FileChange, Review } from "@treefy/core";
import { useEffect, useMemo, useState } from "preact/hooks";

import { readFile, shown } from "../store";
import { Check, Funnel } from "./icons";
import { Menu } from "./Menu";
import { NOISE, noiseOf } from "./noise";
import type { Noise } from "./noise";
import { tip } from "./Tip";
import { store as kept } from "./util";

/** What Review and Diff hide, the same in both, kept in this browser. */
export const hidden = signal<Noise[]>(kept.get<Noise[]>("treefy:hide", []));
effect(() => kept.set("treefy:hide", hidden.value));

/** Whether a review's paths are generated: lockfiles, and what the .gitattributes at its top and each repo's top mark, before the change and in it: it can't call its own code generated. */
export function useGenerated(r: Review) {
  const [sides, setSides] = useState<[string, string][][]>([]);
  useEffect(() => {
    let live = true;
    const entry = shown.value;
    const dirs = [...new Set(["", ...r.repos.map((x) => x.path)])];
    const read = (side: "head" | "base") =>
      Promise.all(
        dirs.map(async (dir): Promise<[string, string][]> => {
          const text = await readFile(
            dir ? `${dir}/.gitattributes` : ".gitattributes",
            entry ? { entry, side } : undefined
          );
          return text ? [[dir, text]] : [];
        })
      ).then((found) => found.flat());
    void Promise.all([read("head"), read("base")]).then(
      (found) => live && setSides(found)
    );
    return () => {
      live = false;
    };
  }, [r]);
  return useMemo(() => {
    const gens = (sides.length ? sides : [[]]).map(generated);
    return (path: string) => gens.every((gen) => gen(path));
  }, [sides]);
}

/** Whether a file, or a hunk of it, is hidden as noise, `done` saying whether all of it is reviewed. */
export const hides = (
  f: FileChange,
  done: boolean,
  gen: (path: string) => boolean,
  hunk?: number,
  hide = hidden.value
) =>
  hide.some((k) =>
    k === "reviewed" ? done : noiseOf(f, gen, hunk).includes(k)
  );

/** Hides one kind of noise, or shows it again. */
export const flip = (k: Noise) =>
  (hidden.value = hidden.value.includes(k)
    ? hidden.value.filter((x) => x !== k)
    : [...hidden.value, k]);

/** The filter a panel's header shows: what it hides, how many of each its list holds, and how many it hides now. */
export function NoiseMenu({
  counts,
  off,
  what,
}: {
  counts: Record<Noise, number>;
  off: number;
  what: string;
}) {
  const hide = hidden.value;
  return (
    <Menu
      name="noise"
      label={`Hide ${what}: reviewed, tests, generated, deleted`}
      align="right"
      trigger={(open) => (
        <button
          type="button"
          class={`btn small ghost nfilt ${hide.length ? "on" : ""} ${open ? "open" : ""}`}
          aria-label={`Hide ${what}${off ? `: ${off} hidden` : ""}`}
          {...tip(
            `Hide the noise: reviewed ${what}, tests, generated and deleted files`,
            "filter"
          )}
        >
          <Funnel />
          {off > 0 && (
            <span class="nhid" key={off}>
              {off} hidden
            </span>
          )}
        </button>
      )}
    >
      {() => (
        <>
          <div class="mg">Hide</div>
          {NOISE.map(({ kind, label }) => (
            <button
              type="button"
              key={kind}
              role="menuitemcheckbox"
              aria-checked={hide.includes(kind)}
              class={`mi nrow ${hide.includes(kind) ? "on" : ""}`}
              onClick={() => flip(kind)}
              {...(kind === "space" &&
                tip("Hide or show the changes of whitespace alone", "space"))}
            >
              <span class="nck">
                {hide.includes(kind) && <Check size={11} />}
              </span>
              <span>{label}</span>
              <span class="faint num">{counts[kind]}</span>
            </button>
          ))}
        </>
      )}
    </Menu>
  );
}

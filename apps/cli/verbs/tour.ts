import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  idOf,
  once,
  plural,
  review,
  stepIn,
  stepText,
  unsaid,
} from "@treefy/core";
import type { Anchor, Target, Tour, TourStep } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import {
  changeTour,
  dropFile,
  prereview as prereviewOf,
  savePrereview,
  saveTour,
  tour as savedTour,
  tourFor,
  tourText,
} from "@treefy/local/shared/notes";

import {
  changes,
  has,
  misused,
  read,
  show,
  verbIn,
  wordsOf,
} from "../shared/command";
import type { Command, Ctx } from "../shared/command";
import { changeAt } from "../shared/repo";

/** What a pre-review and a tour are each called, by the command that writes one. */
const WHAT = { tour: "tour", prereview: "pre-review" } as const;
type Kind = keyof typeof WHAT;
const kindOf = (pre: boolean): Kind => (pre ? "prereview" : "tour");

/** A change's tour, or its pre-review, refused when it has none. */
function there(saved: Tour | undefined, entry: string, pre: boolean) {
  const kind = kindOf(pre);
  if (!saved) {
    throw new Error(
      `no ${WHAT[kind]} for ${entry}: write one with treefy ${kind} set, the ${WHAT[kind]} on stdin`
    );
  }
  return saved;
}
/** The tour or pre-review a word's change has. */
async function savedAt(dir: string, word: string | undefined, pre: boolean) {
  const at = await changeAt(dir, word);
  const entry = idOf(at.target);
  const saved = (pre ? prereviewOf : savedTour)(at.store, entry);
  return { ...at, entry, saved: there(saved, entry, pre) };
}

/** The tour a word's change has, or its pre-review (`pre`), as Markdown; given Markdown, that one checked and saved instead. */
export async function tourOf(
  dir: string,
  word?: string,
  md?: string,
  pre = false
) {
  if (md === undefined) {
    return tourText((await savedAt(dir, word, pre)).saved);
  }
  const { root, store, target } = await changeAt(dir, word);
  const made = await tourFor(io, root, target, md, pre);
  (pre ? savePrereview : saveTour)(store, made);
  return `Saved the ${WHAT[kindOf(pre)]} for ${idOf(target)}.${pre ? await unsaidOf(root, store, target, made) : ""}`;
}

/** What a pre-review says nothing of, told as it's saved, while the agent that wrote it can still read it (ADR-177). */
async function unsaidOf(
  root: string,
  store: string,
  target: Target,
  made: Pick<Tour, "steps">
) {
  const left = unsaid(await review(io, root, target, linkedRepos(store)), made);
  return left.length
    ? `\nIt says nothing of ${plural(left.length, "changed file")}, and the person is told so: ${left.map((f) => f.path).join(", ")}. Read each, and add its call with treefy prereview add.`
    : "";
}

/** The change a word names, and the places these name in it, each checked as a tour's are: `<doc>#<label>`, or a file with its lines or a symbol. */
export async function placesOf(
  dir: string,
  places: readonly string[],
  word?: string
): Promise<{ entry: string; places: Anchor[] }> {
  const { root, target } = await changeAt(dir, word);
  const entry = idOf(target);
  if (!places.length) {
    return { entry, places: [] };
  }
  const steps = places.map(
    (p) => `## ${p}\n${/\.md\s*(?:#| › |$)/i.test(p) ? "at" : "code"}: ${p}`
  );
  const { steps: found } = await tourFor(
    io,
    root,
    target,
    ["# places", ...steps].join("\n\n")
  ).catch((e: unknown) => {
    throw new Error(
      (e instanceof Error ? e.message : String(e)).replace(
        /^.*so it isn't saved/,
        "a place names nothing in the change, so nothing is saved"
      ),
      { cause: e }
    );
  });
  return { entry, places: found.map((s) => s.at) };
}

/** What changes one step of a tour: steps to add or put in one's place, or none; where among the others they go. */
interface StepChange {
  step?: string;
  md?: string;
  before?: string;
  after?: string;
}

/**
 * A change's tour, or its pre-review, with steps added, one put in another's place, moved or taken out: only what is given is checked
 * against the change, so an old step whose place is gone never stops it; the steps that name nothing now are said.
 */
async function stepsOf(
  dir: string,
  verb: "add" | "set" | "move" | "delete",
  { step, md, before, after }: StepChange,
  word: string | undefined,
  pre: boolean
) {
  const { root, store, target, entry } = await savedAt(dir, word, pre);
  const kept = once(io);
  let given: TourStep[] = [];
  if (md !== undefined) {
    const part = await tourFor(kept, root, target, `# part\n\n${md}`, pre);
    if (part.intro) {
      throw new Error('a step starts with "## <title>", nothing before it');
    }
    given = part.steps;
  }
  if (verb === "set" && given.length !== 1) {
    throw new Error(`${given.length} steps given: give one`);
  }
  // From the one its file holds then, as another agent may have added its steps while these were checked
  const next = changeTour(store, entry, `${kindOf(pre)}s`, (now) => {
    const saved = there(now, entry, pre);
    const steps = [...saved.steps];
    const at = step === undefined ? -1 : stepIn(saved, step);
    const one = steps[at];
    const beside = before ?? after;
    const mate =
      beside === undefined ? undefined : steps[stepIn(saved, beside)];
    if (verb === "set") {
      steps[at] = given[0]!;
    } else {
      if (one) {
        steps.splice(at, 1);
      }
      if (mate && mate === one) {
        throw new Error("a step can't go beside itself");
      }
      const to = mate
        ? steps.indexOf(mate) + (before === undefined ? 1 : 0)
        : steps.length;
      steps.splice(to, 0, ...(verb === "move" ? [one!] : given));
    }
    if (!steps.length) {
      throw new Error(
        `the last step stays: treefy ${kindOf(pre)} delete with no step deletes the whole`
      );
    }
    return { ...saved, steps, written: new Date().toISOString() };
  });
  // The others as they stand: one that names nothing any more is its writer's to put right
  const lost = await tourFor(kept, root, target, tourText(next), pre).then(
    () => "",
    (e: Error) => e.message.replace(/^[^\n]*\n/, "")
  );
  return { next, lost };
}

const STEP = ["get", "add", "set", "move", "delete"] as const;

/** treefy tour and treefy prereview: the same walk, a pre-review's every step a call on its place. */
const walk = (pre: boolean, does: string, more: string): Command => {
  const name = kindOf(pre);
  const what = WHAT[name];
  return {
    name,
    does,
    use: [
      `${name} [<change>] [--json]`,
      `${name} set [<${what}> | -] [--of <change>]`,
      `${name} get [<step>] [--of <change>] [--json]`,
      `${name} add [<step> | -] [--before <step> | --after <step>] [--of <change>]`,
      `${name} set <step> [<step> | -] [--of <change>]`,
      `${name} move <step> (--before | --after) <step> [--of <change>]`,
      `${name} delete [<step>] [--of <change>]`,
      `${name} [<change>] --write (<file> | -)`,
    ],
    more,
    writes: (words) => changes(words) || has(words, "--write"),
    run: (words, ctx) => walked(words, ctx, pre),
  };
};

/** What a call to one of them says. */
async function walked(words: string[], ctx: Ctx, pre: boolean) {
  const [verb, after] = verbIn(words, STEP);
  const { values: v, rest } = read(
    after,
    {
      of: { type: "string" },
      before: { type: "string" },
      after: { type: "string" },
      write: { type: "string" },
    },
    verb === "set" ? 2 : 1
  );
  const { dir } = ctx;
  const what = WHAT[kindOf(pre)];
  const [step, text] = rest;
  if (!verb) {
    if (v.write !== undefined) {
      // A tour written prints nothing, as a command that worked
      await tourOf(
        dir,
        step,
        v.write === "-"
          ? await ctx.stdin()
          : readFileSync(resolve(dir, v.write), "utf-8"),
        pre
      );
      return "";
    }
    const { saved } = await savedAt(dir, step ?? v.of, pre);
    return show(v.json, saved, () => tourText(saved));
  }
  if (v.write !== undefined) {
    return misused();
  }
  if (verb === "get") {
    const { saved } = await savedAt(dir, v.of, pre);
    if (step === undefined) {
      return show(v.json, saved, () => tourText(saved));
    }
    const one = saved.steps[stepIn(saved, step)]!;
    return show(v.json, one, () => `${stepText(one)}\n`);
  }
  if (verb === "set" && text === undefined && isWhole(step)) {
    const said = await tourOf(dir, v.of, await wordsOf(ctx, step), pre);
    const { saved } = await savedAt(dir, v.of, pre);
    return show(v.json, saved, () => `${said}\n`);
  }
  if (verb === "delete" && step === undefined) {
    const { store, entry, saved } = await savedAt(dir, v.of, pre);
    dropFile(store, entry, `${kindOf(pre)}s`);
    return show(v.json, saved, () => `Deleted the ${what} for ${entry}.\n`);
  }
  const beside = [v.before, v.after].filter((x) => x !== undefined).length;
  if (
    beside > 1 ||
    (verb === "move" && !(step && beside)) ||
    (beside && (verb === "set" || verb === "delete"))
  ) {
    return misused();
  }
  const md =
    verb === "add"
      ? await wordsOf(ctx, step)
      : verb === "set"
        ? await wordsOf(ctx, text)
        : undefined;
  const { next, lost } = await stepsOf(
    dir,
    verb,
    {
      step: verb === "add" ? undefined : step,
      md,
      before: v.before,
      after: v.after,
    },
    v.of,
    pre
  );
  const beyond = pre
    ? await savedAt(dir, v.of, pre).then(async ({ root, store, target }) =>
        (await unsaidOf(root, store, target, next)).replace(/^\n(.+)$/, "$1\n")
      )
    : "";
  return show(
    v.json,
    next,
    () =>
      `Saved the ${what} for ${next.entry}, now ${next.steps.length} steps: ${next.steps
        .map((s, i) => `${i + 1}. ${s.title}`)
        .join(
          ", "
        )}.\n${lost ? `Steps that name nothing now, to set right:\n${lost}\n` : ""}${beyond}`
  );
}
/** Whether what's given to set is a whole one: nothing or `-`, read from stdin, or its Markdown, which starts with its title. */
const isWhole = (given?: string) =>
  given === undefined || given === "-" || /^\s*# /.test(given);

export const tour = walk(
  false,
  "the walk you write through a change for its reviewer, whole or one step of it",
  `The tour is Markdown: "# <title>", a few words, then a step for each node or change worth reading, in the order to read them:
  ## <title>
  at: <doc>#<label>
  code: <file>[:<first>-<last> | #<symbol>]

  What to look at and why, in a sentence or two.
at: and code: are both optional, their paths from the repo's top, or the workspace's. Each write is checked against the change; a problem saves nothing.
A step goes by its title, or its number from 1. get prints what set takes back.
--json: entry, title, intro, written, and steps, each with title, text, at (doc and node, file with lines or symbol), and in a pre-review call.`
);
export const prereview = walk(
  true,
  "a fresh agent's ✓, ? or ✗ on each place of a change, whole or one step of it",
  `Written by an agent that didn't make the change, as a tour whose every step is a call on its place: "## ✓ <title>" fine to skim, "## ? <title>" worth a look, "## ✗ <title>" wrong, with at: or code: under it and why. The "# <title>" judges the whole change in a line. Read the code before the flows, and say what no flow covers: a flow is its author's account, and misses what they missed. Saved, it names the changed files it says nothing of.
A step goes by its title, its call left out, or its number from 1. treefy tour --help has the shape of a step.`
);

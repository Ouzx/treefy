import {
  checksOf,
  filesChecked,
  heldAt,
  idOf,
  marksFor,
  plural,
  review,
  revOf,
  turnOf,
} from "@treefy/core";
import type { Check } from "@treefy/core";
import { basesOf, gh } from "@treefy/local/modules/prs/prs";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { active, notes, reviewed } from "@treefy/local/shared/notes";

import { read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { changeAt } from "../shared/repo";

/** How long GitHub has to say what a branch's PR merges into, in ms: none in time reads it from the integration branch. */
const WAIT = 3000;

/**
 * What the person who reviews a change said of it: their verdict, when they last looked, each thing to check with whether they did, their
 * own answers to its flags, and whose move it is, as the app has them (core's marks.ts). Read alone: it's their signature, and nothing
 * here writes it.
 */
export async function verdictOf(dir: string, word?: string) {
  const { root, store, target } = await changeAt(dir, word);
  const entry = idOf(target);
  // A stacked PR's part starts where its base's ends, as the app reviews it, so the marks are of the same changes
  const r = await review(
    io,
    root,
    target.kind === "branch"
      ? {
          ...target,
          bases: await basesOf(io, root, target.name, (args, cwd) =>
            gh(args, cwd, WAIT)
          ),
        }
      : target,
    linkedRepos(store)
  );
  const mine = reviewed(store, "")[entry];
  const rev = revOf(r);
  const session = active(store);
  const { state, turn, why } = turnOf({
    rev,
    notes: (session ? notes(store, session) : []).filter(
      (n) => n.entry === entry
    ),
    seen: mine?.seen,
    verdict: mine?.verdict,
  });
  const held = (x?: { rev: string; at: string }) =>
    x && { at: x.at, holds: heldAt(x.rev, rev) };
  const verdict = mine?.verdict;
  const checks = checksOf(r, marksFor(r, mine));
  return {
    entry,
    ...(verdict && { verdict: { kind: verdict.kind, ...held(verdict)! } }),
    ...(mine?.seen && { seen: held(mine.seen)! }),
    ...(state && { state }),
    turn: turn === "yours" ? ("reviewer" as const) : turn,
    // The core words it for the reviewer
    why: why.replace("you looked", "they looked").replace("your ", "their "),
    files: filesChecked(checks),
    checks,
    answers: mine?.answers ?? {},
  };
}
type Verdict = Awaited<ReturnType<typeof verdictOf>>;

const place = (c: Check) =>
  c.chips
    ? `Chips alone, in ${plural(c.nodes.length, "node")}, checked as one`
    : c.file
      ? `${c.file}${c.lines ? `:${c.lines[0] === c.lines[1] ? c.lines[0] : c.lines.join("-")}` : ""}${c.nodes.length ? ` (${c.nodes.join(", ")})` : ""}`
      : `${c.nodes.join(", ")}, its words`;
const TURN = {
  reviewer: "The reviewer's move",
  agent: "Your move",
  done: "Nobody's move",
};

const inWords = (v: Verdict) => {
  const left = v.checks.filter((c) => !c.done);
  // A node reworded is two checks, its line before and after, in one place: said once, with how many
  const places = Map.groupBy(left, place);
  const said =
    v.verdict?.kind === "approved" ? "approved" : "asked for changes";
  return `${[
    v.verdict
      ? `The reviewer ${said} ${v.entry} at ${v.verdict.at}${v.verdict.holds ? "" : ", and it changed since"}.`
      : `No verdict yet on ${v.entry}.`,
    `${TURN[v.turn]}: ${v.why}.`,
    v.seen
      ? `They last looked at ${v.seen.at}${v.seen.holds ? "" : ", and it changed since"}.`
      : "They haven't opened it.",
    `They reviewed ${v.files.done} of ${plural(v.files.all, "file")}, the count the app shows: a file counts once each change in it is checked.`,
    ...(left.length
      ? [
          `Not checked yet, ${left.length} of ${plural(v.checks.length, "change")}:`,
        ]
      : []),
    ...[...places].map(
      ([at, all]) =>
        `- ${at}${all.length > 1 ? `, ${all.length} changes` : ""}${all.some((c) => c.must) ? ", must read" : ""}${all.every((c) => c.gone) ? ", removed" : ""}`
    ),
    ...(Object.keys(v.answers).length ? ["Their answers to its flags:"] : []),
    ...Object.entries(v.answers).map(([f, why]) => `- ${f} → ${why}`),
  ].join("\n")}\n`;
};

export const verdict: Command = {
  name: "verdict",
  does: "what the reviewer said of a change: approved or not, what they checked, whose move it is",
  use: ["verdict [<change>] [--json]"],
  more: `Read alone: checks, verdicts and what they have seen are the reviewer's signature, and no command sets them. A must-read node covers all under it, the ones the change removes too.
--json: entry, verdict (kind, at, holds: false once the change moved on), seen (at, holds), turn (reviewer, agent or done) and why, files (done, all: the count the app shows, a file done once each check in it is), checks (done, must, gone, file and lines, or with no file the words of its node, nodes by their names; chips, the nodes where only chips changed, one check), answers (the reviewer's, by the flag's words).`,
  async run(words, ctx) {
    const { values, rest } = read(words, {});
    const v = await verdictOf(ctx.dir, rest[0]);
    return show(values.json, v, () => inWords(v));
  },
};

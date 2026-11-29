import { atom, read, update } from "claude-code";
import type { EngineInterface } from "claude-code";

import { docsNaming, idOf, placeText } from "../packages/core/src";
import type { ReviewNote, Tour } from "../packages/core/src";
import { standing } from "./guard";
import { ioOf } from "./io";
import { catchUp, sessionOf, shownReview } from "./pane";
import type { Band } from "./state";
import { storeOf } from "./store";
import type { Look } from "./view";

/** One line of a list the pane shows: its words, how they look, and the buttons after them. */
export type Line = {
  text: string;
  look?: Look;
  press?: { key: string; label: string }[];
};

const DIM: Look = { dimColor: true };
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
const KIND = { "must-fix": "must-fix", question: "question", fyi: "FYI" };

/**
 * Whose move a change waits on, from the notes left on it: the agent's while a must-fix or a question is open, else yours. The app
 * also weighs when you last looked and what you said of it, which it keeps in the browser; the mod reads only the store.
 */
export function turnOn(notes: readonly ReviewNote[], entry: string) {
  const open = notes.filter((n) => n.entry === entry && !n.resolved);
  const must = open.filter((n) => n.kind === "must-fix").length;
  const asked = open.filter((n) => n.kind === "question").length;
  return must
    ? `the agent's turn on ${entry}: ${plural(must, "must-fix", "must-fixes")} open`
    : asked
      ? `the agent's turn on ${entry}: ${plural(asked, "question")} open`
      : `your turn on ${entry}: nothing open on it`;
}

/** The Session tab: the session the app shows, whose turn the change is, then each note with what it asks, its place, its words and the reply. */
export function sessionLines(
  session: { id: string; notes: ReviewNote[] } | undefined,
  entry: string
): Line[] {
  if (!session) {
    return [
      {
        text: "No review session yet: leave notes in treefy web, or right-click a reply in the desktop app.",
        look: DIM,
      },
    ];
  }
  const { id, notes } = session;
  const open = notes.filter((n) => !n.resolved).length;
  const out: Line[] = [
    {
      text: `Review session ${id}: ${open} open of ${notes.length} · ${turnOn(notes, entry)}`,
    },
    { text: "" },
  ];
  for (const n of notes) {
    const place = placeText(n.at);
    out.push(
      {
        text: `${n.resolved ? "●" : "○"} ${n.id}${n.kind ? ` ${KIND[n.kind]}` : ""}${n.entry ? ` · on ${n.entry}` : ""}${place ? ` · ${place}` : ""}`,
        ...(n.resolved ? { look: DIM } : { look: { weight: "bold" } }),
      },
      ...n.text
        .trimEnd()
        .split("\n")
        .map((l) => ({ text: `  ${l}` }))
    );
    if (n.reply) {
      out.push(
        ...n.reply
          .trimEnd()
          .split("\n")
          .map((l, i) => ({
            text: `  ${i ? "  " : "↳ "}${l}`,
            look: { color: "success" } as Look,
          }))
      );
    }
  }
  return out;
}

/** The Tour tab: the review's tour, a step at a time: where it stands, the intro on the first step, the step's title, places and words. */
export function tourLines(
  tour: Tour | null | undefined,
  step: number,
  entry: string
): Line[] {
  const s = tour?.steps[step];
  if (!tour || !s) {
    return [
      {
        text: `No tour of ${entry} yet: the agent writes one once the change is ready, or treefy's tour writer does.`,
        look: DIM,
      },
    ];
  }
  const lines = (text: string) =>
    text
      ? text
          .trimEnd()
          .split("\n")
          .map((l) => ({ text: l }))
      : [];
  return [
    {
      text: `${tour.title} · step ${step + 1} of ${tour.steps.length}`,
      look: { weight: "bold" },
    },
    ...(step === 0 && tour.intro ? lines(tour.intro) : []),
    { text: "" },
    { text: s.title, look: { weight: "bold" } },
    ...(s.at.doc
      ? [
          {
            text: `at: ${s.at.doc}${s.at.node ? ` › ${s.at.node}` : ""}`,
            look: DIM,
          },
        ]
      : []),
    ...(s.at.file
      ? [
          {
            text: `code: ${placeText({ file: s.at.file, lines: s.at.lines, symbol: s.at.symbol })}`,
            look: DIM,
          },
        ]
      : []),
    ...lines(s.text),
  ];
}

/** The desktop app's link to a review: its repo and entry. */
export const deepLink = (repo: string, entry: string) =>
  `treefy://review?repo=${encodeURIComponent(repo)}&entry=${encodeURIComponent(entry)}`;

/** Opens the desktop app at a review, by its link, with the system's opener (xdg-open, else a Mac's open); what failed, and the link, as a toast. */
export async function openDesktop(
  $: EngineInterface,
  repo: string,
  entry: string
) {
  const url = deepLink(repo, entry);
  let why = "no opener";
  for (const opener of ["xdg-open", "open"]) {
    // One that isn't on this system can't start: the next is tried
    const done = await $.process.run([opener, url]).catch(() => undefined);
    if (done?.exitCode === 0) {
      return;
    }
    why = done
      ? done.stderr.trim() || `${opener} exited ${done.exitCode}`
      : why;
  }
  $.ui.toast(`treefy's desktop app didn't open (${why}): its link is ${url}`);
}

const BAND = atom({ plugin: "treefy", key: "band" } as const, {} as Band, {
  shape: "band-1",
});

/**
 * What the band says of the repo around a folder: its open notes, and, when `full`, its flags and whether its change has its tour,
 * in a repo with tree docs. The pane's session follows too.
 */
export async function glance($: EngineInterface, dir: string, full: boolean) {
  const io = ioOf($);
  const root = (
    await io.git(["-C", dir, "rev-parse", "--show-toplevel"]).catch(() => "")
  ).trim();
  if (!root) {
    return;
  }
  const session = await sessionOf($, root);
  const notes = session?.notes.filter((n) => !n.resolved).length ?? 0;
  const s =
    full && (await docsNaming(io, root, [])).length
      ? await standing($, root)
      : undefined;
  await update($, BAND, (b) => ({
    ...b,
    root,
    notes,
    ...(s && { flags: s.flags.length, tour: s.tour }),
  }));
  await catchUp($);
}

/** What a stop read of the repo the band is about: its flags, and its tour. */
export async function stood(
  $: EngineInterface,
  root: string,
  s: { flags: string[]; tour?: boolean }
) {
  await update($, BAND, (b) =>
    b.root === root ? { ...b, flags: s.flags.length, tour: s.tour } : b
  );
}

/** The band's line: the open notes, the flags, the tour; none while nothing waits. */
export async function bandLine($: EngineInterface) {
  const b = await read($, BAND);
  const [notes, flags] = [b.notes ?? 0, b.flags ?? 0];
  if (!b.root || (!notes && !flags && b.tour !== false)) {
    return undefined;
  }
  const parts = [
    notes ? plural(notes, "open note") : "no open notes",
    flags ? plural(flags, "flag") : "no flags",
    ...(b.tour === undefined ? [] : [b.tour ? "tour saved" : "no tour yet"]),
  ];
  return {
    text: `treefy · ${parts.join(" · ")}`,
    tab: notes ? "session" : b.tour === false ? "tour" : "review",
  } as const;
}

/** Words picked in a reply, as a note of the session the app shows: one is started, and shown in the app, when there is none. */
export async function noteFrom($: EngineInterface, dir: string, words: string) {
  const s = await storeOf($, dir);
  let session = await s.active();
  if (!session) {
    session = `s${Date.now().toString(36)}`;
    await $.fs.write(`${s.store}/sessions/active`, `${session}\n`);
  }
  // On the change the pane shows, when it shows one
  const r = await shownReview($);
  await s.saveNote({
    id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    session,
    ...(r && { entry: idOf(r.target) }),
    at: { quote: words },
    text: words.replaceAll(/^/gm, "> "),
    created: new Date().toISOString(),
  });
  $.ui.toast(`Added to the review session ${session}`);
  await glance($, dir, false);
}

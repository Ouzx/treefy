import type { Hunk } from "./git";
import type { Doubted } from "./notes";
import { repoIn } from "./review/paths";
import type { DocChange, Flag, Review } from "./review/types";
import { escapeRegExp } from "./view";

// A PR body, pure text: the CLI writes it and checks it, the app shows it and reads its answers back

/** Lines in a `diff` block, fenced with more backticks than any fence inside them, which could close it otherwise. */
const fenced = (lines: string[]) => {
  const ticks = "`".repeat(
    Math.max(2, ...lines.map((l) => /^. {0,3}(`+)/.exec(l)?.[1]?.length ?? 0)) +
      1
  );
  return [`${ticks}diff`, ...lines, ticks];
};

/** A hunk's header as git writes it: a count of 1 left out. */
export const header = (h: Hunk) =>
  `@@ -${h.old}${h.oldLines === 1 ? "" : `,${h.oldLines}`} +${h.new}${h.newLines === 1 ? "" : `,${h.newLines}`} @@`;

export const WORD = { "+": "added", "-": "removed", "~": "changed" } as const;

/** Text a PR body shows outside code: an @ split from its name by a comment, so a title or a label in a doc mentions no one on GitHub (it decodes &#64; first). Code spans stay as written. */
export const quiet = (text: string) =>
  text.replaceAll(/(`[^`]*`)|@/g, (_, code?: string) => code ?? "@<!-- -->");

/** Words in HTML, as a folded part's line is. */
const html = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** A tree doc as a review shows it, under a heading of `level`: its tree diff, then each section that changed. `q` writes the words outside code. */
const flow = (d: DocChange, level: string, q = (x: string) => x) => [
  `${level} ${q(`${d.path}: ${d.title}`)} (${d.status}${d.from ? ` from ${q(d.from)}` : ""})`,
  "",
  d.tree.trimEnd(),
  "",
  ...d.sections.flatMap((s) =>
    s.change
      ? [
          `#### ${q(s.heading) || "(under the tree)"} (${WORD[s.change]})`,
          "",
          ...fenced(s.lines),
          "",
        ]
      : []
  ),
];

/** Each tree doc a review shows (`flow`). */
export const flows = (r: Review, level: string, q = (x: string) => x) =>
  r.docs.flatMap((d) => flow(d, level, q));

/** The flags, one a line: a PR body answers each after an arrow, with the answers kept so far (`said`, by the flag's words). */
export const flagged = (
  r: Review,
  q = (x: string) => x,
  said: Readonly<Record<string, string>> = {}
) => [
  "## Flags",
  "",
  ...(r.flags.length
    ? r.flags.map(
        (f) => `- ${q(f.text)}${said[f.text] ? ` → ${q(said[f.text]!)}` : ""}`
      )
    : ["None."]),
  "",
];

/** Part of a body folded to a line on GitHub, what's in it still Markdown. */
const folded = (says: string, lines: readonly string[]) => [
  "<details>",
  `<summary>${says}</summary>`,
  "",
  ...lines,
  ...(lines.at(-1) === "" ? [] : [""]),
  "</details>",
  "",
];
/** A PR body's flags: the open ones to be seen, the answered ones folded (ADR-176). */
function flagsOf(r: Review, said: Readonly<Record<string, string>>) {
  const [open, done] = [false, true].map((x) =>
    flagged(
      { ...r, flags: r.flags.filter((f) => !!said[f.text] === x) },
      quiet,
      said
    ).slice(2, -1)
  ) as [string[], string[]];
  const n = r.flags.filter((f) => said[f.text]).length;
  return [
    "## Flags",
    "",
    ...(open.length && (open[0] !== "None." || !n) ? [...open, ""] : []),
    ...(n ? folded(`${n} answered`, done) : []),
  ];
}

/** The headings treefy writes in a PR's body, each on a line of its own. */
/** What stands around the part of a body that treefy writes, unseen on GitHub: the first holds the part's own mark (`markOf`). */
const START = /^<!-- treefy ([\da-z]+) -->$/m;
const END = "<!-- /treefy -->";
/** A short mark of a text, its line ends aside, as GitHub's editor writes its own. */
function markOf(text: string) {
  let h = 5381;
  for (const c of text.replaceAll("\r\n", "\n").trim()) {
    h = (Math.imul(h, 33) + c.codePointAt(0)!) >>> 0;
  }
  return h.toString(36);
}
/** The part of a body that treefy writes, between its marks. */
export const marked = (part: string) =>
  `<!-- treefy ${markOf(part)} -->\n\n${part.trim()}\n\n${END}`;
/** How many characters the marks take, at most. */
export const MARKS = 64;

/** The body from its `## Flags` on, where its changed files are the list `treefy files` writes: one from before the marks. */
const LIST =
  /\n## Changed files[ \t]*\n\s*<(pre|details)>[^]*?\n<\/\1>[ \t]*(?=\n|$)/g;
/** How the flows start as treefy writes them, folded or as before the folds: an author's own `## Flow` starts otherwise. */
const FLOWS =
  /\n## Flow[ \t]*\n\n(?:<details>\n<summary>\d+ flows?: |- \S.*: its flows are in its own PR, |_The flows of `|### \S.*: .+ \((?:added|modified|deleted|renamed)[^)\n]*\)(?=\n))/;
/** A heading of a section that isn't treefy's, outside what a flow's diff holds. */
const OTHERS = /^#{1,2} (?!(?:Flow|Flags|Doubts|Changed files)[ \t]*$)/m;

/**
 * An author's own words in a PR's body: what stands before treefy's part, and what closes the body after it. `sure` where that part is as
 * treefy wrote it, or there is none: else someone has written in it, or it can't be told from the author's, and to write the body again would lose
 * their words.
 */
export function wordsOf(text: string): {
  words: string;
  close: string;
  sure: boolean;
} {
  const body = text.replaceAll("\r\n", "\n");
  const start = START.exec(body);
  if (start) {
    const from = start.index + start[0].length;
    const end = body.lastIndexOf(END);
    const part = body.slice(from, end < from ? undefined : end);
    return {
      close: end < from ? "" : body.slice(end + END.length).trim(),
      sure: end >= from && markOf(part) === start[1],
      words: body.slice(0, start.index).trim(),
    };
  }
  // One from before the marks: the flags are always there, and the changed files after them
  const whole = `\n${body}`;
  const list = [...whole.matchAll(LIST)].at(-1);
  const flags = whole.lastIndexOf("\n## Flags\n", list?.index);
  if (!list || flags === -1) {
    return {
      close: "",
      sure: !/\n## (?:Flags|Changed files)[ \t]*\n/.test(`${whole}\n`),
      words: body.trim(),
    };
  }
  const flow = whole.search(FLOWS);
  const at = flow !== -1 && flow < flags ? flow : flags;
  const plain = whole
    .slice(at, list.index)
    .replaceAll(/^(`{3,}|~{3,})[^]*?^\1[ \t]*$/gm, "");
  return {
    close: whole.slice(list.index + list[0].length).trim(),
    sure: !OTHERS.test(plain),
    words: whole.slice(0, at).trim(),
  };
}
/** The most of an author's own words in a PR's body, in characters: past it, the reader looks for what to know first (ADR-176). */
export const WORDS = 1500;

/** Where the agent was unsure, one a line: its place and why. */
const doubted = (list: Doubted[]) =>
  list.length
    ? [
        "## Doubts",
        "",
        ...list.map(
          ({ file, lines: [a, b], doubt }) =>
            `- \`${file}:${b > a ? `${a}-${b}` : a}\`: ${quiet(doubt.why)}`
        ),
        "",
      ]
    : [];

/** GitHub's cap on a PR body, and on a comment, in characters. */
export const LIMIT = 65_536;

/** How each comment a PR's flows continue in starts, then its number of all of them: `## Flow, continued (1/2)`. */
export const CONTINUED = "## Flow, continued";

/**
 * A PR body and the comments its flows continue in (ADR-128). The body: the flows under `## Flow` (none when the change touches no
 * flow), the flags to answer, the doubts it holds, and the heading `treefy files` writes under. It holds the docs, in order, while it
 * stays within half GitHub's limit, the other half the room for what its author adds: why, the answers, the changed files. The docs
 * past it go in comments headed `CONTINUED`, as many as fit each, a doc never cut, and the body names them. A doc of a repo whose own
 * PR shows it (`elsewhere`, the repo's path to that PR's URL: a workspace's PR, the others of its branch) is left to that PR, a line
 * linking it in its place. Each flag has the answer its agent gave it (`said`, by the flag's words).
 */
export const parts = (
  r: Review,
  doubts: Doubted[] = [],
  elsewhere: Readonly<Record<string, string>> = {},
  said: Readonly<Record<string, string>> = {}
) => {
  const away = Object.entries(elsewhere);
  const docs = r.docs
    .filter((d) => !away.some(([path]) => d.path.startsWith(`${path}/`)))
    .map((d) => ({
      lines: flow(d, "###", quiet),
      path: d.path,
      title: quiet(html(d.title)),
    }));
  const rest = [...flagsOf(r, said), ...doubted(doubts), "## Changed files"];
  const size = (lines: string[]) => lines.join("\n").length;
  // The comments the docs past the body's first n continue in: as many as fit each, under its heading's room
  const comments = (n: number) =>
    docs.slice(n).reduce<string[][]>((all, d) => {
      const last = all.at(-1);
      if (last && size([...last, ...d.lines]) + 64 <= LIMIT) {
        last.push(...d.lines);
      } else {
        all.push([...d.lines]);
      }
      return all;
    }, []);
  const body = (n: number) =>
    `${[
      ...(r.docs.length
        ? [
            "## Flow",
            "",
            ...away.map(
              ([path, url]) => `- ${path}: its flows are in its own PR, ${url}`
            ),
            ...(away.length ? [""] : []),
            ...(n < docs.length
              ? [
                  `_The flows of ${docs
                    .slice(n)
                    .map((d) => `\`${d.path}\``)
                    .join(
                      ", "
                    )} are in the comments below, each headed Flow, continued: a PR body holds at most 65,536 characters._`,
                  "",
                ]
              : []),
            ...(n
              ? folded(
                  `${n} ${n === 1 ? "flow" : "flows"}: ${docs
                    .slice(0, n)
                    .map((d) => d.title)
                    .join(", ")}`,
                  docs.slice(0, n).flatMap((d) => d.lines)
                )
              : []),
          ]
        : []),
      ...rest,
    ].join("\n")}\n`;
  let n = docs.length;
  while (n && body(n).length > LIMIT / 2) {
    n -= 1;
  }
  const more = comments(n);
  return {
    body: body(n),
    comments: more.map(
      (lines, i) =>
        `${[`${CONTINUED} (${i + 1}/${more.length})`, "", ...lines].join("\n").trimEnd()}\n`
    ),
  };
};

/**
 * Whether a PR shows a doc's flows as they are now (ADR-128): one of its texts, its body or a comment they continue in, holds them
 * whole, as `parts` writes them, with no section after them that only an older copy has.
 */
export const carries = (texts: readonly string[], d: DocChange) => {
  const now = flow(d, "###", quiet).join("\n").trimEnd();
  return texts.some((x) =>
    x
      .split(now)
      .slice(1)
      .some((after) => !after.startsWith("\n\n#### "))
  );
};

/**
 * An answer that only says what its flag does, that no doc explains the code: "No tree doc covers it yet", whatever comes after, as a
 * doc that comes later explains nothing now; without a "yet", one that gives no reason.
 */
const restated = (answer: string) =>
  /^(?:there(?:'s| is| are) )?(?:no|not) (?:\w+ )?(?:(?:tree[- ]?)?docs?|flows?|nodes?|(?:yet )?documented|(?:yet )?covered)\b/i.test(
    answer
  ) &&
  (/\byet\b/i.test(answer.split(/[:;,.]/)[0]!) ||
    !/:\s*\S|\b(?:need(?:s|ed)?|require[sd]?|chang\w*|on purpose|because|since)\b/i.test(
      answer
    ));

/**
 * The answer a body's lines give a flag, worded `text`: `- <flag> → <answer>`, the flag written as the body writes it. Code no node
 * explains wants why it needs none, so that no doc covers it yet is no answer; beside must-read code it takes none: it needs its node.
 */
const answerOf = (lines: readonly string[], f: Flag, text = f.text) => {
  if (f.kind === "unexplained" && f.must) {
    return undefined;
  }
  const head = `- ${quiet(text)} → `;
  return lines
    .filter((l) => l.startsWith(head))
    .map((l) => l.slice(head.length).trim())
    .find((l) => l && !(f.kind === "unexplained" && restated(l)));
};

/** The lines of a PR body that answer something, `- … → …`: all an app needs of it to know its flags' answers. */
export const answerLines = (body: string) =>
  body
    .split(/\r?\n/)
    .filter((l) => /^- .+ → ./.test(l))
    .join("\n");

/** Each flag's answer a PR body gives, or the bodies of its PRs, one for each repo, by the flag's text (`saidOf`). */
export const answered = (
  r: Pick<Review, "repos" | "flags">,
  said: string | Bodies
) => {
  const bodies = typeof said === "string" ? { "": said } : said;
  return Object.fromEntries(
    r.flags.flatMap((f) => {
      const answer = saidOf(r, f, bodies);
      return answer ? [[f.text, answer]] : [];
    })
  );
};

/** The flags a PR body leaves unanswered (`answered`). */
export const unanswered = (r: Review, body: string) => {
  const said = answered(r, body);
  return r.flags.filter((f) => !said[f.text]);
};

/** What each repo's PR body says, by the repo's path in the review ("" for its own). */
export type Bodies = Readonly<Record<string, string>>;

/**
 * A flag's words, or its place, as the review of its own repo, at `repo` in this one, has them: that path off where a path of the
 * review stands (flags.ts), never in a reference as its doc has it, nor in a folder of the repo that has the repo's name.
 */
export const own = (words: string, repo: string) =>
  repo
    ? words.replaceAll(
        new RegExp(
          `(^|: the root tree, | in (?=[^:]*$)|: (?=[^:]* has \\d+ lines?$))${escapeRegExp(repo)}/`,
          "g"
        ),
        "$1"
      )
    : words;

/** The answer a flag of a whole change has: in its own repo's PR body, as that repo's review words it, or in the change's own. */
function saidOf(r: Pick<Review, "repos">, f: Flag, bodies: Bodies) {
  const path = f.kind === "unexplained" ? f.file : f.doc;
  const repo = repoIn(
    r.repos.map((x) => x.path),
    path
  );
  const inBody = (body: string | undefined, text: string) =>
    body ? answerOf(body.split("\n"), f, text) : undefined;
  return (
    inBody(bodies[""], f.text) ??
    (repo ? inBody(bodies[repo], own(f.text, repo)) : undefined)
  );
}

/** A change's flags no one answered: neither the PR of the repo each is in, nor the reviewer (`mine`, by the flag's text). */
export const openFlags = (
  r: Pick<Review, "repos" | "flags">,
  bodies: Bodies = {},
  mine: Readonly<Record<string, string>> = {}
) => r.flags.filter((f) => !mine[f.text]?.trim() && !saidOf(r, f, bodies));

/** The code an agent says needs no node, answering its flag in a PR body: each file, and the agent's reason. */
export const excused = (r: Pick<Review, "repos" | "flags">, bodies: Bodies) =>
  r.flags.flatMap((f) => {
    const why = f.kind === "unexplained" && saidOf(r, f, bodies);
    return why ? [{ file: f.file, why }] : [];
  });

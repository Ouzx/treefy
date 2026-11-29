import type { ReviewNote } from "@treefy/core";

/** A note on lines of a file, as a comment thread there: its words and the agent's reply, open or resolved. */
export interface Thread {
  id: string;
  /** The file's absolute path, and its lines from 0. */
  file: string;
  lines: [number, number];
  resolved: boolean;
  /** What it asks: a must-fix, a question, an FYI, or a note. */
  label: string;
  comments: { author: "you" | "agent"; body: string }[];
}

/** The notes on lines of a file, as threads; their paths start at the home's root, `root`. */
export const threadsOf = (
  notes: readonly ReviewNote[],
  root: string
): Thread[] =>
  notes.flatMap((n) =>
    n.at.file && n.at.lines
      ? [
          {
            id: n.id,
            file: `${root}/${n.at.file}`,
            lines: [n.at.lines[0] - 1, n.at.lines[1] - 1] as [number, number],
            resolved: !!n.resolved,
            label: n.kind === "fyi" ? "FYI" : (n.kind ?? "note"),
            comments: [
              {
                author: "you" as const,
                body: n.suggest
                  ? [
                      n.text.trimEnd(),
                      "",
                      "```diff",
                      ...n.suggest.from.split("\n").map((l) => `-${l}`),
                      ...n.suggest.to.split("\n").map((l) => `+${l}`),
                      "```",
                    ].join("\n")
                  : n.text,
              },
              ...(n.reply ? [{ author: "agent" as const, body: n.reply }] : []),
            ],
          },
        ]
      : []
  );

import { parseArgs } from "node:util";
import type { ParseArgsOptionsConfig } from "node:util";

// What every command is: its line in treefy --help, how it's called, and what it does with the words given. A command gives back what it
// says and never prints, so a shell and an MCP client run the same ones

/** Where a command runs, and what comes to it beside its words. */
export interface Ctx {
  /** The folder it runs in, which a path given is read from. */
  dir: string;
  /** What comes on stdin, or an MCP call's `text`: read only by a command that wants it. */
  stdin: () => Promise<string>;
  /** Stdin is a terminal, so nothing was piped in, and a question can be asked. */
  terminal?: boolean;
}

/** What a command says, and its exit code when that isn't 0. */
export type Said = string | { text: string; code: number };

export interface Command {
  name: string;
  /** Another name it answers to. */
  also?: string;
  /** What it does, its line in treefy --help. */
  does: string;
  /** Each way to call it, without `treefy`. */
  use: readonly string[];
  /** What its ways of being called don't say. */
  more?: string;
  /** Whether a call with these words changes something: an MCP client asks before one that does. */
  writes?: (words: readonly string[]) => boolean;
  run: (words: string[], ctx: Ctx) => Promise<Said>;
}

/** A call that fits no way of using the command: its help is the answer, and the exit code 2. */
export class Misused extends Error {}
/** Ends a call that fits none of its command's ways. */
export const misused = (why = ""): never => {
  throw new Misused(why);
};

/** A command's words read: its options, `--json` always one, and the rest, at most `most` of them. A value may start with a dash. */
export function read<const T extends ParseArgsOptionsConfig>(
  words: readonly string[],
  options: T,
  most = 1
) {
  const takes = (w?: string) =>
    w?.startsWith("--") && options[w.slice(2)]?.type === "string";
  const args = words.flatMap((w, i) =>
    takes(words[i - 1])
      ? []
      : takes(w) && i + 1 < words.length
        ? [`${w}=${words[i + 1]}`]
        : [w]
  );
  const parsed = () =>
    parseArgs({
      args,
      allowPositionals: true,
      options: { ...options, json: { type: "boolean" } } as T & {
        json: { type: "boolean" };
      },
    });
  let found: ReturnType<typeof parsed>;
  try {
    found = parsed();
  } catch (e) {
    return misused((e as Error).message);
  }
  const { values, positionals } = found;
  if (positionals.length > most) {
    throw new Error(`too many words: ${positionals.slice(most).join(" ")}`);
  }
  return { values, rest: positionals };
}

/** The first word when it's one of these, and the words after it; else none, and them all. */
export const verbIn = <V extends string>(
  words: string[],
  verbs: readonly V[]
): [V | undefined, string[]] =>
  verbs.includes(words[0] as V)
    ? [words[0] as V, words.slice(1)]
    : [undefined, words];

/** What a command read, as JSON with `--json`, else in words. */
export const show = (
  json: boolean | undefined,
  data: unknown,
  text: () => string
) => (json ? `${JSON.stringify(data, null, 2)}\n` : text());

/** Words given as an argument, or on stdin for none or a `-`. */
export const wordsOf = async (ctx: Ctx, given?: string) =>
  given === undefined || given === "-" ? ctx.stdin() : given;

/** Whether a call's first word is one that changes a thing. */
export const changes = (words: readonly string[]) =>
  ["add", "set", "edit", "move", "delete"].includes(words[0] ?? "");
/** Whether a call has one of these options. */
export const has = (words: readonly string[], ...options: string[]) =>
  words.some((w) => options.includes(w.split("=")[0]!));

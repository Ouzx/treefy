/**
 * Where notes and tours are kept for a folder: the outermost repo around it, so the server at a workspace's top and an agent in a
 * submodule, or in a worktree of one, meet. Anchors' paths start at its root; the store is a folder in its git folder.
 */
export async function home(
  io: Pick<Io, "git">,
  dir: string
): Promise<{ root: string; store: string }> {
  const ask = async (at: string, what: string) =>
    (
      await io.git(["-C", at, "rev-parse", "--path-format=absolute", what])
    ).trim();
  const common = await ask(dir, "--git-common-dir");
  // A submodule's git folder is in its superproject's .git/modules/, or, checked out in a worktree of that one, in the worktree's own
  // folder in .git, which goes with it: the first one there is the outermost. git writes this path with forward slashes everywhere,
  // so the core needs no path module
  const around = /^(.*?)\/\.git\/(?:worktrees\/[^/]+\/)?modules\//.exec(
    common
  )?.[1];
  // A repo whose git folder isn't its .git, a bare clone's worktree or one that keeps it elsewhere, is where it is checked out
  const root =
    around ??
    (common.endsWith("/.git")
      ? common.slice(0, -"/.git".length)
      : await ask(dir, "--show-toplevel"));
  // A submodule that keeps its git folder in its checkout, as adding an existing clone leaves it: its superproject's home
  const up = await ask(root, "--show-superproject-working-tree");
  return up
    ? home(io, up)
    : {
        root,
        store: `${around === undefined ? common : `${root}/.git`}/treefy`,
      };
}

/** How a review reaches a repository. The CLI and the mod each pass their own; tests run it on fixture repos. */
export interface Io {
  /** Runs git with these arguments; resolves what it prints when git exits 0 or 1 (its "no": no match, no merge base), and rejects otherwise. */
  git(args: string[]): Promise<string>;
  /** The text of the file at `path` in the folder `root`, or undefined when there is none, or when it lies outside `root` once links are resolved. */
  read(root: string, path: string): Promise<string | undefined>;
  /** Its size in bytes, as `read` would find it, or undefined. Without it, an untracked file is read whole to be measured. */
  size?(root: string, path: string): Promise<number | undefined>;
  /** Whether it is a file its owner may run, for one git doesn't track yet; never a link. Without it, none is said to be. */
  program?(root: string, path: string): Promise<boolean>;
  /** Where a link leads, as it's written in it; undefined for anything that isn't one. Without it, an untracked link reads as the file it leads to. */
  link?(root: string, path: string): Promise<string | undefined>;
  /**
   * The text of each file named `<commit>:<path>` in the repo at `dir`, in the names' order, undefined for one that isn't there: read by
   * one git, however many. Without it, each is a `git show` of its own (review/repo.ts#texts).
   */
  texts?(dir: string, names: string[]): Promise<(string | undefined)[]>;
}

export type Status = "added" | "deleted" | "modified" | "renamed";

/** A run of changed lines with the lines around it, as git writes it under `@@ -old,oldLines +new,newLines @@ context`. */
export interface Hunk {
  old: number;
  oldLines: number;
  new: number;
  newLines: number;
  /** What git wrote after the second `@@`: often the enclosing function. */
  context: string;
  /** Each line led by ` `, `+` or `-`, or `\` after a line with no newline at the end of its file. */
  lines: string[];
}

/**
 * A changed file: its path (after the change), the path it had before a rename, and its hunks; a binary file has none. One shown
 * with no lines, a binary or an untracked file not read, keeps its new blob id when it has one, so its mark follows its content;
 * an untracked file past the ones read keeps its size too, where the `Io` gives one. One whose lines aren't UTF-8 (`garbled`) keeps
 * its blob id too. `unread` says why a repo inside shows no files, or why an untracked file's
 * lines weren't read. `retyped`, a file that became a link or the other way: its one hunk is all of both, no change of lines to undo.
 * `executable`, one that is new as a program, or that git's mode made one, or one no longer.
 */
export interface FileChange {
  path: string;
  from?: string;
  status: Status;
  binary?: true;
  retyped?: true;
  executable?: boolean;
  blob?: string;
  size?: number;
  hunks: Hunk[];
  unread?: string;
}

/** What a change did to its file's mode, in words; none where it left it, or a new file is no program. */
export const modeSaid = ({
  executable,
  status,
}: Pick<FileChange, "executable" | "status">) =>
  executable === undefined
    ? undefined
    : executable
      ? status === "added"
        ? "executable"
        : "now executable"
      : "no longer executable";

/** Whether a change's lines hold a sign that stands for a byte that isn't UTF-8: two such lines read alike whatever letters they hold, so only the file's blob tells them apart. */
export const garbled = ({ hunks }: Pick<FileChange, "hunks">) =>
  hunks.some((h) => h.lines.some((l) => l.includes("\uFFFD")));

const ESCAPES: Record<string, string> = {
  a: "\u0007",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

/** A path as git writes it: in quotes, with C escapes, when it holds a quote, a backslash or a control character. */
export const unquote = (s: string) =>
  s.startsWith('"')
    ? s
        .slice(1, -1)
        .replaceAll(/\\(?:([0-7]{3})|(.))/g, (_, oct?: string, c?: string) =>
          oct ? String.fromCharCode(parseInt(oct, 8)) : (ESCAPES[c!] ?? c!)
        )
    : s;

/** The path on a `---` or `+++` line, without its a/ or b/; undefined for /dev/null. */
const side = (s: string) => {
  const path = unquote(s.replace(/\t$/, ""));
  return path === "/dev/null" ? undefined : path.slice(2);
};

/** The path on a `diff --git a/x b/x` line: both halves name it, so it splits in the middle; quoted halves split at the quote. */
const both = (s: string) => {
  const quoted = /^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*")$/.exec(s);
  if (quoted) {
    return unquote(quoted[2]!).slice(2);
  }
  return s.slice((s.length + 1) / 2 + 2);
};

/**
 * A file that changed its kind, as to a link, which git writes as the file gone, then new: one change of the whole file, so its path
 * names one file, and a node that explains what went doesn't pass for one of what came.
 */
function retyped(gone: FileChange, came: FileChange): FileChange {
  const [a, b] = [gone.hunks[0], came.hunks[0]];
  const hunk = {
    old: a?.old ?? 0,
    oldLines: a?.oldLines ?? 0,
    new: b?.new ?? 0,
    newLines: b?.newLines ?? 0,
    context: "",
    lines: [...(a?.lines ?? []), ...(b?.lines ?? [])],
  };
  return {
    ...came,
    status: "modified",
    retyped: true,
    hunks: came.binary || !hunk.lines.length ? [] : [hunk],
  };
}

/** `git diff` output, file by file. A hunk's lines are counted from its header, so a line that reads like a header is content. */
export function patch(text: string): FileChange[] {
  const out: FileChange[] = [];
  const lines = text.split("\n");
  let file: FileChange | undefined;
  // The new blob id on a file's index line; none when the file is gone
  let blob: string | undefined;
  for (let i = 0; i < lines.length;) {
    const line = lines[i++]!;
    if (line.startsWith("diff --git ")) {
      out.push(
        (file = { path: both(line.slice(11)), status: "modified", hunks: [] })
      );
      blob = undefined;
    } else if (!file) {
      continue;
    } else if (line.startsWith("rename from ")) {
      Object.assign(file, { from: unquote(line.slice(12)), status: "renamed" });
    } else if (line.startsWith("rename to ")) {
      file.path = unquote(line.slice(10));
    } else if (line.startsWith("new file mode")) {
      file.status = "added";
      if (line.endsWith("755")) {
        file.executable = true;
      }
    } else if (line.startsWith("deleted file mode")) {
      file.status = "deleted";
    } else if (line.startsWith("new mode ")) {
      file.executable = line.endsWith("755");
    } else if (line.startsWith("index ")) {
      blob = /\.\.(0*[1-9a-f][0-9a-f]*)/.exec(line)?.[1];
    } else if (line.startsWith("Binary files ")) {
      Object.assign(file, { binary: true }, blob && { blob });
    } else if (line.startsWith("--- ") || line.startsWith("+++ ")) {
      file.path = side(line.slice(4)) ?? file.path;
    } else {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
      if (!m) {
        continue;
      }
      const hunk: Hunk = {
        old: +m[1]!,
        oldLines: +(m[2] ?? 1),
        new: +m[3]!,
        newLines: +(m[4] ?? 1),
        context: m[5]!,
        lines: [],
      };
      let [o, n] = [hunk.oldLines, hunk.newLines];
      while (
        i < lines.length &&
        (o > 0 || n > 0 || lines[i]!.startsWith("\\"))
      ) {
        const l = lines[i]!;
        if (l.startsWith("\\")) {
          hunk.lines.push(l);
        } else if (l.startsWith("-")) {
          (hunk.lines.push(l), o--);
        } else if (l.startsWith("+")) {
          (hunk.lines.push(l), n--);
        } else if (l === "" || l.startsWith(" ")) {
          (hunk.lines.push(l || " "), o--, n--);
        } else {
          break;
        }
        i++;
      }
      file.hunks.push(hunk);
      if (blob && garbled({ hunks: [hunk] })) {
        file.blob = blob;
      }
    }
  }
  return out.flatMap((f, i) => {
    const [was, next] = [out[i - 1], out[i + 1]];
    const pair = (a?: FileChange, b?: FileChange) =>
      a?.status === "deleted" && b?.status === "added" && a.path === b.path;
    return pair(f, next) ? [] : pair(was, f) ? [retyped(was!, f)] : [f];
  });
}

/** A fence line that opens a code block. */
export type Fence = {
  indent: number;
  char: string;
  length: number;
  info: string;
};

/**
 * A line that opens a fenced code block, as CommonMark reads it: 0–3 spaces, then 3 or more
 * backticks or tildes; after backticks, the rest of the line holds none.
 */
export function opener(line: string): Fence | undefined {
  const m = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m || (m[2]![0] === "`" && m[3]!.includes("`"))) {
    return undefined;
  }
  return {
    indent: m[1]!.length,
    char: m[2]![0]!,
    length: m[2]!.length,
    info: m[3]!.trim(),
  };
}

/** Whether a line closes a fence: 0–3 spaces, the fence's character at least as many times, then only spaces. */
export function closes(line: string, fence: Fence) {
  const m = /^ {0,3}(`+|~+)[ \t]*$/.exec(line);
  return !!m && m[1]![0] === fence.char && m[1]!.length >= fence.length;
}

/** A piece of a Markdown text: prose, or a closed fenced code block. */
export interface Block {
  /** Its lines as written (CRLF read as LF); the pieces, joined with \n, give the text back. */
  source: string;
  /** A fenced code block only: its lines without the fence's indent, fence lines included. */
  code?: string;
}

/** A Markdown text cut into prose and fenced code blocks; a fence never closed stays prose. */
export function blocks(md: string): Block[] {
  const out: Block[] = [];
  let prose: string[] = [];
  let open: { fence: Fence; lines: string[] } | undefined;
  const flush = () => {
    if (prose.length) {
      out.push({ source: prose.join("\n") });
    }
    prose = [];
  };
  for (const line of md.replaceAll(/\r\n?/g, "\n").split("\n")) {
    if (open) {
      open.lines.push(line);
      if (!closes(line, open.fence)) {
        continue;
      }
      const cut = new RegExp(`^ {0,${open.fence.indent}}`);
      out.push({
        source: open.lines.join("\n"),
        code: open.lines.map((l) => l.replace(cut, "")).join("\n"),
      });
      open = undefined;
      continue;
    }
    const fence = opener(line);
    if (!fence) {
      prose.push(line);
      continue;
    }
    flush();
    open = { fence, lines: [line] };
  }
  if (open) {
    prose.push(...open.lines);
  }
  flush();
  return out;
}

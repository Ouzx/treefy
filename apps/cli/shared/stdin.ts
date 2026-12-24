import { readFileSync, readlinkSync } from "node:fs";

/** How long Claude Code's shell may leave its own stdin silent before a command that reads it says so, in ms. */
const SILENT = 5000;

/**
 * Whether stdin is the one Claude Code's shell runs with, handed on to this command as it is. In a call that holds a heredoc, that is a
 * socket nobody writes to or closes, so a command given no words would wait on it for as long as the call may take. A pipe, a file and a
 * socket of this command's own were given to it, words coming or not. Linux only, where /proc tells.
 */
function handedOn() {
  try {
    const own = readlinkSync("/proc/self/fd/0");
    return (
      !!process.env.CLAUDECODE &&
      own.startsWith("socket:") &&
      own === readlinkSync(`/proc/${process.ppid}/fd/0`)
    );
  } catch {
    return false;
  }
}

/**
 * What comes on stdin, to its end, however long that takes. Only on Claude Code's shell's own (`handedOn`), silent from the start, it
 * stops waiting after a while, and refuses rather than take the silence for no words: some program there may still be to write them.
 */
export async function stdin() {
  if (!handedOn()) {
    return readFileSync(0, "utf-8");
  }
  const silent = setTimeout(
    () =>
      process.stdin.destroy(
        new Error(
          "nothing came on stdin, which this shell leaves open, so nothing is written: give the tree or the words there, or </dev/null for a title alone or to take words away"
        )
      ),
    SILENT
  );
  const came: Buffer[] = [];
  for await (const part of process.stdin) {
    clearTimeout(silent);
    came.push(part as Buffer);
  }
  clearTimeout(silent);
  return Buffer.concat(came).toString("utf-8");
}

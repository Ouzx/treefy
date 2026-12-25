import { help, run } from "./commands";
import pkg from "./package.json";
import { Misused } from "./shared/command";
import { leaveHook } from "./shared/repo";
import { stdin } from "./shared/stdin";
import { mcp } from "./verbs/mcp";

const words = process.argv.slice(2);

// check --commit alone reads the index git's hook names, what the commit holds, and leaves it then (verbs/commit.ts#commitFlags)
if (!(words[0] === "check" && words[1] === "--commit")) {
  leaveHook();
}

try {
  if (words[0] === "--version" && words.length === 1) {
    process.stdout.write(`${pkg.version}\n`);
  } else if (words[0] === "mcp" && words.length === 1) {
    await mcp();
  } else if (words.length) {
    const { text, code } = await run(words, {
      dir: ".",
      stdin,
      terminal: process.stdin.isTTY,
    });
    process.stdout.write(text);
    process.exitCode = code;
  } else {
    throw new Misused(help().trimEnd());
  }
} catch (e) {
  console.error(
    e instanceof Misused
      ? e.message
      : `treefy: ${e instanceof Error ? e.message : e}`
  );
  process.exit(e instanceof Misused ? 2 : 1);
}

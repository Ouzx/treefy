import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

import { wordsOf } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { afterEach, expect, test } from "vitest";

import { run, say } from "../shared/workspace";
import { partedOf } from "./pr.write";

const PATH = process.env.PATH;
afterEach(() => {
  process.env.PATH = PATH;
});

const URL = "https://github.com/o/r/pull/7";
const DOC = "# Jobs\n\n```tree\njobs\n└── send it → src/job.ts#send\n```\n";
const job = (n: number) => `export function send() {\n  return ${n};\n}\n`;

/** A repo with a branch pushed to a bare origin, and a gh that keeps the PR in a file and writes down what it's asked. */
function made() {
  const dir = fx.repo({ "docs/index.md": DOC, "src/job.ts": job(1) });
  const origin = `${fx.scratch()}/origin.git`;
  fx.git(dir, "init", "-q", "--bare", origin);
  fx.git(dir, "remote", "add", "origin", origin);
  fx.git(dir, "push", "-q", "origin", "main");
  fx.git(dir, "checkout", "-qb", "wt/send");
  fx.commit(dir, { "src/job.ts": job(2) }, "feat: two");
  const bin = fx.scratch();
  writeFileSync(
    `${bin}/gh`,
    `#!/bin/sh
d=${bin}
echo "$*" >> $d/asked
body() { while [ $# -gt 0 ]; do if [ "$1" = --body-file ]; then cp "$2" $d/body; fi; shift; done; }
case "$1 $2" in
  "pr create") body "$@"; echo ${URL} ;;
  "pr edit") body "$@" ;;
  "pr view")
    case "$*" in
      *"--json comments") if [ -f $d/comments ]; then echo '{"comments":'$(cat $d/comments)'}'; else echo '{"comments":[]}'; fi ;;
      *) if [ -f $d/body ]; then node -e 'console.log(JSON.stringify({baseRefName:"main",headRefName:"wt/send",state:"OPEN",url:"${URL}",comments:[],body:require("fs").readFileSync("'$d'/body","utf8")}))'; else echo "no pull requests found for branch" >&2; exit 1; fi ;;
    esac ;;
esac
`
  );
  chmodSync(`${bin}/gh`, 0o755);
  process.env.PATH = `${bin}:${PATH}`;
  return {
    body: () => readFileSync(`${bin}/body`, "utf-8"),
    asked: () =>
      existsSync(`${bin}/asked`) ? readFileSync(`${bin}/asked`, "utf-8") : "",
    dir,
    talk: (comments: object[]) =>
      writeFileSync(`${bin}/comments`, JSON.stringify(comments)),
    put: (text: string) => writeFileSync(`${bin}/body`, text),
    words: (text: string) => {
      const file = `${bin}/words.md`;
      writeFileSync(file, text);
      return file;
    },
  };
}

test("a branch's PR is opened with its words, flows, flags and files in one go, and written again with what it has (ADR-176)", async () => {
  const { asked, body, dir, put, words } = made();
  const file = words("Sends two.\n\n---\nMade by me.\n");
  const open = ["pr", "write", "--words", file, "--title", "Send two"];
  // Nothing is sent before the branch is on origin
  await expect(say(dir, open)).rejects.toThrow(
    "git push -u origin wt/send first"
  );
  expect(asked()).toBe("");
  fx.git(dir, "push", "-q", "-u", "origin", "wt/send");
  expect(await say(dir, open)).toBe(`Opened ${URL}\n`);
  expect(asked()).toContain(
    "pr create --base main --head wt/send --title Send two"
  );
  const text = body();
  expect(text).toMatch(
    /^Sends two\.\n\n<!-- treefy \w+ -->\n\n## Flow\n\n<details>\n<summary>1 flow: Jobs</
  );
  expect(text).toMatch(
    /## Changed files\n\n<details>\n<summary>\+1 −1<\/summary>\n<pre>\n[^]*<a href="https:\/\/github\.com\/o\/r\/pull\/7\/files#diff-[^]*<\/pre>\n<\/details>\n\n<!-- \/treefy -->\n\nMade by me\.\n$/
  );
  expect(wordsOf(text)).toEqual({
    close: "Made by me.",
    sure: true,
    words: "Sends two.",
  });
  // Written again after a commit, its words as they are
  fx.commit(dir, { "src/job.ts": job(3) }, "feat: three");
  fx.git(dir, "push", "-q", "origin", "wt/send");
  expect(await say(dir, ["pr", "write"])).toBe(`Wrote ${URL}\n`);
  expect(wordsOf(body())).toEqual({
    close: "Made by me.",
    sure: true,
    words: "Sends two.",
  });
  expect(asked().match(/pr create/g)).toHaveLength(1);
  // Words someone put in treefy's part are never written over unasked
  const theirs = body().replace(
    "## Flags",
    "## For ops\n\nStop it first.\n\n## Flags"
  );
  put(theirs);
  await expect(say(dir, ["pr", "write"])).rejects.toThrow("would lose them");
  expect(body()).toBe(theirs);
});

test("of the comments there, only the ones treefy wrote for this PR go: not another's, nor one of yours that starts alike", async () => {
  const { asked, dir, talk, words } = made();
  fx.git(dir, "push", "-q", "-u", "origin", "wt/send");
  const comment = (id: number, body: string, mine = true) => ({
    body,
    url: `${URL}#issuecomment-${id}`,
    viewerDidAuthor: mine,
  });
  talk([
    comment(1, "## Flow, continued (1/1)\n\nold"),
    comment(2, "## Flow, continued on Monday\n\nmine"),
    comment(3, "## Flow, continued (1/1)\n\ntheirs", false),
  ]);
  await say(dir, [
    "pr",
    "write",
    "--words",
    words("Why.\n"),
    "--title",
    "Send",
  ]);
  expect(asked().match(/^api .*$/gm)).toEqual([
    "api -X DELETE --hostname github.com repos/o/r/issues/comments/1",
  ]);
});

test("what closes the body: under the last line of dashes, none in code nor one that makes a heading, whatever the line ends", () => {
  expect(partedOf("Why.\r\n\r\n---\r\nBy me.\r\n")).toEqual({
    close: "By me.",
    words: "Why.",
  });
  const code =
    "Why.\n\n```yaml\na: 1\n\n---\nb: 2\n```\n\nA title\n---\n\nMore.";
  expect(partedOf(code)).toEqual({ close: undefined, words: code });
});

test("nothing is sent while a flag is unanswered, with no words or title, or from the integration branch; long words are told", async () => {
  const { asked, body, dir, words } = made();
  fx.commit(dir, { "src/new.ts": "export const a = 1;\n" }, "feat: new");
  fx.git(dir, "push", "-q", "-u", "origin", "wt/send");
  const long = words(`${"It sends. ".repeat(200)}\n`);
  await expect(say(dir, ["pr", "write"])).rejects.toThrow("say what it does");
  await expect(say(dir, ["pr", "write", "--words", long])).rejects.toThrow(
    "a new PR needs --title"
  );
  const all = ["pr", "write", "--words", long, "--title", "Send"];
  await expect(say(dir, all)).rejects.toThrow(
    "flags left unanswered, and nothing sent"
  );
  expect(asked()).not.toMatch(/pr (create|edit)/);
  const [{ id }] = JSON.parse(run(["flags", "--json"], dir)[1]) as [
    { id: string },
  ];
  await say(dir, ["flag", "set", id, "A constant nothing reads yet"]);
  expect(await say(dir, all)).toMatch(
    /^Opened .*\nYour own words are 1,999 characters, past 1,500/
  );
  expect(body()).toContain("<summary>1 answered</summary>");
  fx.git(dir, "checkout", "-q", "main");
  await expect(say(dir, all)).rejects.toThrow("a PR is of a branch of its own");
});

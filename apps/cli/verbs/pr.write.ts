import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { CONTINUED, integration, quiet, WORDS, wordsOf } from "@treefy/core";
import type { Gh } from "@treefy/local/modules/prs/prs";
import { io } from "@treefy/local/shared/io";

import { git, prOf, topOf } from "../shared/repo";
import { openIn } from "./check";
import { files, into } from "./files";
import { prPartsOf } from "./review";

/** What a PR's text is written from: its author's words, read from a file or stdin, or none, those it has. */
export interface Written {
  words?: string;
  title?: string;
  base?: string;
  draft?: boolean;
}

/** Whether an author's words are past what a reader takes in before the code, said so, else nothing. */
export const tooLong = (words: string) =>
  words.length > WORDS
    ? `Your own words are ${words.length.toLocaleString("en")} characters, past ${WORDS.toLocaleString("en")}: say what it does, the three places to look first at most, and what was checked and what wasn't; what each commit did is in the commits.\n`
    : "";

/** A line of dashes: what stands under the last one in an author's words closes the body, as who wrote it. */
const CLOSES = /\n---[ \t]*\n(?![^]*\n---[ \t]*\n)/;

/**
 * Opens the branch's PR in the repo around a folder, or writes the open one's text again (ADR-176), in one go: its author's words, those it
 * has where none are given, then its flows, its flags with the answers kept to them, its doubts and its changed files, and the comments its
 * flows go on in. Refused with nothing sent while a flag is unanswered or the branch isn't pushed.
 */
export async function writePr(dir: string, how: Written, run: Gh) {
  const top = topOf(dir);
  const branch = git("-C", top, "branch", "--show-current").trim();
  const main = await integration(io, top);
  if (!branch || main.some((x) => x.endsWith(`/${branch}`))) {
    throw new Error(
      `${branch || "no branch"} is checked out here: a PR is of a branch of its own`
    );
  }
  const at = (rev: string) =>
    git("-C", top, "for-each-ref", "--format=%(objectname)", rev).trim();
  if (at(`refs/remotes/origin/${branch}`) !== at(`refs/heads/${branch}`)) {
    throw new Error(
      `origin doesn't have ${branch} as it is here: git push -u origin ${branch} first`
    );
  }
  let why = "";
  const open = await prOf(top, branch, (x) => (why = x));
  if (why) {
    throw new Error(`GitHub didn't say whether ${branch} has a PR: ${why}`);
  }
  const had = wordsOf(open?.body ?? "");
  const [given, closing] = how.words?.split(CLOSES) ?? [];
  const words = (given ?? had.words).trim();
  const close = (closing ?? had.close).trim();
  if (!words) {
    throw new Error("say what it does: --words <file>, or - for stdin");
  }
  if (!open && !how.title) {
    throw new Error("a new PR needs --title");
  }
  const target = main[0]?.split("/").at(-1) ?? "main";
  const base = how.base ?? open?.base ?? target;
  // Stacked on another branch, it's read since that one: origin's, as GitHub compares it
  const word = main.some((x) => x.endsWith(`/${base}`))
    ? undefined
    : `commit:origin/${base}..HEAD`;
  const { body, comments } = await prPartsOf(top, word);
  const text = `${words}\n\n${body}`;
  const left = await openIn(top, text, word);
  if (left.length) {
    throw new Error(
      `flags left unanswered, and nothing sent; fix each, or treefy flag set <id> "<why>"${word ? ` --of ${word}` : ""}, the ids by treefy flags${word ? ` ${word}` : ""}:\n${left.map((f) => `- ${quiet(f.text)}`).join("\n")}`
    );
  }
  const folder = mkdtempSync(join(tmpdir(), "treefy-pr-"));
  try {
    const file = join(folder, "body.md");
    writeFileSync(file, text);
    const url =
      open?.url ??
      (
        await run(
          [
            "pr",
            "create",
            "--base",
            base,
            "--head",
            branch,
            "--title",
            how.title!,
            "--body-file",
            file,
            ...(how.draft ? ["--draft"] : []),
          ],
          top
        )
      )
        .trim()
        .split("\n")
        .at(-1)!;
    // The files link into the PR, so it has to be there first
    into(file, (room) =>
      files(`origin/${base}`, `${url}/files`, room - close.length - 2, top)
    );
    if (close) {
      writeFileSync(
        file,
        `${readFileSync(file, "utf-8").trimEnd()}\n\n${close}\n`
      );
    }
    await run(
      [
        "pr",
        "edit",
        url,
        "--body-file",
        file,
        ...(open && how.title ? ["--title", how.title] : []),
        ...(open && how.base ? ["--base", how.base] : []),
      ],
      top
    );
    await goOn(url, comments, top, run, folder);
    return `${open ? "Wrote" : "Opened"} ${url}\n${tooLong(words)}`;
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

/** The comments a PR's flows go on in, written over the ones there, one more or fewer as they take: only your own, headed so. */
async function goOn(
  url: string,
  texts: readonly string[],
  top: string,
  run: Gh,
  folder: string
) {
  const { comments } = JSON.parse(
    await run(["pr", "view", url, "--json", "comments"], top)
  ) as { comments: { body: string; url: string; viewerDidAuthor: boolean }[] };
  const mine = comments.filter(
    (c) => c.viewerDidAuthor && c.body.startsWith(CONTINUED)
  );
  // Its repo and its number, from https://<host>/<owner>/<repo>/pull/<n>#issuecomment-<id>
  const api = (c: { url: string }) => {
    const [, repo, id] = /\/([^/]+\/[^/]+)\/pull\/\d+#issuecomment-(\d+)$/.exec(
      c.url
    )!;
    return `repos/${repo}/issues/comments/${id}`;
  };
  for (const [i, text] of texts.entries()) {
    const file = join(folder, `flow-${i}.md`);
    writeFileSync(file, text);
    const old = mine[i];
    // oxlint-disable-next-line no-await-in-loop -- in their order, as a reader finds them
    await run(
      old
        ? ["api", "-X", "PATCH", api(old), "-F", `body=@${file}`]
        : ["pr", "comment", url, "--body-file", file],
      top
    );
  }
  for (const old of mine.slice(texts.length)) {
    // oxlint-disable-next-line no-await-in-loop -- few, if any
    await run(["api", "-X", "DELETE", api(old)], top);
  }
}

/** The words a command is given: a file's, or stdin's. */
export const wordsAt = async (
  dir: string,
  file: string | undefined,
  stdin: () => Promise<string>
) =>
  file === undefined
    ? undefined
    : file === "-"
      ? await stdin()
      : readFileSync(resolve(dir, file), "utf-8");

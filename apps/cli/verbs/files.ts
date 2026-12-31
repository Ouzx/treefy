import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

import { LIMIT, parse, plural, tidy } from "@treefy/core";

import { misused } from "../shared/command";
import type { Command } from "../shared/command";
import { git } from "../shared/repo";

/**
 * The files changed since the branch left <base>, as a tree in a <pre> block: the lines each adds and removes,
 * its name linking to its first hunk on the diff page at <url> (GitHub anchors a file at diff-<sha256 of its path>). In `room`
 * characters: with no links where they'd take more, and where the names alone would, each folder with its files counted.
 */
export function files(base: string, url: string, room = Infinity, dir = ".") {
  const changes = (...opts: string[]) =>
    git(
      "-C",
      dir,
      "-c",
      "core.quotePath=false",
      "diff-tree",
      "-r",
      "--merge-base",
      "-M",
      ...opts,
      "--end-of-options",
      base,
      "HEAD"
    );
  const first = new Map<string, string>(); // where each file's first hunk starts: R<new line>, or L<old line> if it only removes
  let path = "";
  for (const line of changes("-p", "-U0").split("\n")) {
    const file = /^(?:---|\+\+\+) ("?)[ab]\/(.*?)\1\t?$/.exec(line); // Git quotes a path that holds " or \\
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (file) {
      path = file[1] ? JSON.parse(`"${file[2]}"`) : file[2]!;
    } else if (hunk && !first.has(path)) {
      first.set(path, hunk[3] === "0" ? `L${hunk[1]}` : `R${hunk[2]}`);
    }
  }
  // Each file's lines added and removed (a binary's count as - -); a renamed one's paths after it, old then new
  const parts = changes("--numstat", "-z").split("\0");
  const list: { add: string; del: string; path: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const [, add = "", del = "", named] =
      /^(\S+)\t(\S+)\t(.*)$/s.exec(parts[i]!) ?? [];
    if (named !== undefined) {
      i += named ? 0 : 2;
      list.push({ add, del, path: named || parts[i]! });
    }
  }
  const counts = (of: typeof list) => {
    const sum = (key: "add" | "del") =>
      of.reduce((n, f) => n + (Number(f[key]) || 0), 0);
    return `+${sum("add")} −${sum("del")}`;
  };
  // Each directory, then its files, a line each, whatever a name holds; Tidy draws the rails and lines up the dots
  const inLine = (name: string) => name.replaceAll(/[\r\n]/g, " ");
  type Row = { text: string; path?: string };
  const top = { text: `Changed files ... ${counts(list)}` };
  const rows: Row[] = [top];
  const folders: Row[] = [top];
  for (const [dir, group] of Map.groupBy(list, (f) => dirname(f.path))) {
    folders.push({
      text: `├── ${dir === "." ? "the top folder" : inLine(dir)} ... ${plural(group.length, "file")}, ${counts(group)}`,
    });
    if (dir !== ".") {
      rows.push({ text: `├── ${inLine(dir)}` });
    }
    for (const { add, del, path } of group) {
      rows.push({
        text: `${dir === "." ? "" : "    "}├── ${inLine(basename(path))} ... ${add === "-" ? "binary" : `+${add} −${del}`}`,
        path,
      });
    }
  }
  const html = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const draw = (of: Row[], linked: boolean) => {
    const lines = tidy(parse(of.map((r) => r.text).join("\n")))
      .trimEnd()
      .split("\n")
      .map((line, i) => {
        const path = linked && of[i]!.path;
        if (!path) {
          return html(line);
        }
        const name = html(inLine(basename(path)));
        const anchor = `diff-${createHash("sha256").update(path).digest("hex")}${first.get(path) ?? ""}`;
        return html(line).replace(
          `── ${name}`,
          () => `── <a href="${html(url)}#${anchor}">${name}</a>`
        );
      });
    return `<pre>\n${lines.join("\n")}\n</pre>\n`;
  };
  for (const linked of [true, false]) {
    const tree = draw(rows, linked);
    if (tree.trimEnd().length <= room) {
      return tree;
    }
  }
  return draw(folders, false);
}

/** The room the fold around the tree takes, at most. */
const FOLD = 100;

/**
 * Puts the tree under a PR body's last `## Changed files` heading, as one before it is the author's own, so the lines that close the body stay last: the tree `treeIn` gives for the
 * characters GitHub's limit leaves it.
 */
export function into(body: string, treeIn: (room: number) => string) {
  const text = readFileSync(body, "utf-8");
  const at = [...text.matchAll(/^## Changed files$/gm)].at(-1)?.index ?? 0;
  const tail = text.slice(at).replace(/^## Changed files$/m, (heading) => {
    const tree = treeIn(LIMIT - text.length - FOLD).trimEnd();
    // Its first line says how much it is: that line alone, till it's opened (ADR-176)
    const says = /^Changed files \.+ (.+)$/m.exec(tree)?.[1] ?? "";
    return `${heading}\n\n<details>\n<summary>${says}</summary>\n${tree}\n</details>`;
  });
  const out = text.slice(0, at) + tail;
  if (out === text) {
    throw new Error(`${body} has no "## Changed files" heading`);
  }
  writeFileSync(body, out);
}

export const filesCommand: Command = {
  name: "files",
  does: "the changed files as a tree of links, put under a PR body's ## Changed files",
  use: ["files <base> <the PR's url>/files [<body.md>]"],
  more: "With no body, prints it. A tree too big for the body goes in with its folders alone.",
  writes: (words) => words.length > 2,
  async run(words, ctx) {
    // No option among them: a base that starts with a dash is a revision
    const [base, url, body] = words;
    if (!base || !url || words.length > 3) {
      return misused();
    }
    if (!body) {
      return files(base, url, Infinity, ctx.dir);
    }
    into(resolve(ctx.dir, body), (room) => files(base, url, room, ctx.dir));
    return "";
  },
};

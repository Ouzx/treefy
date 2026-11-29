import type { EngineInterface } from "claude-code";

import { docsMarkdown, reviewMarkdown } from "../apps/cli/body";
import { TOOLS } from "../apps/cli/tools";
import type { ToolInput } from "../apps/cli/tools";
import {
  docsNaming,
  idOf,
  listing,
  named,
  review,
  targetOf,
  tourFor,
  tourText,
} from "../packages/core/src";
import { ioOf } from "./io";
import { storeOf } from "./store";

/** treefy's tools, in the model's prompt from the start: notes and tours with no shell line, and no Bun on the agent's path. */
export function registerTools($: EngineInterface) {
  return Promise.all(
    TOOLS.map((t) => $.tool.register({ ...t, isDeferred: false }))
  );
}

/** A word for a worktree, from the repo it's said in: a path starts with . or /. */
const pathOf = (dir: string, word: string) =>
  word.startsWith("/") ? word : `${dir}/${word.replace(/^\.\//, "")}`;
const folder = (dir: string, word?: string) =>
  word && /^[./]/.test(word) ? pathOf(dir, word) : word;

/** A tool's answer: each verb on the repo it names, as treefy mcp answers it, through the session's git and files. */
export async function runTool(
  $: EngineInterface,
  name: string,
  a: Partial<ToolInput>
): Promise<string> {
  if (typeof a.repo !== "string" || !a.repo.startsWith("/")) {
    throw new Error("repo: the absolute path of a folder in a repo");
  }
  const dir = a.repo;
  const io = ioOf($);
  const top = (
    await io.git(["-C", dir, "rev-parse", "--show-toplevel"])
  ).trim();
  if (name === "review") {
    const r = await review(
      io,
      top,
      await targetOf(io, top, folder(dir, a.target))
    );
    const since = await io.git([
      "-C",
      top,
      "rev-parse",
      "--short",
      r.repos[0]!.base,
    ]);
    return reviewMarkdown(r, since.trim());
  }
  if (name === "docs") {
    const rel = (p: string) =>
      p.startsWith(`${top}/`) ? p.slice(top.length + 1) : p;
    return docsMarkdown(await docsNaming(io, top, (a.paths ?? []).map(rel)));
  }
  const s = await storeOf($, dir);
  if (name === "notes") {
    const on = await s.active();
    const id = a.session ?? on;
    const list = (await s.sessions()).filter((x) => a.all || x.id === id);
    if (!list.length) {
      return "No review session yet: leave notes in the treefy app.\n";
    }
    const parts = await Promise.all(
      list.map(async (session) => ({
        session,
        file: s.fileOf(session.id),
        notes: await s.notes(session.id),
      }))
    );
    return listing(
      parts,
      on,
      "treefy's resolve tool, with the note's id and what you did"
    );
  }
  if (name === "resolve") {
    await s.resolve(a.id ?? "", a.reply ?? "");
    return `Resolved ${a.id}.`;
  }
  if (name === "tour") {
    const target = a.target
      ? await named(
          io,
          s.root,
          /^[./]/.test(a.target)
            ? `worktree:${pathOf(dir, a.target)}`
            : a.target
        )
      : await targetOf(io, top);
    if (a.markdown !== undefined) {
      await s.saveTour(await tourFor(io, s.root, target, a.markdown));
      return `Saved the tour for ${idOf(target)}.`;
    }
    const saved = await s.tour(idOf(target));
    if (!saved) {
      throw new Error(
        `no tour for ${idOf(target)}: write one with treefy's tour tool`
      );
    }
    return tourText(saved);
  }
  throw new Error(`no tool ${name}`);
}

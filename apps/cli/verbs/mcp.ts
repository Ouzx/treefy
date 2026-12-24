import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { createInterface } from "node:readline";

import { io } from "@treefy/local/shared/io";
import { home, resolveNote } from "@treefy/local/shared/notes";

import pkg from "../package.json";
import { fromTop, topOf } from "../shared/repo";
import { docOf, sectionOf } from "./doc";
import { docs } from "./docs";
import { doubtOf, dropOf } from "./doubt";
import { linkOf } from "./link";
import { TOOLS } from "./mcp.tools";
import type { ToolInput } from "./mcp.tools";
import { messageOf } from "./message";
import { nextOf, nextText } from "./next";
import { notesText } from "./notes";
import { orderText } from "./order";
import { reviewText } from "./review";
import { taskText } from "./task";
import { tourOf } from "./tour";

/** The versions of the protocol whose handshake is `initialize`, all alike for a server of tools; the last is the one it speaks itself. */
const VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];

/** treefy mcp: an MCP server over stdio, one JSON-RPC message a line, answered in order. */
export async function mcp() {
  const send = (m: object) =>
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  for await (const line of createInterface({ input: process.stdin })) {
    let m: {
      id?: number | string | null;
      method?: string;
      params?: {
        protocolVersion?: string;
        name?: string;
        arguments?: Partial<ToolInput>;
      };
    };
    try {
      m = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32_700, message: "not JSON" } });
      continue;
    }
    if (typeof m !== "object" || !m || Array.isArray(m)) {
      send({
        id: null,
        error: {
          code: -32_600,
          message: "not a request: a JSON object a line, never a batch of them",
        },
      });
      continue;
    }
    // A notification wants no answer
    if (m.id === undefined) {
      continue;
    }
    const { id, method, params } = m;
    if (method === "initialize") {
      send({
        id,
        result: {
          protocolVersion:
            VERSIONS.find((v) => v === params?.protocolVersion) ??
            VERSIONS.at(-1),
          capabilities: { tools: {} },
          serverInfo: { name: "treefy", version: pkg.version },
        },
      });
    } else if (method === "ping") {
      send({ id, result: {} });
    } else if (method === "tools/list") {
      send({ id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      // A tool's failure is its answer, for the model to read; the protocol's errors are for the protocol
      const answer = await tool(
        params?.name ?? "",
        params?.arguments ?? {}
      ).then(
        (text) => ({ content: [{ type: "text", text }] }),
        (e: unknown) => ({
          content: [
            { type: "text", text: e instanceof Error ? e.message : String(e) },
          ],
          isError: true,
        })
      );
      send({ id, result: answer });
    } else {
      send({ id, error: { code: -32_601, message: `no method ${method}` } });
    }
  }
}

/** A tool's answer, as treefy mcp gives it: each verb on the repo it names. */
export async function tool(
  name: string,
  a: Partial<ToolInput>
): Promise<string> {
  if (!TOOLS.some((t) => t.name === name)) {
    throw new Error(`no tool ${name}`);
  }
  if (typeof a.repo !== "string" || !isAbsolute(a.repo)) {
    throw new Error("repo: the absolute path of a folder in a repo");
  }
  const dir = a.repo;
  if (name === "notes") {
    return notesText(
      dir,
      a,
      "treefy's resolve tool, with the note's id and what you did"
    );
  }
  if (name === "resolve") {
    resolveNote((await home(io, dir)).store, a.id ?? "", a.reply);
    return `Resolved ${a.id}.`;
  }
  if (name === "tour" || name === "prereview") {
    return tourOf(dir, a.target, a.markdown, name === "prereview");
  }
  if (name === "message") {
    return messageOf(dir, a.target, a.markdown);
  }
  if (name === "task") {
    return taskText(dir, a.target, {
      says: a.says,
      after: a.after,
      repos: a.repos,
    });
  }
  if (name === "order") {
    return orderText(dir, a.branches);
  }
  if (name === "doubt") {
    return a.drop ? dropOf(dir, a.drop) : doubtOf(dir, a.place, a.why);
  }
  if (name === "review") {
    return reviewText(dir, a.target);
  }
  if (name === "next") {
    const { entry, next } = await nextOf(dir, a.target);
    return nextText(entry, next);
  }
  if (name === "link") {
    return linkOf(dir, a.name, a.path, a.remove);
  }
  const top = topOf(dir);
  if (name === "doc") {
    // A title makes a new doc where there's none, and sets the title of one that's there
    const path = resolve(top, a.path ?? "");
    return docOf(
      dir,
      path,
      a.tree ?? "",
      a.title,
      a.title !== undefined && !existsSync(path)
    );
  }
  if (name === "section") {
    return sectionOf(
      dir,
      resolve(top, a.path ?? ""),
      a.label ?? "",
      a.words ?? ""
    );
  }
  return docs(
    top,
    (a.paths ?? []).map((p) => fromTop(top, resolve(top, p)))
  );
}

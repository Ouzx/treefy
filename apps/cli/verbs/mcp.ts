import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";

import { run, writes } from "../commands";
import pkg from "../package.json";
import { topOf } from "../shared/repo";
import { TOOLS } from "./mcp.tools";
import type { ToolInput } from "./mcp.tools";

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

/** A tool's answer: what the command its words are says, run at the top of the repo it names, so each path is from there. */
export async function tool(
  name: string,
  { repo, words, text }: Partial<ToolInput>
): Promise<string> {
  if (!TOOLS.some((t) => t.name === name)) {
    throw new Error(`no tool ${name}`);
  }
  if (typeof repo !== "string" || !isAbsolute(repo)) {
    throw new Error("repo: the absolute path of a folder in a repo");
  }
  if (!Array.isArray(words) || !words.every((w) => typeof w === "string")) {
    throw new Error(
      'words: a command and its arguments, as ["docs", "src/a.ts"]'
    );
  }
  if (name === "read" && writes(words)) {
    throw new Error("that changes something: call it with the write tool");
  }
  const said = await run(
    words,
    {
      dir: topOf(repo),
      terminal: text === undefined,
      stdin: async () => {
        if (text === undefined) {
          throw new Error(
            "no text: what the command takes on stdin goes there"
          );
        }
        return text;
      },
    },
    false
  );
  return said.text || "Done.\n";
}

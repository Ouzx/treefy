// The tools treefy mcp serves, to VS Code's agents, Claude's and any other MCP client: treefy's own commands, by their words, so a client
// has every one a shell has and none is described twice. Few and short, as an agent pays for each on every turn. Data only.

const repo = {
  type: "string",
  description: "The absolute path of the repo you work in, or a folder in it.",
} as const;
const words = {
  type: "array",
  items: { type: "string" },
  description:
    "A command and its arguments, one each, as a shell takes them; paths are from the repo's top.",
} as const;

export const TOOLS = [
  {
    name: "read",
    description:
      'Reads a repo\'s flows, kept as tree docs, and a change by them, with treefy. ["next"]: what to do now, the person\'s notes first. ["docs", "src/a.ts"]: the flows that name a file, before you change it. ["review"]: the change by its flows and what doesn\'t match, after. ["ready"]: what\'s left before its PR is done. ["verdict"]: what its reviewer said. ["help"] lists every command, ["help", "node"] says how to call one; "--json" gives data.',
    inputSchema: {
      type: "object",
      properties: { repo, words },
      required: ["repo", "words"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "write",
    description:
      'Changes what you keep in treefy, one piece at a time: tree docs (doc, node, section), your answers to a review\'s flags (flag), where you were unsure (doubt), replies to the person\'s notes (note), what you write for the reviewer (tour, prereview, message), the merge order (task, order). As ["node", "set", "docs/a.md#Send it", "--label", "Ship it"]; what a command takes on stdin goes in text. read ["help", "node"] says how to call one.',
    inputSchema: {
      type: "object",
      properties: {
        repo,
        words,
        text: {
          type: "string",
          description:
            "What the command takes on stdin: a tree, a section, a tour.",
        },
      },
      required: ["repo", "words"],
    },
    annotations: { readOnlyHint: false },
  },
] as const;

/** A tool's input, as its schema reads it. */
export type ToolInput = { repo: string; words: string[]; text?: string };

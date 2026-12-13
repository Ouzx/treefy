// The verbs any agent calls as tools, each on the repo it names: treefy mcp serves them, to VS Code's agents, Claude's and any other
// MCP client. Data only.

const repo = {
  type: "string",
  description:
    "The absolute path of the repo you work in, or any folder in it: a submodule or a worktree of one shares the workspace's notes and tours.",
} as const;

const target = {
  type: "string",
  description:
    "What to review, as treefy review takes it: a branch, a worktree's folder, a commit, or commit:<from>..<to>. Left out: the branch here when it has commits of its own, else the uncommitted changes.",
} as const;

export const TOOLS = [
  {
    name: "notes",
    description:
      "The open notes of the review session the person has open in treefy, oldest first: each one's id, what it asks (a must-fix, a question, an FYI or a BTW), the change and the places it points at, the words quoted there, its text, and a suggested fix as a diff. Read them when you start or continue work and whenever the person says they reviewed; act on each in order, then resolve it with treefy's resolve tool.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        session: {
          type: "string",
          description:
            "Another session than the one open in treefy, by its id.",
        },
        all: {
          type: "boolean",
          description: "Every session's open notes.",
        },
      },
      required: ["repo"],
    },
  },
  {
    name: "resolve",
    description:
      "Marks a note of a review session resolved now, with your reply: what you did, or your answer to its question. The person reads it beside their note.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        id: { type: "string", description: "The note's id." },
        reply: {
          type: "string",
          description: "What you did, in a sentence or two.",
        },
      },
      required: ["repo", "id", "reply"],
    },
  },
  {
    name: "tour",
    description:
      'Saves a tour of a change for its reviewer, or, without markdown, gives back the one saved, to edit and save again. The tour is Markdown: "# <title>", an optional intro, then one "## <step title>" per node or change worth reading, in flow order, each with why it is there and what to check. Right under a step\'s heading, "at: <tree doc path> › <node label>" names a node (or a doc alone) and "code: <path>[:<first>-<last> | #<symbol>]" a file, both optional. Paths are from the repo\'s top. Every anchor is checked against the change and its tree docs; any problem is listed, and nothing is saved.',
    inputSchema: {
      type: "object",
      properties: {
        repo,
        target,
        markdown: { type: "string", description: "The tour, to save." },
      },
      required: ["repo"],
    },
  },
  {
    name: "review",
    description:
      'Reviews a change by its flows, as treefy review prints it: each tree doc it touches or that explains its code, with its tree diff and the sections it changed; the flags, each to fix or to answer in the PR body as "- <flag> → <answer>"; and each hunk with the nodes that explain it.',
    inputSchema: {
      type: "object",
      properties: { repo, target },
      required: ["repo"],
    },
  },
  {
    name: "docs",
    description:
      "The tree docs that name these files, each with the nodes that name them and the references they use; with no paths, every tree doc with its title. Read them before you change the files, and update their nodes and sections in the same change.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Files, from the repo's top or absolute.",
        },
      },
      required: ["repo"],
    },
  },
  {
    name: "doubt",
    description:
      "Records where you were unsure as you worked, for the person who reviews the change: a guess, an assumption, a choice you couldn't check. Give place, a file from the repo's top with its lines, <file>:<first>[-<last>], and why, in a sentence. The lines are kept as they read, so the doubt follows them into the branch and its PR, and the review shows it on the change that adds them, before the rest. Without place, lists the doubts the change holds, each with its id; drop, an id, removes one you've since settled.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        place: {
          type: "string",
          description: "<file>:<first>[-<last>], from the repo's top.",
        },
        why: { type: "string", description: "What you guessed, and why." },
        drop: { type: "string", description: "A doubt's id, to remove it." },
      },
      required: ["repo"],
    },
  },
  {
    name: "prereview",
    description:
      'Saves a pre-review of a change, or, without markdown, gives back the one saved. Write it as a fresh reviewer who didn\'t make the change: read it by its flows (treefy\'s review tool, the tree docs, the code), then judge each changed node, or code no node explains, as a tour step headed "## ✓ <title>" (fine to skim), "## ? <title>" (worth a look) or "## ✗ <title>" (wrong), with "at: <tree doc path> › <node label>" or "code: <path>[:<first>-<last> | #<symbol>]" right under it and why in a few sentences. Start with "# <title>", the whole change judged in a line. The person reads the ✗ and ? first and skims the ✓. Every anchor is checked against the change; any problem is listed, and nothing is saved.',
    inputSchema: {
      type: "object",
      properties: {
        repo,
        target,
        markdown: { type: "string", description: "The pre-review, to save." },
      },
      required: ["repo"],
    },
  },
  {
    name: "link",
    description:
      "The repos this project's tree docs link into, each by the name a link's path starts with: [[billing/docs/pay]] opens docs/pay.md in the repo linked as billing, and the review checks it there. Kept for this project, out of its repo. Given name and path, links the repo at that path under the name, or moves the name to it; given remove, a name, unlinks it; given neither, lists them. When a doc you write or read points into another repo, link that repo.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        name: {
          type: "string",
          description:
            "The name the links into it start with: one folder's name.",
        },
        path: {
          type: "string",
          description:
            "The linked repo's folder: absolute, or from the repo's folder.",
        },
        remove: { type: "string", description: "A name, to unlink it." },
      },
      required: ["repo"],
    },
  },
] as const;

/** A tool's input, as its schema reads it: every value optional but the repo, which each schema requires. */
export type ToolInput = {
  repo: string;
  session?: string;
  all?: boolean;
  id?: string;
  reply?: string;
  target?: string;
  markdown?: string;
  paths?: string[];
  place?: string;
  why?: string;
  drop?: string;
  name?: string;
  path?: string;
  remove?: string;
};

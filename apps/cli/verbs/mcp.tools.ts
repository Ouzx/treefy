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
      "The open notes of the review session the person has open in treefy, oldest first: each one's id, what it asks (a must-fix, a question, an FYI or a BTW), the change and the places it points at, the words quoted there, its text, the path of each image in it (open it to see what the person means), and a suggested fix as a diff. Read them when you start or continue work and whenever the person says they reviewed; act on each in order, then resolve it with treefy's resolve tool.",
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
    name: "message",
    description:
      "Saves the review message of a change, or, without markdown, gives back the one saved. It is what you tell the person reviewing it in the treefy app, as Markdown: where to start, what is risky, what you weren't sure of, in a few short paragraphs. The app shows it in its PR view in place of the PR's description, which stays written for GitHub; it never goes to GitHub.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        target,
        markdown: { type: "string", description: "The message, to save." },
      },
      required: ["repo"],
    },
  },
  {
    name: "task",
    description:
      "A branch's place in the merge order the person reads in the treefy app, saved, or with nothing given but the repo, given back: one sentence on what the work does, in the words of someone who uses it, and the branches that have to merge before it. Say only your own branch's, and again when what it waits for changes; the tool order arranges the whole list. What isn't given stays as it was. A task is one branch name in every repo it touches.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        target,
        says: {
          type: "string",
          description: "One sentence: what it does, 140 characters at most.",
        },
        after: {
          type: "array",
          items: { type: "string" },
          description:
            "The branches to merge before it, past the ones its PRs are stacked on; none given clears them.",
        },
        repos: {
          type: "array",
          items: { type: "string" },
          description:
            "With a PR in several repos: their folders' names, the one whose PR merges first, first.",
        },
      },
      required: ["repo"],
    },
  },
  {
    name: "order",
    description:
      "The merge order the person reads in the treefy app: every piece of work with a PR open, in every repo here, with its size, its commits, what it merges after and whose lines it changes too. Given branches, every one listed, the first to merge first, arranges it so and gives it back; one that puts work before what it's stacked on is refused. Arrange it once your PR is open, and again when something changes what should go first.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        branches: {
          type: "array",
          items: { type: "string" },
          description: "The branches in the order to merge them, all of them.",
        },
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
  {
    name: "doc",
    description:
      "Writes a tree doc's tree and title: given title, a new doc at path, \"# <title>\" then the tree in a tree fence, or for a doc already there its title, and its tree when one is given; without title, the tree of the doc at path. Its words and sections are kept as they are. The tree is one tree, fenced or plain, as it should read, never a diff tree, and it is written as Tidy draws it. A format problem writes nothing and says why. Once written, the flags the review raises on the doc are listed, each with its fix: a reference that names nothing, a section that names no node, a doc the root can't reach. They never stop the write, so a flow can be written before its code.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        path: {
          type: "string",
          description: "The doc's path, from the repo's top or absolute.",
        },
        tree: {
          type: "string",
          description:
            "The whole tree, as it should read, fenced as tree or plain; left out, a doc that's there keeps its tree and gets the title.",
        },
        title: {
          type: "string",
          description:
            "The doc's title: a new doc's, or a new title for the doc there.",
        },
      },
      required: ["repo", "path"],
    },
  },
  {
    name: "section",
    description:
      "Writes a node's section in a tree doc, \"## <label>\" and the words under it: a section it has gets the words, a new one goes where the tree's order puts it. An empty label is the root's: its words between the tree and the first section. Without words, removes the section or the root's words; a section whose heading names no node goes the same way. Words for a label no node of the doc has write nothing. Once written, the review's flags on the doc are listed, each with its fix, as the doc tool lists them.",
    inputSchema: {
      type: "object",
      properties: {
        repo,
        path: {
          type: "string",
          description: "The doc's path, from the repo's top or absolute.",
        },
        label: {
          type: "string",
          description:
            "The node's label: its words before its leader dots, an arrow or a cross-link, without its step number; empty for the root's words.",
        },
        words: {
          type: "string",
          description: "The section's Markdown; left out, the section goes.",
        },
      },
      required: ["repo", "path", "label"],
    },
  },
  {
    name: "next",
    description:
      "What to do now in the change where you work, one call: the open notes the person left in the treefy app's review session, the doubts on the change, and what treefy ready lists before it's ready to merge (open flags, the PR body's flows, the tour and pre-review, the ✗ calls, its place in the merge order), each with the command that settles it.",
    inputSchema: {
      type: "object",
      properties: { repo, target },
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
  tree?: string;
  title?: string;
  label?: string;
  words?: string;
  says?: string;
  after?: string[];
  repos?: string[];
  branches?: string[];
};

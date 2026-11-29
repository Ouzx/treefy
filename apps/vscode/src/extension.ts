import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { join, relative } from "node:path";

import { TOOLS } from "@treefy/cli/tools";
import { tool } from "@treefy/cli/verbs";
import {
  catalog,
  docsNaming,
  idOf,
  isTree,
  review,
  targetOf,
} from "@treefy/core";
import type { Catalog, Reviewed } from "@treefy/core";
import { io } from "@treefy/local/io";
import {
  active,
  home,
  noteById,
  notes,
  resolveNote,
  reviewed,
  saveNote,
} from "@treefy/local/notes";
import * as vscode from "vscode";

import { namedIn } from "./flows";
import type { Named } from "./flows";
import { gutterOf, hover, ICONS } from "./gutter";
import { statusOf } from "./status";
import { threadsOf } from "./threads";
import { deepLink, keyOf, SERVER, webviewHtml } from "./web";

type Token = { info: string; content: string };
type Renderer = { renderAttrs(token: Token): string };
type Fence = (
  tokens: Token[],
  idx: number,
  options: object,
  env: object,
  self: Renderer
) => string;
type MarkdownIt = {
  utils: { escapeHtml(text: string): string };
  renderer: { rules: { fence?: Fence } };
};

/**
 * Wraps each fence that holds a tree in a block the preview script draws from: its source
 * (fence line included, so diff marks read) in data-treefy, VS Code's line attributes for
 * scroll sync, and the code block as rendered, which stays if the script doesn't run.
 */
export function extendMarkdownIt<T extends MarkdownIt>(md: T): T {
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const html = fence(tokens, idx, options, env, self);
    const token = tokens[idx]!;
    const src = `\`\`\`${token.info}\n${token.content}`;
    if (!isTree(src)) {
      return html;
    }
    return `<div data-treefy="${md.utils.escapeHtml(src)}"${self.renderAttrs(token)}>${html}</div>\n`;
  };
  return md;
}

const git = async (dir: string, ...args: string[]) =>
  (await io.git(["-C", dir, ...args])).trim();
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * treefy in VS Code: the Markdown preview's trees (what activate returns), and, in a workspace that is a git repo, each flow over
 * the code it names, the review session as comment threads, the status bar's counts, treefy's tools for VS Code's agents and the
 * app in a panel.
 */
export async function activate(context: vscode.ExtensionContext) {
  const on = (d: vscode.Disposable) => context.subscriptions.push(d);
  const cli = () =>
    vscode.workspace.getConfiguration("treefy").get<string>("cli") ||
    join(context.extensionPath, "..", "cli", "treefy.ts");

  // Tools for VS Code's agents: the CLI's verbs, run here; and treefy mcp, for any agent VS Code starts
  for (const t of TOOLS) {
    on(
      vscode.lm.registerTool(`treefy_${t.name}`, {
        invoke: async (o) =>
          new vscode.LanguageModelToolResult([
            new vscode.LanguageModelTextPart(
              await tool(t.name, o.input as never).catch(said)
            ),
          ]),
      })
    );
  }
  on(
    vscode.lm.registerMcpServerDefinitionProvider("treefy", {
      provideMcpServerDefinitions: () => [
        new vscode.McpStdioServerDefinition("treefy", "bun", [cli(), "mcp"]),
      ],
    })
  );

  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const top = folder
    ? await git(folder, "rev-parse", "--show-toplevel").catch(() => "")
    : "";
  if (!top) {
    return { extendMarkdownIt };
  }
  const { root, store } = await home(io, top);

  // The flows, read once and again when a tree doc is saved; each file's nodes by its version
  let flows: Promise<Catalog> | undefined;
  const cat = () => (flows ??= catalog(io, top));
  const named = new Map<string, { version: number; of: Promise<Named[]> }>();
  const namedOf = (doc: vscode.TextDocument) => {
    const rel = relative(top, doc.uri.fsPath);
    if (doc.uri.scheme !== "file" || rel.startsWith("..")) {
      return Promise.resolve([]);
    }
    const kept = named.get(doc.uri.fsPath);
    if (kept?.version === doc.version) {
      return kept.of;
    }
    const of = cat()
      .then((c) => namedIn(io, top, rel, doc.getText(), c))
      .catch(() => []);
    named.set(doc.uri.fsPath, { version: doc.version, of });
    return of;
  };
  const lensed = new vscode.EventEmitter<void>();
  const tree = new vscode.EventEmitter<void>();

  // E1: a lens over each symbol a node names, the path from the root on hover, the flows of the open file beside it
  const goto = (n: Named) => ({
    title: `treefy: ${n.title} › ${n.label}`,
    command: "treefy.goto",
    arguments: [join(top, n.doc), n.at],
  });
  on(
    vscode.languages.registerCodeLensProvider(
      { scheme: "file" },
      {
        onDidChangeCodeLenses: lensed.event,
        provideCodeLenses: async (doc) =>
          (await namedOf(doc)).map(
            (n) =>
              new vscode.CodeLens(
                new vscode.Range(n.lines[0], 0, n.lines[0], 0),
                goto(n)
              )
          ),
      }
    )
  );
  on(
    vscode.languages.registerHoverProvider(
      { scheme: "file" },
      {
        provideHover: async (doc, at) => {
          const here = (await namedOf(doc)).filter(
            (n) =>
              n.ref.includes("#") &&
              at.line >= n.lines[0] &&
              at.line <= n.lines[1]
          );
          return here.length
            ? new vscode.Hover(
                new vscode.MarkdownString(
                  here
                    .map((n) => `**treefy** · ${n.path.join(" › ")} (${n.doc})`)
                    .join("\n\n")
                )
              )
            : undefined;
        },
      }
    )
  );
  type Item = { doc: string; nodes: Named[] } | Named;
  on(
    vscode.window.registerTreeDataProvider<Item>("treefy.flows", {
      onDidChangeTreeData: tree.event,
      getChildren: async (item) => {
        if (item) {
          return "nodes" in item ? item.nodes : [];
        }
        const doc = vscode.window.activeTextEditor?.document;
        const list = doc ? await namedOf(doc) : [];
        return [...Map.groupBy(list, (n) => n.doc)].map(([d, nodes]) => ({
          doc: d,
          nodes,
        }));
      },
      getTreeItem: (item) => {
        if ("nodes" in item) {
          const x = new vscode.TreeItem(
            item.nodes[0]!.title,
            vscode.TreeItemCollapsibleState.Expanded
          );
          x.description = item.doc;
          return x;
        }
        const x = new vscode.TreeItem(item.label);
        x.description = item.ref;
        x.tooltip = item.path.join(" › ");
        x.command = goto(item);
        return x;
      },
    })
  );
  on(
    vscode.commands.registerCommand(
      "treefy.goto",
      async (path: string, line: number) =>
        vscode.window.showTextDocument(
          await vscode.workspace.openTextDocument(vscode.Uri.file(path)),
          { selection: new vscode.Range(line, 0, line, 0) }
        )
    )
  );
  on(vscode.window.onDidChangeActiveTextEditor(() => tree.fire()));

  // E2: the session the app shows, its notes on lines as comment threads, resolved or reopened here
  const controller = vscode.comments.createCommentController(
    "treefy",
    "treefy review session"
  );
  on(controller);
  let threads: vscode.CommentThread[] = [];
  const ids = new WeakMap<vscode.CommentThread, string>();
  let last = "";
  const sessionNotes = () => {
    const id = active(store);
    return id ? notes(store, id) : [];
  };
  const drawThreads = () => {
    const list = sessionNotes();
    if (JSON.stringify(list) === last) {
      return list;
    }
    last = JSON.stringify(list);
    for (const x of threads) {
      x.dispose();
    }
    threads = threadsOf(list, root).map((t) => {
      const x = controller.createCommentThread(
        vscode.Uri.file(t.file),
        new vscode.Range(t.lines[0], 0, t.lines[1], 0),
        t.comments.map((c) => ({
          body: new vscode.MarkdownString(c.body),
          mode: vscode.CommentMode.Preview,
          author: { name: c.author === "you" ? "you" : "the agent" },
        }))
      );
      x.label = t.label;
      x.canReply = false;
      x.state = t.resolved
        ? vscode.CommentThreadState.Resolved
        : vscode.CommentThreadState.Unresolved;
      x.contextValue = t.resolved ? "treefy-resolved" : "treefy-open";
      ids.set(x, t.id);
      return x;
    });
    return list;
  };
  const resolved = (to: boolean) => (x: vscode.CommentThread) => {
    const id = ids.get(x);
    const note = id && noteById(store, id);
    if (note) {
      if (to) {
        resolveNote(store, note.id);
      } else {
        const { resolved: _, ...open } = note;
        saveNote(store, open);
      }
    }
    return refresh(false);
  };
  on(vscode.commands.registerCommand("treefy.resolve", resolved(true)));
  on(vscode.commands.registerCommand("treefy.reopen", resolved(false)));

  // E5: the open notes and the flags in the status bar; a press opens the desktop app at this change
  const status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left
  );
  on(status);
  status.command = "treefy.open";
  let flags = 0;
  const show = (open: number) => {
    Object.assign(status, statusOf(open, flags));
    status.show();
  };
  // The change here and its review, read again when `full`: what the flags and the gutter are drawn from
  let here:
    | Promise<{ entry: string; review: Awaited<ReturnType<typeof review>> }>
    | undefined;
  const change = () =>
    (here ??= targetOf(io, top).then(async (target) => ({
      entry: idOf(target),
      review: await review(io, top, target),
    })));

  // E4: the changes you marked in the change here, in the gutter of each open file. Your review is the file in .git/treefy, read
  // through the core as the other apps read it, so no server need run; the 5 s read below sees the app write it.
  const types = {
    reviewed: vscode.window.createTextEditorDecorationType({
      gutterIconPath: vscode.Uri.parse(ICONS.reviewed),
      gutterIconSize: "contain",
    }),
    since: vscode.window.createTextEditorDecorationType({
      gutterIconPath: vscode.Uri.parse(ICONS.since),
      gutterIconSize: "contain",
    }),
  };
  on(types.reviewed);
  on(types.since);
  const key = relative(root, top);
  let drawn = "";
  async function drawMarks() {
    let all: Record<string, Reviewed> = {};
    try {
      all = reviewed(store, key);
    } catch {
      // A review file this treefy can't read draws nothing
    }
    // A repo with no marked change is left alone: no git is run, nothing is set
    const c = Object.values(all).some((r) => r.marks.length)
      ? await change()
      : undefined;
    const marks = vscode.window.visibleTextEditors.map((e) => ({
      e,
      list: c
        ? gutterOf(c.review, all[c.entry], relative(top, e.document.uri.fsPath))
        : [],
    }));
    const now = JSON.stringify(
      marks.map((m) => [m.e.document.uri.fsPath, m.list])
    );
    if (now === drawn || (!drawn && marks.every((m) => !m.list.length))) {
      return;
    }
    drawn = now;
    for (const { e, list } of marks) {
      for (const state of ["reviewed", "since"] as const) {
        e.setDecorations(
          types[state],
          list
            .filter((g) => g.state === state)
            .map((g) => ({
              range: new vscode.Range(g.lines[0], 0, g.lines[1], 0),
              hoverMessage: new vscode.MarkdownString(hover(g)),
            }))
        );
      }
    }
  }
  on(
    vscode.window.onDidChangeVisibleTextEditors(
      () => void drawMarks().catch(() => {})
    )
  );

  /** The session read again, and, when `full`, the flags of the change here, in a repo with tree docs. */
  async function refresh(full = true) {
    const list = drawThreads();
    if (full) {
      here = undefined;
    }
    if (full && (await docsNaming(io, top, [])).length) {
      flags = (await change()).review.flags.length;
    }
    show(list.filter((n) => !n.resolved).length);
    await drawMarks().catch(() => {});
  }
  on(vscode.commands.registerCommand("treefy.refresh", () => refresh()));
  void refresh().catch(() => {});
  const timer = setInterval(() => void refresh(false).catch(() => {}), 5000);
  on({ dispose: () => clearInterval(timer) });
  let saved: ReturnType<typeof setTimeout> | undefined;
  on(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.uri.fsPath.endsWith(".md")) {
        flows = undefined;
        named.clear();
        lensed.fire();
        tree.fire();
      }
      clearTimeout(saved);
      saved = setTimeout(() => void refresh().catch(() => {}), 2000);
    })
  );

  // Open in treefy: the desktop app at the change here, by its link
  on(
    vscode.commands.registerCommand("treefy.open", async () =>
      vscode.env.openExternal(
        vscode.Uri.parse(deepLink(top, idOf(await targetOf(io, top))))
      )
    )
  );

  // E7: the app in a panel, as treefy web serves it; started here, for this window, when it isn't running
  let server: ChildProcess | undefined;
  on({ dispose: () => server?.kill() });
  const up = () =>
    fetch(`${SERVER}api/projects`, {
      headers: { authorization: `Bearer ${keyOf()}` },
    }).then(
      (r) => r.ok,
      () => false
    );
  on(
    vscode.commands.registerCommand("treefy.web", async () => {
      if (!(await up())) {
        // Bun not found, or the CLI not there: it says so, and the panel shows the frame's own error
        server ??= spawn("bun", [cli(), "web", "--no-open"], {
          cwd: top,
          stdio: "ignore",
        }).on(
          "error",
          (e) =>
            void vscode.window.showErrorMessage(
              `treefy web didn't start: ${e.message}`
            )
        );
        for (let i = 0; i < 40 && !(await up()); i++) {
          await new Promise((done) => setTimeout(done, 250));
        }
      }
      const panel = vscode.window.createWebviewPanel(
        "treefy.web",
        "treefy",
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: true }
      );
      // The frame's page keeps no cookie, so its link carries the key, which the app sends with each ask
      const src = await vscode.env.asExternalUri(vscode.Uri.parse(SERVER));
      panel.webview.html = webviewHtml(
        `${src.toString()}?key=${encodeURIComponent(keyOf())}`
      );
    })
  );
  return { extendMarkdownIt };
}

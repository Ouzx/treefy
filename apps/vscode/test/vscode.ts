// oxlint-disable eslint/max-classes-per-file, eslint/class-methods-use-this -- VS Code's API is classes, which this stands in for
// A stand-in for VS Code's API, as much of it as the extension uses: each registration is kept in `seen`, for a test to call

type Disposable = { dispose(): void };
const disposable = (): Disposable => ({ dispose() {} });

export const seen = {
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  tools: new Map<string, { invoke(o: { input: unknown }): Promise<unknown> }>(),
  mcp: new Map<string, { provideMcpServerDefinitions(): unknown }>(),
  lenses: [] as { provideCodeLenses(doc: unknown): Promise<unknown> }[],
  hovers: [] as { provideHover(doc: unknown, at: unknown): Promise<unknown> }[],
  trees: new Map<
    string,
    { getChildren(item?: unknown): Promise<unknown[]> | unknown[] }
  >(),
  threads: [] as CommentThread[],
  status: [] as {
    text: string;
    tooltip?: string;
    command?: string;
    shown: boolean;
  }[],
  panels: [] as { webview: { html: string } }[],
  opened: [] as string[],
  shown: [] as { path: string; line?: number }[],
  folders: [] as { uri: Uri }[],
  /** The decoration types made, by their options; and the editors open, each with what was set on it. */
  types: [] as { gutterIconPath?: Uri | string }[],
  editors: [] as TextEditor[],
};

export type TextEditor = {
  document: { uri: Uri };
  /** What was set, by the type's place in `seen.types`: the last call for each. */
  decorated: Map<number, { range: Range; hoverMessage?: MarkdownString }[]>;
  setDecorations(
    type: { id: number },
    list: { range: Range; hoverMessage?: MarkdownString }[]
  ): void;
};
/** An editor open on a file, as `visibleTextEditors` lists it. */
export const editor = (path: string): TextEditor => {
  const e: TextEditor = {
    document: { uri: Uri.file(path) },
    decorated: new Map(),
    setDecorations: (type, list) => void e.decorated.set(type.id, list),
  };
  seen.editors.push(e);
  return e;
};

export class Uri {
  scheme: string;
  fsPath: string;
  text: string;
  constructor(scheme: string, fsPath: string, text: string) {
    [this.scheme, this.fsPath, this.text] = [scheme, fsPath, text];
  }
  static file = (path: string) => new Uri("file", path, `file://${path}`);
  static parse = (text: string) =>
    new Uri(text.slice(0, text.indexOf(":")), "", text);
  toString() {
    return this.text;
  }
}
export class Position {
  line: number;
  character: number;
  constructor(line: number, character: number) {
    [this.line, this.character] = [line, character];
  }
}
export class Range {
  start: Position;
  end: Position;
  constructor(a: number, b: number, c: number, d: number) {
    [this.start, this.end] = [new Position(a, b), new Position(c, d)];
  }
}
export class CodeLens {
  range: Range;
  command?: { title: string; command: string; arguments?: unknown[] };
  constructor(range: Range, command?: CodeLens["command"]) {
    [this.range, this.command] = [range, command];
  }
}
export class MarkdownString {
  value: string;
  constructor(value = "") {
    this.value = value;
  }
}
export class Hover {
  contents: MarkdownString;
  constructor(contents: MarkdownString) {
    this.contents = contents;
  }
}
export class TreeItem {
  label: string;
  collapsibleState: number;
  description?: string;
  tooltip?: string;
  command?: unknown;
  constructor(label: string, collapsibleState = 0) {
    [this.label, this.collapsibleState] = [label, collapsibleState];
  }
}
export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
export class EventEmitter<T> {
  event = (_: (x: T) => unknown) => disposable();
  fire(_?: T) {}
  dispose() {}
}
export const StatusBarAlignment = { Left: 1, Right: 2 };
export const ViewColumn = { Active: -1 };
export const CommentThreadState = { Unresolved: 0, Resolved: 1 };
export const CommentMode = { Editing: 0, Preview: 1 };
export class LanguageModelTextPart {
  value: string;
  constructor(value: string) {
    this.value = value;
  }
}
export class LanguageModelToolResult {
  content: LanguageModelTextPart[];
  constructor(content: LanguageModelTextPart[]) {
    this.content = content;
  }
}
export class McpStdioServerDefinition {
  label: string;
  command: string;
  args: string[];
  constructor(label: string, command: string, args: string[]) {
    [this.label, this.command, this.args] = [label, command, args];
  }
}

type CommentThread = {
  uri: Uri;
  range: Range;
  comments: { body: MarkdownString; author: { name: string } }[];
  label?: string;
  state?: number;
  contextValue?: string;
  canReply?: boolean;
  disposed?: boolean;
  dispose(): void;
};

export const commands = {
  registerCommand: (name: string, fn: (...args: unknown[]) => unknown) => {
    seen.commands.set(name, fn);
    return disposable();
  },
  executeCommand: (name: string, ...args: unknown[]) =>
    seen.commands.get(name)?.(...args),
};
export const lm = {
  registerTool: (
    name: string,
    impl: { invoke(o: { input: unknown }): Promise<unknown> }
  ) => (seen.tools.set(name, impl), disposable()),
  registerMcpServerDefinitionProvider: (
    id: string,
    p: { provideMcpServerDefinitions(): unknown }
  ) => (seen.mcp.set(id, p), disposable()),
};
export const languages = {
  registerCodeLensProvider: (
    _: unknown,
    p: { provideCodeLenses(doc: unknown): Promise<unknown> }
  ) => (seen.lenses.push(p), disposable()),
  registerHoverProvider: (
    _: unknown,
    p: { provideHover(doc: unknown, at: unknown): Promise<unknown> }
  ) => (seen.hovers.push(p), disposable()),
};
export const comments = {
  createCommentController: () => ({
    createCommentThread: (
      uri: Uri,
      range: Range,
      list: CommentThread["comments"]
    ) => {
      const thread: CommentThread = {
        uri,
        range,
        comments: list,
        dispose() {
          thread.disposed = true;
        },
      };
      seen.threads.push(thread);
      return thread;
    },
    dispose() {},
  }),
};
export const window = {
  activeTextEditor: undefined as unknown,
  createStatusBarItem: () => {
    const item = {
      text: "",
      shown: false,
      show: () => (item.shown = true),
      dispose() {},
    };
    seen.status.push(item);
    return item;
  },
  registerTreeDataProvider: (
    id: string,
    p: { getChildren(item?: unknown): Promise<unknown[]> | unknown[] }
  ) => (seen.trees.set(id, p), disposable()),
  onDidChangeActiveTextEditor: () => disposable(),
  onDidChangeVisibleTextEditors: () => disposable(),
  get visibleTextEditors() {
    return seen.editors;
  },
  createTextEditorDecorationType: (o: { gutterIconPath?: Uri | string }) => ({
    id: seen.types.push(o) - 1,
    dispose() {},
  }),
  createWebviewPanel: () => {
    const panel = {
      webview: { html: "" },
      onDidDispose: () => disposable(),
      dispose() {},
    };
    seen.panels.push(panel);
    return panel;
  },
  showTextDocument: async (
    doc: { path: string },
    o?: { selection?: Range }
  ) => {
    seen.shown.push({ path: doc.path, line: o?.selection?.start.line });
  },
  showErrorMessage: async () => undefined,
  showInformationMessage: async () => undefined,
};
export const workspace = {
  get workspaceFolders() {
    return seen.folders;
  },
  getConfiguration: () => ({ get: () => "" }),
  onDidSaveTextDocument: () => disposable(),
  openTextDocument: async (uri: Uri) => ({ path: uri.fsPath }),
};
export const env = {
  openExternal: async (uri: Uri) => (seen.opened.push(uri.toString()), true),
  asExternalUri: async (uri: Uri) => uri,
};

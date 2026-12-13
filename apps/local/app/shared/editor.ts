/** A file at a line in VS Code, by its absolute path: `vscode://file/<path>:<line>`, a Windows drive's path too. */
export const vscodeUrl = (root: string, path: string, line: number) =>
  `vscode://file/${encodeURI(`${root}/${path}`.replace(/^\/+/, ""))}:${line}`;

/** A file on GitHub at a commit or branch, at a line when given. */
export const githubUrl = (
  repo: string,
  rev: string,
  path: string,
  line?: number
) =>
  `${repo}/blob/${rev}/${path.split("/").map(encodeURIComponent).join("/")}${line ? `#L${line}` : ""}`;

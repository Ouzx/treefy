import { isTree } from "@treefy/core";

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

/** VS Code's Markdown preview takes markdown-it plugins from what activate returns. */
export const activate = () => ({ extendMarkdownIt });

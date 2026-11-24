import { expect, test } from 'bun:test'
import { activate, extendMarkdownIt } from '../src/extension'

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A stand-in for markdown-it: its fence rule, its escaper, and a renderer that writes the token's attributes as VS Code sets them. */
const fence = (info: string, content: string) => {
  const md = extendMarkdownIt({
    utils: { escapeHtml },
    renderer: { rules: { fence: (tokens, i) => `<pre><code>${escapeHtml(tokens[i]!.content)}</code></pre>\n` } },
  })
  return md.renderer.rules.fence!([{ info, content }], 0, {}, {}, { renderAttrs: () => ' class="code-line" data-line="3"' })
}

test('a fence that holds a tree is marked for the preview, with its source and the code as before', () => {
  expect(fence('text', 'Root\n└── a\n')).toBe(
    '<div data-treefy="```text\nRoot\n└── a\n" class="code-line" data-line="3"><pre><code>Root\n└── a\n</code></pre>\n</div>\n',
  )
})

test('trees are found by their box characters in any fence: diff, untagged, any tag', () => {
  expect(fence('diff', ' Root\n+└── a\n')).toStartWith('<div data-treefy="```diff\n Root\n+└── a\n"')
  expect(fence('', '├── a\n')).toStartWith('<div data-treefy="```\n├── a\n"')
  expect(fence('js title="x"', '└── a\n')).toStartWith('<div data-treefy="```js title=&quot;x&quot;\n└── a\n"')
})

test('a fence with no tree renders as before', () => {
  expect(fence('ts', 'const a = 1 // ├ not a branch\n')).toBe('<pre><code>const a = 1 // ├ not a branch\n</code></pre>\n')
})

test('tree text never becomes markup', () => {
  const html = fence('text', '└── <img src=x onerror=alert(1)> "q" & more\n')
  expect(html).not.toContain('<img')
  expect(html).toContain('data-treefy="```text\n└── &lt;img src=x onerror=alert(1)&gt; &quot;q&quot; &amp; more\n"')
})

test('the extension hands VS Code its markdown-it plugin', () => {
  expect(activate().extendMarkdownIt).toBe(extendMarkdownIt)
})

test('a fence holding other fences, or git diff output, renders as code', () => {
  expect(fence('markdown', '# Flow\n\n```text\nRoot\n└── a\n```\n')).toStartWith('<pre>')
  expect(fence('diff', 'diff --git a/x b/x\n@@ -1 +1,2 @@\n Root\n+└── a\n')).toStartWith('<pre>')
})

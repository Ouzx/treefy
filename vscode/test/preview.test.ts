import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

GlobalRegistrator.register()
const { mount } = await import('../src/preview')

const sample = (name: string) => readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8')
const t = (...lines: string[]) => lines.join('\n')

/** A tree block as the markdown-it plugin writes it, drawn by the preview script. */
function draw(src: string, info = 'text') {
  const block = document.createElement('div')
  block.dataset.treefy = '```' + info + '\n' + src
  block.innerHTML = '<pre><code>the code block</code></pre>'
  document.body.replaceChildren(block)
  mount(block)
  return block
}

/** The text of each line on screen, top to bottom. */
const rows = (el: Element) => [...el.querySelectorAll('.tf-row .tf-txt')].map((x) => x.textContent!.trim())

test('draws a tree block from its source, in place of the code block', () => {
  const block = draw(sample('format.txt'))
  expect(block.hasAttribute('data-treefy')).toBe(false)
  expect(block.querySelector(':scope > pre')).toBeNull()
  expect(rows(block)).toEqual([
    'Upload job outcome',
    'success → mark files copied',
    'real copy ...... VERIFIED',
    'spare / empty ...... log line only',
    'failed → alert',
    '2 nothing sent → slots handed back ← see the nightly retry',
  ])
  expect([...block.querySelectorAll('.tf-row')].map((r) => r.getAttribute('aria-level'))).toEqual(['1', '2', '3', '3', '2', '3'])
  expect([...block.querySelectorAll('.tf-note')].map((x) => x.textContent)).toEqual(['(spare → placeholder; real → requeued)'])
})

test('marks get their own look: steps, outcomes, cross-links, leaders, markers named by the legend', () => {
  const [, success, real, spare, , sent] = draw(sample('format.txt')).querySelectorAll('.tf-row')
  expect(success!.querySelector('.tf-step')!.textContent).toBe('1')
  expect(success!.querySelector('.tf-arrow + .tf-outcome')!.textContent).toBe('mark files copied')
  expect(sent!.querySelector('.tf-xref')!.textContent).toBe(' ← see the nightly retry')
  expect([real, spare].map((r) => r!.querySelector<HTMLElement>('.tf-label')!.style.minWidth)).toEqual(['13ch', '13ch'])
  const badge = sent!.querySelector<HTMLElement>('.tf-marker')!
  expect([badge.textContent, badge.title]).toEqual(['2', 'second fix'])
})

test('a gap spaces a line from the one above; branches with no root line hang from the top', () => {
  const block = draw(t('├── a', '│', '└── b'))
  expect(rows(block)).toEqual(['a', 'b'])
  expect([...block.querySelectorAll('.tf-node')].map((n) => n.className)).toEqual(['tf-node tf-d0 tf-bare', 'tf-node tf-d1', 'tf-node tf-d1 tf-gap'])
})

test('code is a chip, and a code reference a link that opens the file at its line', () => {
  const block = draw(t('Root', '├── calls `run(x)` from src/jobs/outcome.ts:42', '└── then `alerts.ts#notify`'))
  expect(block.querySelector('code')!.textContent).toBe('run(x)')
  expect([...block.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent])).toEqual([
    ['/src/jobs/outcome.ts#L42', 'src/jobs/outcome.ts:42'],
    ['/alerts.ts', 'alerts.ts#notify'],
  ])
})

test('tree text never becomes markup', () => {
  const block = draw(t('Root', '└── <img src=x onerror=alert(1)> & <b>bold</b>'))
  expect(block.querySelector('img, b')).toBeNull()
  expect(rows(block)[1]).toBe('<img src=x onerror=alert(1)> & <b>bold</b>')
})

test('draws the blocks the preview adds: at load and on each content update', () => {
  document.body.innerHTML = '<div data-treefy="```text\nRoot\n└── a"><pre></pre></div>'
  window.dispatchEvent(new Event('load'))
  expect(rows(document.body)).toEqual(['Root', 'a'])
  document.body.innerHTML = '<div data-treefy="```text\nRoot\n└── b"><pre></pre></div>'
  window.dispatchEvent(new CustomEvent('vscode.markdown.updateContent'))
  expect(rows(document.body)).toEqual(['Root', 'b'])
})

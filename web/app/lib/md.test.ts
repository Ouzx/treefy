import { expect, test } from 'bun:test'
import { render } from './md'

test("a code span's HTML shows as text, as written", () => {
  expect(render('`<img src=x onerror=alert(1)>` and `&amp;`')).toBe('<p><code>&lt;img src=x onerror=alert(1)&gt;</code> and <code>&amp;amp;</code></p>\n')
})

test('a code reference keeps its place, its words as text', () => {
  expect(render('`web/app/lib/md.ts#render` and `<a>/b.ts:3`')).toBe(
    '<p><code class="s-coderef" data-path="web/app/lib/md.ts" data-symbol="render">web/app/lib/md.ts#render</code> and <code>&lt;a&gt;/b.ts:3</code></p>\n',
  )
})

test('text after an inline <kbd>, <code>, <pre> or <script> shows its HTML as text too, entities as ever', () => {
  for (const tag of ['kbd', 'code', 'pre', 'script']) {
    const html = render(`Press <${tag}> then <img/src=x/onerror=alert(1)>\n\nLater <svg/onload=alert(1)> &amp; &copy;`)
    expect(html).toBe(`<p>Press &lt;${tag}&gt; then &lt;img/src=x/onerror=alert(1)&gt;</p>\n<p>Later &lt;svg/onload=alert(1)&gt; &amp; &copy;</p>\n`)
  }
})

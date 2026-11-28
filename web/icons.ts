/**
 * Writes app/lib/material.ts, the file and folder icons the app draws, from Material Icon Theme (material-icon-theme, a dev
 * dependency): the pack's tables cut to the icons below, and their SVGs. Run it by hand after changing the set or the pack's
 * version, then commit what it writes: cd web && bun icons.ts
 */
import { join } from 'node:path'

// The icons common code repos meet; a folder brings its open icon, and an icon its twin for light themes
const FILES = `file typescript typescript-def react_ts test-ts javascript react test-js test-jsx json markdown css sass html yaml toml
  console powershell python python-misc go go-mod rust java gradle c cpp h hpp cmake csharp ruby gemfile php database docker
  lock bun yarn pnpm tune image svg font nodejs npm tsconfig eslint prettier git license readme changelog contributing settings
  makefile document xml table`.split(/\s+/)
const FOLDERS = `folder folder-src folder-lib folder-app folder-ui folder-components folder-docs folder-test folder-scripts folder-config
  folder-public folder-resource folder-dist folder-github folder-gh-workflows folder-vscode folder-utils folder-images folder-hook
  folder-examples folder-typescript folder-api folder-server folder-client folder-packages folder-command folder-mock`.split(/\s+/)

const pack = join(import.meta.dir, 'node_modules/material-icon-theme')
const { version } = await Bun.file(join(pack, 'package.json')).json()
const m = await Bun.file(join(pack, 'dist/material-icons.json')).json()
const license = (await Bun.file(join(pack, 'LICENSE')).text()).trim()
const fail = (why: string) => {
  throw new Error(`material-icon-theme ${version}: ${why}`)
}

const keep = new Set([...FILES, ...FOLDERS])
const twin = (icon: string) => (m.iconDefinitions[`${icon}_light`] ? `${icon}_light` : undefined)
// A table as each icon's keys, lower case as VS Code matches them; checked against what the app assumes of the rest of the pack
const cut = (table: string) => {
  const out: Record<string, string[]> = {}
  for (const [key, icon] of Object.entries<string>(m[table])) {
    if (!keep.has(icon)) continue
    if (/\s/.test(key)) fail(`${table} has a key with a space, "${key}"`)
    if (m.light[table]?.[key] !== twin(icon)) fail(`light ${table} gives ${key} something other than ${icon}'s twin`)
    if (table === 'folderNames' && (m.folderNamesExpanded[key] !== `${icon}-open` || m.light.folderNamesExpanded?.[key] !== twin(`${icon}-open`)))
      fail(`${key} opens as something other than ${icon}-open`)
    ;(out[icon] ??= []).push(key.toLowerCase())
  }
  return Object.fromEntries(Object.entries(out).map(([icon, keys]) => [icon, keys.join(' ')]))
}
if (m.folderExpanded !== `${m.folder}-open`) fail(`the open folder is not ${m.folder}-open`)

const svgs: Record<string, string> = {}
const icons = [...FILES, ...FOLDERS.flatMap((f) => [f, `${f}-open`])]
for (const icon of [...icons, ...icons.map(twin).filter((t) => t !== undefined)]) {
  const def = m.iconDefinitions[icon] ?? fail(`no icon ${icon}`)
  const svg = await Bun.file(join(pack, 'dist', def.iconPath)).text()
  // Inline in HTML, an SVG needs no namespace, and the ids it never refers to would repeat on the page
  if (/url\(#|href=/.test(svg)) fail(`${icon} refers to its ids`)
  svgs[icon] = svg.trim().replace(/ (xmlns|xml:space|id)="[^"]*"/g, '')
}

const json = (x: unknown) => JSON.stringify(x, null, 2)
await Bun.write(
  join(import.meta.dir, 'app/lib/material.ts'),
  `/*!
 * Icons from Material Icon Theme ${version} (https://github.com/material-extensions/vscode-material-icon-theme), under its license:
 *
${license.replace(/^/gm, ' * ').replace(/ +$/gm, '')}
 */
// Written by web/icons.ts from the pack; run it again rather than edit this file.

/** The pack's generic icons; an open folder's icon is its closed one's with -open. */
export const file = ${json(m.file)}
export const folder = ${json(m.folder)}

/** Each icon's file names, file extensions and folder names, lower case; a name may start with its folder's, as .github/workflows. */
export const fileNames: Record<string, string> = ${json(cut('fileNames'))}
export const fileExtensions: Record<string, string> = ${json(cut('fileExtensions'))}
export const folderNames: Record<string, string> = ${json(cut('folderNames'))}

/** The icons, each one's twin for light themes as its name with _light. */
export const svgs: Record<string, string> = ${json(svgs)}
`,
)
console.log(`app/lib/material.ts: ${Object.keys(svgs).length} icons from material-icon-theme ${version}`)

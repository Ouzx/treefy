/**
 * Writes app/shared/charmed.ts, the file and folder icons the app draws, from Charmed Icons (https://github.com/littensy/charmed-icons): the
 * pack's tables cut to the icons below, and their SVGs, each color of the pack's palette a CSS variable; and the variables into
 * app/styles.css, Charmed Light's colors for the light theme and Charmed's for the dark. The pack isn't on npm: fetch its tag into a
 * folder of its own and pass that folder. The script reads the pack's files as text and runs none of them. Run it by hand after
 * changing the set or the pack's version, then commit what it writes:
 *   mkdir /tmp/charmed && curl -sL https://github.com/littensy/charmed-icons/archive/refs/tags/v0.10.0.tar.gz | tar xz -C /tmp/charmed
 *   cd apps/local && node icons.ts /tmp/charmed/charmed-icons-0.10.0
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// The icons common code repos meet, by the pack's names; each folder's, folder_<name>, brings its open one, folder_<name>_open
const FILES =
  `_file typescript typescript-def react-typescript test-blue javascript react test-yellow json markdown css scss html yaml toml
  shell powershell python go go-mod rust java c c-header cpp cpp-header cs ruby php database docker lock bun bun-lock yarn yarn-lock
  node npm npm-lock package-config package-lock config typescript-config javascript-config eslint git license readme changelog
  code-of-conduct codeowners security workflow vscode makefile text xml csv image svg font`.split(
    /\s+/
  );
const FOLDERS =
  `source lib client layout component docs test script config web dist github vscode hooks connection server util image
  types package commands module service`.split(/\s+/);

const fail = (why: string): never => {
  throw new Error(`charmed icons: ${why}`);
};
const pack =
  process.argv[2] ??
  fail(
    "pass the folder of a copy of the pack, as the head of apps/local/icons.ts says"
  );
const read = (path: string) => readFile(join(pack, path), "utf-8");
const { name, version } = JSON.parse(await read("package.json"));
if (name !== "charmed-icons" || !/^\d+\.\d+\.\d+$/.test(version)) {
  fail(`${pack} holds ${name} ${version}, not a release of charmed-icons`);
}
const license = (await read("LICENSE.md")).trim();
if (license.includes("*/")) {
  fail("its license would end the comment that holds it");
}

// An object the pack's source exports, read as data: its comments dropped, its keys quoted and its last commas cut make it JSON
const literal = async (path: string, name: string) => {
  const body =
    (await read(path)).match(
      new RegExp(`^export const ${name}\\b[^=]*= (\\{[\\s\\S]*?^\\});`, "m")
    )?.[1] ?? fail(`no ${name} in ${path}`);
  return JSON.parse(
    body
      .replaceAll(/^\s*\/\/.*$/gm, "")
      .replaceAll(/^(\s*)([\w$]+):/gm, '$1"$2":')
      .replaceAll(/,(\s*[\]}])/g, "$1")
  );
};
const fileIcons: Record<string, { names?: string[]; extensions?: string[] }> =
  await literal("src/defaults/file-icons.ts", "fileIcons");
const folderIcons: Record<string, string[]> = await literal(
  "src/defaults/folder-icons.ts",
  "folderIcons"
);
const base: Record<string, string> = await literal(
  "scripts/palettes.ts",
  "basePalette"
);
const light: Record<string, string> = await literal(
  "scripts/palettes.ts",
  "lightPalette"
);

const icons = [
  ...FILES,
  ...["_folder", ...FOLDERS.map((f) => `folder_${f}`)].flatMap((f) => [
    f,
    `${f}_open`,
  ]),
];
const keep = new Set(icons);
// A table as VS Code reads it, keys lower case and a later key over an earlier one, then as each kept icon's keys
const table = (pairs: [string, string][]) => {
  const out: Record<string, string> = {};
  for (const [key, icon] of new Map(
    pairs.map(([k, icon]) => [k.toLowerCase(), icon])
  )) {
    if (!keep.has(icon)) {
      continue;
    }
    if (/\s/.test(key)) {
      fail(`${icon} has a key with a space, "${key}"`);
    }
    out[icon] = out[icon] ? `${out[icon]} ${key}` : key;
  }
  return out;
};
const files = Object.entries(fileIcons);
const fileNames = table(
  files.flatMap(([icon, a]) =>
    (a.names ?? []).map((k): [string, string] => [k, icon])
  )
);
const fileExtensions = table(
  files.flatMap(([icon, a]) =>
    (a.extensions ?? []).map((k): [string, string] => [k, icon])
  )
);
const folderNames = table(
  Object.entries(folderIcons).flatMap(([f, keys]) =>
    keys.map((k): [string, string] => [k, `folder_${f}`])
  )
);

// Each color of the palette as a variable, a color two names share as the first, as the pack's script replaces them for a variant
const cssVar = (color: string) =>
  `--ci-${color.replaceAll(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
const colors = new Map<string, string>();
for (const [color, hex] of Object.entries(base)) {
  if (!colors.has(hex)) {
    colors.set(hex, color);
  }
}
for (const [color, hex] of Object.entries({ ...base, ...light })) {
  if (!/^\w+$/.test(color) || !/^#[\dA-Fa-f]{6}$/.test(hex)) {
    fail(`${color}: ${hex} is no color`);
  }
}

const svgs: Record<string, string> = {};
for (const icon of icons) {
  let svg = (await read(`icons/${icon}.svg`))
    .trim()
    .replaceAll(/>\s+</g, "><")
    // Inline in HTML an SVG needs no namespace, the CSS sizes it, and Figma's clip to the whole icon clips nothing
    .replace(' width="16" height="16"', "")
    .replace(' xmlns="http://www.w3.org/2000/svg"', "")
    .replace(
      / clip-path="url\(#([^)]+)\)"(.*)<defs><clipPath id="\1"><rect width="16" height="16" fill="white"\/><\/clipPath><\/defs>/,
      "$2"
    )
    // A path's numbers to hundredths, the icon 16 units across: the same to the eye, and near a third smaller
    .replaceAll(/ d="[^"]+"/g, (d) =>
      d.replaceAll(/\d*\.\d{3,}/g, (n) => String(+(+n).toFixed(2)))
    );
  for (const [hex, color] of colors) {
    svg = svg.replaceAll(hex, `var(${cssVar(color)})`);
  }
  // Shapes and their paint only: the pack is data, so nothing in it may run, fetch, or point at another part of the page
  const rest = svg.replaceAll(
    /<\/?(svg|g|path|circle|rect)\b|\s(viewBox|d|cx|cy|r|rx|x|y|width|height|opacity|fill-opacity|fill-rule|clip-rule|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"|\s(fill|stroke)="(none|white|black|#[\dA-Fa-f]{3,8}|var\(--ci-[\w-]+\))"|\sstyle="mix-blend-mode:[\w-]+"|\s*\/?>/g,
    ""
  );
  if (rest) {
    fail(
      `${icon} holds more than shapes and their paint: ${rest.slice(0, 80)}`
    );
  }
  svgs[icon] = svg;
}

// The variables the icons use, between the stylesheet's two markers, the selectors the app's own light and dark colors use
const used = [...colors.values()].filter((c) =>
  Object.values(svgs).some((s) => s.includes(`var(${cssVar(c)})`))
);
const dark = used.filter((c) => light[c] && light[c] !== base[c]);
const rule = (
  sel: string,
  list: string[],
  pick: (c: string) => string,
  pad = ""
) =>
  `${pad}${sel} {${list.map((c, i) => `${i % 4 ? " " : `\n${pad}  `}${cssVar(c)}: ${pick(c).toLowerCase()};`).join("")}\n${pad}}`;
const css = join(import.meta.dirname, "app/shared/icons.css");
const [start, end] = [
  "/* Charmed Icons palettes: written by apps/local/icons.ts */\n",
  "/* end of Charmed Icons palettes */",
];
const sheet = await readFile(css, "utf-8");
const at = sheet.indexOf(start);
if (at === -1 || !sheet.includes(end, at)) {
  fail(`no markers for the palettes in ${css}`);
}
const palettes = [
  rule(":root", used, (c) => light[c] ?? base[c]!),
  `@media (prefers-color-scheme: dark) {\n${rule(":root:not([data-theme='light'])", dark, (c) => base[c]!, "  ")}\n}`,
  rule(":root[data-theme='dark']", dark, (c) => base[c]!),
].join("\n");
await writeFile(
  css,
  `${sheet.slice(0, at + start.length) + palettes}\n${sheet.slice(sheet.indexOf(end, at))}`
);

const json = (x: unknown) => JSON.stringify(x, null, 2);
await writeFile(
  join(import.meta.dirname, "app/shared/charmed.ts"),
  `/*!
 * Icons from Charmed Icons ${version} (https://github.com/littensy/charmed-icons), under its license:
 *
${license.replaceAll(/^/gm, " * ").replaceAll(/ +$/gm, "")}
 */
// Written by apps/local/icons.ts from a copy of the pack, as its head says; run it again rather than edit this file.

/** The pack's generic icons; an open folder's icon is its closed one's with _open. */
export const file = "_file"
export const folder = "_folder"

/** Each icon's file names, file extensions and folder names, lower case; a key may start with its folder's, as workflows/yml. */
export const fileNames: Record<string, string> = ${json(fileNames)}
export const fileExtensions: Record<string, string> = ${json(fileExtensions)}
export const folderNames: Record<string, string> = ${json(folderNames)}

/** The icons, each color of the pack's palette a variable the stylesheet sets for the theme (--ci-*, in app/styles.css). */
export const svgs: Record<string, string> = ${json(svgs)}
`
);
const bytes = Object.values(svgs).reduce((n, s) => n + s.length, 0);
console.log(
  `app/shared/charmed.ts: ${icons.length} icons from charmed-icons ${version}, ${bytes} bytes of SVG, ${used.length} colors`
);

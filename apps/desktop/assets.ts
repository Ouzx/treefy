// Writes the desktop app's assets from the web app's sources, so both draw the same: `bun apps/desktop/assets.ts`.
// The UI's icons (apps/local/app/ui/icons.tsx) as SVG files; Charmed Icons' tables, SVGs and palettes (apps/local/app/lib/charmed.ts and
// the palettes apps/local/icons.ts writes into the stylesheet); Shiki's GitHub themes, as the web app colours code with them.
// Run it again after any of those change; never edit what it writes. Geist's fonts in assets/fonts are copied from the geist package.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as charmed from "../local/app/lib/charmed";
import * as icons from "../local/app/ui/icons";
import dark from "../local/node_modules/shiki/dist/themes/github-dark-default.mjs";
import light from "../local/node_modules/shiki/dist/themes/github-light-default.mjs";

const out = path.join(import.meta.dirname, "assets");

interface Node {
  type: string | ((p: Record<string, unknown>) => Node);
  props: Record<string, unknown> & { children?: unknown };
}

/** A Preact element as SVG text: its tag, attributes and children, a fragment as its children alone. */
const svgOf = (n: unknown): string => {
  if (n === null || n === undefined || n === false) {
    return "";
  }
  if (Array.isArray(n)) {
    return n.map(svgOf).join("");
  }
  if (typeof n !== "object") {
    return String(n);
  }
  const { type, props } = n as Node;
  if (typeof type === "function") {
    return svgOf(type(props));
  }
  let attrs = "";
  for (const [k, v] of Object.entries(props)) {
    if (k !== "children" && k !== "class" && v !== undefined && v !== false) {
      attrs += ` ${k}="${String(v)}"`;
    }
  }
  return `<${type}${attrs}${type === "svg" ? ' xmlns="http://www.w3.org/2000/svg"' : ""}>${svgOf(props.children)}</${type}>`;
};

rmSync(path.join(out, "icons"), { force: true, recursive: true });
mkdirSync(path.join(out, "icons"), { recursive: true });
const written: string[] = [];
for (const [name, make] of Object.entries(icons)) {
  if (typeof make !== "function") {
    continue;
  }
  let node: unknown;
  try {
    node = (make as (p: object) => unknown)({});
  } catch {
    continue;
  }
  const text = svgOf(node);
  if (!text.startsWith("<svg")) {
    continue;
  }
  const file = name
    .replaceAll(/(?<lower>[a-z0-9])(?<upper>[A-Z])/gu, "$<lower>-$<upper>")
    .toLowerCase();
  writeFileSync(path.join(out, "icons", `${file}.svg`), text);
  written.push(file);
}

// The palettes: the light one on :root, the dark one's changes on :root[data-theme="dark"], between the markers the web's script writes
const css = readFileSync(
  path.join(import.meta.dirname, "../local/app/styles.css"),
  "utf-8"
);
const block = css.slice(
  css.indexOf("/* Charmed Icons palettes"),
  css.indexOf("/* end of Charmed Icons palettes")
);
const vars = (text: string) =>
  Object.fromEntries(
    [
      ...text.matchAll(/--(?<name>ci-[a-z0-9-]+):\s*(?<hex>#[0-9a-f]{6})/giu),
    ].map((m) => [m.groups?.name, m.groups?.hex])
  );
const lightVars = vars(block.slice(0, block.indexOf("@media")));
const darkVars = {
  ...lightVars,
  ...vars(block.slice(block.indexOf(':root[data-theme="dark"]'))),
};
writeFileSync(
  path.join(out, "charmed.json"),
  `${JSON.stringify({
    file: charmed.file,
    fileExtensions: charmed.fileExtensions,
    fileNames: charmed.fileNames,
    folder: charmed.folder,
    folderNames: charmed.folderNames,
    palettes: { dark: darkVars, light: lightVars },
    svgs: charmed.svgs,
  })}\n`
);

mkdirSync(path.join(out, "themes"), { recursive: true });
writeFileSync(
  path.join(out, "themes", "github-light-default.json"),
  `${JSON.stringify(light)}\n`
);
writeFileSync(
  path.join(out, "themes", "github-dark-default.json"),
  `${JSON.stringify(dark)}\n`
);
console.log(
  `${written.length} icons, ${Object.keys(charmed.svgs).length} file icons, 2 themes`
);

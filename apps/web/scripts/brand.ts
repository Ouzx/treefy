/**
 * Draws the brand originals in treefy's look into `design/incoming/`: the favicon and app icon (the app's mark, white on an ink
 * tile, as the web app's own favicon), the link preview (the hero's line beside a tree drawn with lines, dots and step badges, in
 * the app's light tokens), the email header, and the README's banner in the light and dark tokens. `pnpm --filter @orkide/web
 * media` then turns them into the served files.
 *
 * Run: `pnpm --filter @orkide/web brand` (renders with Playwright's Chromium; Geist comes from Google Fonts, so it needs the
 * network).
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "@playwright/test";

const incoming = path.resolve(import.meta.dirname, "../../../design/incoming");

/** The app's tokens (apps/web/src/shared/styles/treefy.css), the few the pictures use, in each theme. */
const light = {
  blue: "#005fcc",
  blueSoft: "rgba(0, 104, 224, 0.08)",
  edge: "#d8d8df",
  faint: "#686873",
  grid: "rgba(0, 0, 0, 0.05)",
  ink: "#16161a",
  line: "#b3b3bd",
  muted: "#4b4b55",
  paper: "#ffffff",
  step: "#f0f0f3",
  well: "#f6f6f8",
};
type Palette = typeof light;
const dark: Palette = {
  blue: "#72b7ff",
  blueSoft: "rgba(114, 183, 255, 0.14)",
  edge: "#383843",
  faint: "#9c9caa",
  grid: "rgba(255, 255, 255, 0.06)",
  ink: "#f4f4f6",
  line: "#565663",
  muted: "#c6c6d0",
  paper: "#1d1d22",
  step: "#27272e",
  well: "#17171b",
};

/** treefy's mark: a root, its rail, and two branches ending in nodes, one filled and one open. */
const mark = (color: string) =>
  `<g fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="6" cy="5" r="2.4" fill="${color}" stroke="none"/>
    <path d="M6 7.6V19M6 11.5H10M6 19h6.5"/>
    <circle cx="12.9" cy="11.5" r="2.4" fill="${color}" stroke="none"/>
    <circle cx="15.4" cy="19" r="2.4"/>
  </g>`;

/** The favicon: the mark on an ink tile with round corners, bold enough for 16 px. */
const favicon = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">
  <rect width="24" height="24" rx="6" fill="${light.ink}"/>
  <g transform="translate(2.4 1.2) scale(0.9)">${mark(light.paper)}</g>
</svg>
`;

const fonts =
  "https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=block";

const page = (
  width: number,
  height: number,
  body: string,
  c: Palette = light
) => `<!doctype html>
<html><head><meta charset="utf-8"><link rel="stylesheet" href="${fonts}"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: ${width}px; height: ${height}px; overflow: hidden; color: ${c.ink}; background: ${c.well}; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }
  .grid { position: absolute; inset: 0; background-image: linear-gradient(${c.grid} 1px, transparent 1px), linear-gradient(90deg, ${c.grid} 1px, transparent 1px); background-size: 44px 44px; mask-image: radial-gradient(ellipse 80% 100% at 15% 0%, #000 30%, transparent 75%); }
  .brand { display: flex; align-items: center; gap: 14px; font-weight: 600; letter-spacing: -0.03em; }
  .pane { position: absolute; background: ${c.paper}; border: 1px solid ${c.edge}; border-radius: 18px; box-shadow: 0 1px 2px rgba(16,16,24,.06), 0 12px 32px rgba(16,16,24,.08); overflow: hidden; }
  .head { display: flex; align-items: center; gap: 10px; height: 64px; padding: 0 24px; border-bottom: 1px solid ${c.edge}; }
  .head b { font-size: 20px; font-weight: 600; } .head span { font: 16px "Geist Mono", monospace; color: ${c.faint}; }
  .row { position: relative; height: 46px; display: flex; align-items: center; font-size: 21px; }
  .step { display: inline-grid; place-items: center; min-width: 30px; height: 30px; margin-right: 12px; border-radius: 9px; background: ${c.step}; color: ${c.muted}; font-weight: 600; font-size: 17px; }
  .chip { margin-left: 12px; padding: 0 12px; height: 30px; line-height: 30px; border-radius: 9px; background: ${c.blueSoft}; color: ${c.blue}; font: 500 16px "Geist Mono", monospace; }
  .desc { color: ${c.muted}; } .sep { color: ${c.faint}; margin: 0 12px; }
</style></head><body>${body}</body></html>`;

/** A drawn tree, as the site draws the hero's: each level's line, a dot a node, the steps as badges. */
const tree = (c: Palette = light) => {
  const rows = [
    { depth: 0, text: "<b style='font-weight:600'>Upload a batch</b>" },
    {
      depth: 1,
      text: "<span class='step'>1</span>pick the batch<span class='chip'>nextBatch</span>",
    },
    {
      depth: 1,
      text: "<span class='step'>2</span>send it<span class='chip'>send</span>",
    },
    {
      depth: 2,
      text: "sent<span class='sep'>·</span><span class='desc'>mark it backed up</span>",
    },
    {
      depth: 2,
      text: "failed<span class='sep'>·</span><span class='desc'>retry</span>",
    },
    {
      depth: 1,
      text: "<span class='step'>3</span>tell the user<span class='chip'>summary</span>",
    },
  ];
  const step = 28;
  const svg = `<svg width="120" height="${rows.length * 46}" style="position:absolute; left:24px; top:12px" fill="none" stroke="${c.line}" stroke-width="1.5">
    <path d="M10 23 V ${23 + 46 * 5}"/>
    <path d="M${10 + step} ${23 + 46 * 2} V ${23 + 46 * 4}"/>
    ${[1, 2, 5].map((i) => `<path d="M10 ${23 + 46 * (i - 1) + 10} V ${23 + 46 * i - 10} q 0 10 10 10 H ${10 + step - 4}"/>`).join("")}
    ${[3, 4].map((i) => `<path d="M${10 + step} ${23 + 46 * (i - 1) + 10} V ${23 + 46 * i - 10} q 0 10 10 10 H ${10 + 2 * step - 4}"/>`).join("")}
    <circle cx="10" cy="23" r="8" fill="${c.ink}" stroke="none"/>
    ${rows
      .slice(1)
      .map(
        (row, i) =>
          `<circle cx="${10 + row.depth * step}" cy="${23 + 46 * (i + 1)}" r="7" fill="${c.paper}" stroke="${c.faint}" stroke-width="2.2"/>`
      )
      .join("")}
  </svg>`;
  return `${svg}<div style="position:absolute; left:24px; top:12px; right:24px">${rows
    .map(
      (row) =>
        `<div class="row" style="padding-left:${row.depth * step + 34}px">${row.text}</div>`
    )
    .join("")}</div>`;
};

/** The README's banner: the mark, the name and the line on the band, a tree doc drawn beside them, cut by the edge. */
const banner = (c: Palette) => `<div class="grid"></div>
  <div style="position:absolute; left:64px; top:96px">
    <div class="brand" style="font-size:64px"><svg viewBox="0 0 24 24" width="80" height="80">${mark(c.ink)}</svg>treefy</div>
    <div style="margin-top:16px; font-size:25px; color:${c.muted}">Review what your agents change, flow by flow.</div>
  </div>
  <div class="pane" style="left:756px; top:52px; width:484px; height:340px">
    <div class="head"><b>Uploads</b><span>docs/upload.md</span></div>
    <div style="position:relative">${tree(c)}</div>
  </div>`;

/** What says the README's moving picture of the film is one to press: laid over its corner by scripts/media.ts, on no ground of its own. */
const play = `<style>body{background:transparent!important}</style>
  <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; gap:14px; border:1px solid rgba(255,255,255,.28); border-radius:999px; background:rgba(22,22,26,.86); color:#fff; font-size:24px; font-weight:600">
    <svg width="22" height="24" viewBox="0 0 22 24" fill="#fff"><path d="M2 2.5v19L20 12z" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>
    Watch the film
  </div>`;

const browser = await chromium.launch({ headless: true });
const shoot = async (
  file: string,
  html: string,
  width: number,
  height: number,
  scale = 1
) => {
  const tab = await browser.newPage({
    deviceScaleFactor: scale,
    viewport: { height, width },
  });
  await tab.setContent(html, { waitUntil: "networkidle" });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({
    omitBackground: true,
    path: path.join(incoming, file),
  });
  await tab.close();
};

await mkdir(incoming, { recursive: true });
await writeFile(path.join(incoming, "favicon.svg"), favicon(64));
await shoot("favicon.png", page(1024, 1024, favicon(1024)), 1024, 1024);
await shoot(
  "app-icon.png",
  page(
    1024,
    1024,
    `<div style="width:1024px; height:1024px; background:${light.ink}; display:grid; place-items:center"><svg viewBox="-1.3 0 24 24" width="640" height="640">${mark(light.paper)}</svg></div>`
  ),
  1024,
  1024
);
await shoot(
  "og-default.png",
  page(
    1200,
    630,
    `<div class="grid"></div>
    <div class="brand" style="position:absolute; left:72px; top:72px; font-size:34px"><svg viewBox="0 0 24 24" width="44" height="44">${mark(light.ink)}</svg>treefy</div>
    <div style="position:absolute; left:72px; top:190px; width:470px; font-size:54px; line-height:1.06; font-weight:600; letter-spacing:-0.045em">Review what your agents change, flow by flow.</div>
    <div style="position:absolute; left:72px; bottom:72px; font-size:21px; color:${light.muted}">Free and open source</div>
    <div class="pane" style="left:600px; top:120px; width:540px; height:384px">
      <div class="head"><b>Uploads</b><span>docs/upload.md</span></div>
      <div style="position:relative">${tree()}</div>
    </div>`
  ),
  1200,
  630
);
await shoot(
  "email-header.png",
  page(
    1200,
    300,
    `<div class="grid"></div>
    <div class="brand" style="position:absolute; left:72px; top:50%; transform:translateY(-50%); font-size:56px"><svg viewBox="0 0 24 24" width="72" height="72">${mark(light.ink)}</svg>treefy</div>`
  ),
  1200,
  300
);
await shoot("film-play.png", page(248, 60, play), 248, 60);
for (const [name, c] of [
  ["light", light],
  ["dark", dark],
] as const) {
  // oxlint-disable-next-line no-await-in-loop -- one theme after the other, in the one browser.
  await shoot(
    `readme-banner-${name}.png`,
    page(1280, 320, banner(c), c),
    1280,
    320,
    2
  );
}
await browser.close();
process.stdout.write(
  "brand: favicon, app icon, link preview, email header, README banners and the film's play mark drawn\n"
);

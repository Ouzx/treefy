/**
 * Draws the brand originals in treefy's look into `design/incoming/`: the favicon and app icon (the app's mark, white on an ink
 * tile, as the web app's own favicon), the link preview (the hero's line beside a tree drawn with lines, dots and step badges, in
 * the app's light tokens) and the email header. `pnpm --filter @orkide/web media` then turns them into the served files.
 *
 * Run: `pnpm --filter @orkide/web brand` (renders with Playwright's Chromium; Geist comes from Google Fonts, so it needs the
 * network).
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "@playwright/test";

const incoming = path.resolve(import.meta.dirname, "../../../design/incoming");

/** The app's light tokens (apps/web/src/shared/styles/treefy.css), the few the pictures use. */
const ink = "#16161a";
const paper = "#ffffff";
const well = "#f6f6f8";
const line = "#b3b3bd";
const edge = "#d8d8df";
const muted = "#4b4b55";
const faint = "#686873";
const blue = "#005fcc";
const blueSoft = "rgba(0, 104, 224, 0.08)";
const grid = "rgba(0, 0, 0, 0.05)";

/** treefy's mark: a root, its rail, and two branches ending in nodes, one filled and one open. */
const mark = (color: string) =>
  `<g fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="6" cy="5" r="2.4" fill="${color}" stroke="none"/>
    <path d="M6 7.6V19M6 11.5h6.5M6 19h6.5"/>
    <circle cx="15.4" cy="11.5" r="2.4" fill="${color}" stroke="none"/>
    <circle cx="15.4" cy="19" r="2.4"/>
  </g>`;

/** The favicon: the mark on an ink tile with round corners, bold enough for 16 px. */
const favicon = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">
  <rect width="24" height="24" rx="6" fill="${ink}"/>
  <g transform="translate(2.4 1.2) scale(0.9)">${mark(paper)}</g>
</svg>
`;

const fonts =
  "https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=block";

const page = (width: number, height: number, body: string) => `<!doctype html>
<html><head><meta charset="utf-8"><link rel="stylesheet" href="${fonts}"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: ${width}px; height: ${height}px; overflow: hidden; color: ${ink}; background: ${well}; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }
  .grid { position: absolute; inset: 0; background-image: linear-gradient(${grid} 1px, transparent 1px), linear-gradient(90deg, ${grid} 1px, transparent 1px); background-size: 44px 44px; mask-image: radial-gradient(ellipse 80% 100% at 15% 0%, #000 30%, transparent 75%); }
  .brand { display: flex; align-items: center; gap: 14px; font-weight: 600; letter-spacing: -0.03em; }
  .pane { position: absolute; background: ${paper}; border: 1px solid ${edge}; border-radius: 18px; box-shadow: 0 1px 2px rgba(16,16,24,.06), 0 12px 32px rgba(16,16,24,.08); overflow: hidden; }
  .head { display: flex; align-items: center; gap: 10px; height: 64px; padding: 0 24px; border-bottom: 1px solid ${edge}; }
  .head b { font-size: 20px; font-weight: 600; } .head span { font: 16px "Geist Mono", monospace; color: ${faint}; }
  .row { position: relative; height: 46px; display: flex; align-items: center; font-size: 21px; }
  .step { display: inline-grid; place-items: center; min-width: 30px; height: 30px; margin-right: 12px; border-radius: 9px; background: #f0f0f3; color: ${muted}; font-weight: 600; font-size: 17px; }
  .chip { margin-left: 12px; padding: 0 12px; height: 30px; line-height: 30px; border-radius: 9px; background: ${blueSoft}; color: ${blue}; font: 500 16px "Geist Mono", monospace; }
  .desc { color: ${muted}; } .sep { color: ${faint}; margin: 0 12px; }
</style></head><body>${body}</body></html>`;

/** A drawn tree, as the site draws the hero's: each level's line, a dot a node, the steps as badges. */
const tree = () => {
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
  const svg = `<svg width="120" height="${rows.length * 46}" style="position:absolute; left:24px; top:12px" fill="none" stroke="${line}" stroke-width="1.5">
    <path d="M10 23 V ${23 + 46 * 5}"/>
    <path d="M${10 + step} ${23 + 46 * 2} V ${23 + 46 * 4}"/>
    ${[1, 2, 5].map((i) => `<path d="M10 ${23 + 46 * (i - 1) + 10} V ${23 + 46 * i - 10} q 0 10 10 10 H ${10 + step - 4}"/>`).join("")}
    ${[3, 4].map((i) => `<path d="M${10 + step} ${23 + 46 * (i - 1) + 10} V ${23 + 46 * i - 10} q 0 10 10 10 H ${10 + 2 * step - 4}"/>`).join("")}
    <circle cx="10" cy="23" r="8" fill="${ink}" stroke="none"/>
    ${rows
      .slice(1)
      .map(
        (row, i) =>
          `<circle cx="${10 + row.depth * step}" cy="${23 + 46 * (i + 1)}" r="7" fill="${paper}" stroke="${faint}" stroke-width="2.2"/>`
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

const browser = await chromium.launch({ headless: true });
const shoot = async (
  file: string,
  html: string,
  width: number,
  height: number
) => {
  const tab = await browser.newPage({ viewport: { height, width } });
  await tab.setContent(html, { waitUntil: "networkidle" });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: path.join(incoming, file) });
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
    `<div style="width:1024px; height:1024px; background:${ink}; display:grid; place-items:center"><svg viewBox="-1.3 0 24 24" width="640" height="640">${mark(paper)}</svg></div>`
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
    <div class="brand" style="position:absolute; left:72px; top:72px; font-size:34px"><svg viewBox="0 0 24 24" width="44" height="44">${mark(ink)}</svg>treefy</div>
    <div style="position:absolute; left:72px; top:190px; width:470px; font-size:54px; line-height:1.06; font-weight:600; letter-spacing:-0.045em">Review what your agents change, flow by flow.</div>
    <div style="position:absolute; left:72px; bottom:72px; font-size:21px; color:${muted}">Free and open source</div>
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
    <div class="brand" style="position:absolute; left:72px; top:50%; transform:translateY(-50%); font-size:56px"><svg viewBox="0 0 24 24" width="72" height="72">${mark(ink)}</svg>treefy</div>`
  ),
  1200,
  300
);
await browser.close();
process.stdout.write(
  "brand: favicon, app icon, link preview and email header drawn\n"
);

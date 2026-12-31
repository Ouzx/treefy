/**
 * Media pipeline: turns the originals in `design/incoming/` (git-ignored, see docs/media-prompts.md) into web-ready, committed
 * outputs.
 *
 * - Stable-URL files (the link preview, the email banner) → `public/media/`.
 * - Icons → `public/` (favicon.svg/.ico, apple-touch-icon, PWA icons).
 * - The README's pictures → `public/media/readme/`: the banner and each view of the app as WebP, and the walk as an animated WebP
 *   (GitHub plays no video in a README), light and dark. GitHub shows them from the repository; the site serves them too. The
 *   landing page draws the app live instead (Stage.astro), so the walk is the README's alone. The launch film, `film.mp4`, and the
 *   moving picture that leads to it, from eight silent seconds of it, `film-preview.mp4`; both were made outside this repository.
 *
 * The originals come from `pnpm --filter @orkide/web brand` (scripts/brand.ts) and `capture` (scripts/capture.ts).
 * Run: `pnpm --filter @orkide/web media` (needs ffmpeg). Re-running is idempotent.
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const incoming = path.resolve(root, "../../design/incoming");
const publicOut = path.join(root, "public");
const readmeOut = path.join(publicOut, "media/readme");
const themes = ["light", "dark"] as const;

/** The app's views the README shows, as scripts/capture.ts names their stills. */
const views = [
  "overview",
  "review",
  "prs",
  "files",
  "wizard",
  "session",
  "docs",
  "diff",
] as const;

/** Files that need a stable public URL (crawlers, email clients, structured data). */
const stable: Record<
  string,
  { width: number; height: number; file: string; format: "jpeg" | "png" }
> = {
  "email-header": {
    file: "email-header.jpg",
    format: "jpeg",
    height: 300,
    width: 1200,
  },
  "og-default": {
    file: "og-default.jpg",
    format: "jpeg",
    height: 630,
    width: 1200,
  },
};

const source = (id: string, extension = "png") =>
  path.join(incoming, `${id}.${extension}`);

const ffmpeg = (...args: string[]) =>
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], {
    stdio: "ignore",
  });

const buildStable = async () => {
  await mkdir(path.join(publicOut, "media"), { recursive: true });
  await Promise.all(
    Object.entries(stable).map(([id, { file, format, height, width }]) => {
      const image = sharp(source(id)).resize({ fit: "cover", height, width });
      const encoded =
        format === "jpeg"
          ? image.jpeg({ mozjpeg: true, quality: 82 })
          : image.png({ compressionLevel: 9, palette: true, quality: 90 });
      return encoded.toFile(path.join(publicOut, "media", file));
    })
  );
};

/** A single-image ICO that embeds a PNG (supported by every browser since IE Vista era). */
const icoFromPng = (png: Buffer, size: number): Buffer => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size, 0);
  entry.writeUInt8(size, 1);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(header.length + entry.length, 12);
  return Buffer.concat([header, entry, png]);
};

const buildIcons = async () => {
  await copyFile(source("favicon", "svg"), path.join(publicOut, "favicon.svg"));
  const ico = await sharp(source("favicon")).resize(32, 32).png().toBuffer();
  await writeFile(path.join(publicOut, "favicon.ico"), icoFromPng(ico, 32));
  const icons: [string, number][] = [
    ["apple-touch-icon.png", 180],
    ["icon-192.png", 192],
    ["icon-512.png", 512],
  ];
  await Promise.all(
    icons.map(([file, size]) =>
      sharp(source("app-icon"))
        .resize(size, size)
        .png({ compressionLevel: 9 })
        .toFile(path.join(publicOut, file))
    )
  );
};

/** The README's stills: each view at 1600 wide, sharp on a dense screen at the README's width, and the banner. */
const buildReadme = async () => {
  await mkdir(readmeOut, { recursive: true });
  await Promise.all(
    themes.flatMap((theme) => [
      ...views.map((view) =>
        sharp(source(`app-${view}-${theme}`))
          .resize({ width: 1600 })
          .webp({ effort: 6, quality: 86 })
          .toFile(path.join(readmeOut, `${view}-${theme}.webp`))
      ),
      sharp(source(`readme-banner-${theme}`))
        .resize({ width: 1760 })
        .webp({ effort: 6, quality: 90 })
        .toFile(path.join(readmeOut, `banner-${theme}.webp`)),
    ])
  );
};

/**
 * The README's loop: the walk's frames (scripts/capture.ts), each at its time, at 15 frames a second and 1600 wide, as sharp on a
 * dense screen at the README's width as its stills; an animated WebP, since GitHub plays no video in a README. Its quality is
 * picked for the text: a lower one blurs code at this size.
 */
const buildWalk = (theme: (typeof themes)[number]) =>
  ffmpeg(
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    path.join(incoming, `app-tour-${theme}`, "frames.txt"),
    "-vf",
    "fps=15,scale=1600:-1:flags=lanczos",
    "-c:v",
    "libwebp_anim",
    "-lossless",
    "0",
    "-quality",
    "80",
    "-compression_level",
    "6",
    "-loop",
    "0",
    path.join(readmeOut, `tour-${theme}.webp`)
  );

/**
 * The README's film: the film as it came, and the moving picture that leads to it, eight silent seconds of it as an animated WebP
 * with the play mark (scripts/brand.ts) in its corner, since GitHub plays no video of the repository itself. One for both themes.
 */
const buildFilm = async () => {
  await copyFile(source("film", "mp4"), path.join(readmeOut, "film.mp4"));
  ffmpeg(
    "-i",
    source("film-preview", "mp4"),
    "-i",
    source("film-play"),
    "-filter_complex",
    "[0][1]overlay=W-w-36:H-h-36,fps=15,scale=1280:-1:flags=lanczos",
    "-c:v",
    "libwebp_anim",
    "-lossless",
    "0",
    "-quality",
    "82",
    "-compression_level",
    "6",
    "-loop",
    "0",
    path.join(readmeOut, "film.webp")
  );
};

await Promise.all([buildStable(), buildIcons(), buildReadme()]);
await buildFilm();
for (const theme of themes) {
  // ffmpeg already takes every core it's given: one walk at a time
  buildWalk(theme);
}
process.stdout.write(
  "media: stable files, icons and the README's pictures written\n"
);

import type { FileChange } from "@treefy/core";

import type { Side } from "../types";
import * as pack from "./charmed";

// The icon pack's tables as lookups, each key to its icon
const lookup = (table: Record<string, string>) =>
  new Map(
    Object.entries(table).flatMap(([icon, keys]) =>
      keys.split(" ").map((k) => [k, icon] as const)
    )
  );
const names = lookup(pack.fileNames);
const exts = lookup(pack.fileExtensions);
const folders = lookup(pack.folderNames);

/**
 * A path's icon in Charmed Icons, as VS Code picks it: by its name, in any case; else a file by its longest extension (`d.ts` before `ts`;
 * past a dotfile's dot is one); else the generic icon. A name or an extension under its folder's first (`workflows/yml`). An open folder's ends in _open.
 */
export function iconFor(
  path: string,
  { folder = false, open = false } = {}
): string {
  const [name = "", up] = path.toLowerCase().split("/").reverse();
  const under = (t: Map<string, string>, key: string) =>
    (up && t.get(`${up}/${key}`)) || t.get(key);
  if (folder) {
    return `${under(folders, name) ?? pack.folder}${open ? "_open" : ""}`;
  }
  let icon = under(names, name);
  for (
    let i = name.indexOf(".");
    !icon && i >= 0;
    i = name.indexOf(".", i + 1)
  ) {
    icon = under(exts, name.slice(i + 1));
  }
  return icon ?? pack.file;
}

/** A folder: its name as shown, its path, then its folders and its files (whole paths). */
export interface Dir {
  name: string;
  path: string;
  dirs: Dir[];
  files: string[];
}

const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Paths as folders and files, as VS Code lists them: folders first, then files, each by name; a folder whose only child is a folder shows as one, `a/b`. */
export function fileTree(paths: readonly string[]): Dir {
  const root: Dir = { name: "", path: "", dirs: [], files: [] };
  for (const p of paths) {
    let at = root;
    const parts = p.split("/");
    for (const part of parts.slice(0, -1)) {
      const path = at.path ? `${at.path}/${part}` : part;
      let next = at.dirs.find((d) => d.path === path);
      if (!next) {
        at.dirs.push((next = { name: part, path, dirs: [], files: [] }));
      }
      at = next;
    }
    at.files.push(p);
  }
  const tidy = (d: Dir): Dir => {
    let x = d;
    while (x !== root && !x.files.length && x.dirs.length === 1) {
      x = { ...x.dirs[0]!, name: `${x.name}/${x.dirs[0]!.name}` };
    }
    return {
      ...x,
      dirs: x.dirs.map(tidy).sort((a, b) => byName(a.name, b.name)),
      files: [...x.files].sort((a, b) => byName(base(a), base(b))),
    };
  };
  return tidy(root);
}

/** The kinds of binary file people meet most, by extension, in words. */
const KINDS: Record<string, string> = {
  pdf: "PDF document",
  xlsx: "Excel spreadsheet",
  xls: "Excel spreadsheet",
  docx: "Word document",
  doc: "Word document",
  pptx: "PowerPoint deck",
  png: "PNG image",
  jpg: "JPEG image",
  jpeg: "JPEG image",
  gif: "GIF image",
  webp: "WebP image",
  avif: "AVIF image",
  bmp: "BMP image",
  svg: "SVG image",
  ico: "Icon",
  zip: "ZIP archive",
  gz: "Gzip archive",
  mp4: "MP4 video",
  mp3: "MP3 audio",
  woff2: "Web font",
  ttf: "Font",
};

/**
 * The files treefy hands to the OS's default app: documents, sheets, decks, images, audio, video and fonts, which a viewer opens.
 * Never a program or a script, which Windows and macOS would run, nor an archive or a legacy Office file (.doc, .xls, .ppt, .rtf),
 * which can carry one or, from a clone, open outside Protected View: an allowlist, by the last extension alone.
 */
const OPENS = new Set(
  "pdf docx xlsx pptx odt ods odp epub png jpg jpeg gif webp avif bmp tif tiff ico heic mp3 wav ogg flac m4a aac mp4 mov webm mkv avi ttf otf woff woff2".split(
    " "
  )
);

/** Whether treefy opens this file in the OS's default app (OPENS). */
export const opens = (path: string) =>
  OPENS.has(/\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "");

/** What a binary file is, by its extension: a known kind, else its extension's file. */
export function kindOf(path: string) {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase();
  return ext ? (KINDS[ext] ?? `${ext.toUpperCase()} file`) : "Binary file";
}

/** The sides an image in Files shows: before and after for a modified or renamed one, its one side when added or deleted; outside a change, the working tree's. */
export const imageSides = (status?: string): ("base" | "head" | undefined)[] =>
  status === "added"
    ? ["head"]
    : status === "deleted"
      ? ["base"]
      : status
        ? ["base", "head"]
        : [undefined];

/**
 * The side of a change a file opens on, by its path on either: the one asked for where it is there, else the one that has it: before
 * the change alone for a deleted file or the path one moved from, after it for an added one or the path one moved to. None for a file
 * the change leaves alone.
 */
export function sideIn(
  files: readonly FileChange[] | undefined,
  path: string,
  side: Side = "head"
): Side | undefined {
  const f =
    files?.find((x) => x.path === path) ?? files?.find((x) => x.from === path);
  if (!f) {
    return undefined;
  }
  if (f.status === "deleted" || f.path !== path) {
    return "base";
  }
  return f.status === "added" || f.from ? "head" : side;
}

/** A size in bytes as a person reads it. */
export const bytes = (n: number) =>
  n < 1024
    ? `${n} byte${n === 1 ? "" : "s"}`
    : n < 1024 * 1024
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`;

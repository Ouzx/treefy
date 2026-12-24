import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { FileChange } from "@treefy/core";
import { describe, expect, test } from "vitest";

import {
  file,
  fileExtensions,
  fileNames,
  folder,
  folderNames,
  svgs,
} from "./charmed";
import {
  bytes,
  kindOf,
  fileTree,
  iconFor,
  imageSides,
  opens,
  sideIn,
} from "./files";
import type { Dir } from "./files";

/** A folder as an outline: each folder's name with a slash, its files' names, indented by depth. */
const outline = (d: Dir, depth = 0): string[] => [
  ...d.dirs.flatMap((x) => [
    `${"  ".repeat(depth)}${x.name}/`,
    ...outline(x, depth + 1),
  ]),
  ...d.files.map(
    (f) => `${"  ".repeat(depth)}${f.slice(f.lastIndexOf("/") + 1)}`
  ),
];

describe("fileTree: paths as folders and files, as VS Code lists them", () => {
  test("folders hold their files and folders; files keep their whole path", () => {
    const t = fileTree(["src/a.ts", "src/b/c.ts", "README.md"]);
    expect(outline(t)).toEqual([
      "src/",
      "  b/",
      "    c.ts",
      "  a.ts",
      "README.md",
    ]);
    expect(t.dirs[0]!.dirs[0]!.files).toEqual(["src/b/c.ts"]);
    expect(t.dirs[0]!.dirs[0]!.path).toBe("src/b");
  });

  test("a folder whose only child is a folder shows as one, its names joined", () => {
    const t = fileTree([
      "web/app/ui/Tree.tsx",
      "web/app/ui/Review.tsx",
      "web/app/lib/tree.ts",
    ]);
    expect(outline(t)).toEqual([
      "web/app/",
      "  lib/",
      "    tree.ts",
      "  ui/",
      "    Review.tsx",
      "    Tree.tsx",
    ]);
    expect(t.dirs[0]!.path).toBe("web/app");
  });

  test("folders before files, each by name, case aside and numbers as numbers", () => {
    expect(
      outline(fileTree(["b.ts", "a.ts", "z/x.ts", "A/y.ts", "f10.ts", "f9.ts"]))
    ).toEqual([
      "A/",
      "  y.ts",
      "z/",
      "  x.ts",
      "a.ts",
      "b.ts",
      "f9.ts",
      "f10.ts",
    ]);
  });

  test("no paths, no folders", () => {
    expect(fileTree([])).toEqual({ name: "", path: "", dirs: [], files: [] });
  });
});

describe("iconFor: a path's icon in Charmed Icons, as VS Code picks it", () => {
  test("a file by its exact name first, before its extension", () => {
    expect(iconFor("package.json")).toBe("node");
    expect(iconFor("tsconfig.json")).toBe("typescript-config");
    expect(iconFor("bun.lock")).toBe("bun-lock");
    expect(iconFor("docker-compose.yml")).toBe("docker");
    expect(iconFor("data.json")).toBe("json");
  });

  test("else by the longest extension that matches", () => {
    expect(iconFor("index.d.ts")).toBe("typescript-def");
    expect(iconFor("files.test.ts")).toBe("test-blue");
    expect(iconFor("app.test.js")).toBe("test-yellow");
    expect(iconFor("index.ts")).toBe("typescript");
    expect(iconFor("Tree.tsx")).toBe("react-typescript");
    expect(iconFor("jquery.min.js")).toBe("javascript");
  });

  test("else the generic file icon", () => {
    expect(iconFor("notes.xyz")).toBe("_file");
    expect(iconFor("notes")).toBe("_file");
    expect(iconFor("notes.")).toBe("_file");
  });

  test("a dotfile by its name, else what follows the dot is its extension", () => {
    expect(iconFor(".gitignore")).toBe("git");
    expect(iconFor(".env.local")).toBe("config");
    expect(iconFor(".env")).toBe("config");
    expect(iconFor(".dockerignore")).toBe("docker");
  });

  test("names and extensions in any case", () => {
    expect(iconFor("README.md")).toBe("readme");
    expect(iconFor("Dockerfile")).toBe("docker");
    expect(iconFor("LICENSE")).toBe("license");
    expect(iconFor("MAIN.TS")).toBe("typescript");
    expect(iconFor("SRC", { folder: true })).toBe("folder_source");
  });

  test("a full path by its last part, and that part under its folder first", () => {
    expect(iconFor("web/app/README.md")).toBe("readme");
    expect(iconFor("src/types/index.d.ts")).toBe("typescript-def");
    expect(iconFor(".github/workflows/ci.yml")).toBe("workflow");
    expect(iconFor("deploy/ci.yml")).toBe("yaml");
    expect(iconFor(".vscode/settings.json")).toBe("vscode");
    expect(iconFor("src/settings.json")).toBe("json");
  });

  test("a folder by its name, closed or open; else the generic folder", () => {
    expect(iconFor("src", { folder: true })).toBe("folder_source");
    expect(iconFor("web/src", { folder: true, open: true })).toBe(
      "folder_source_open"
    );
    expect(iconFor(".github", { folder: true })).toBe("folder_github");
    expect(iconFor(".vscode", { folder: true })).toBe("folder_vscode");
    expect(iconFor("__tests__", { folder: true })).toBe("folder_test");
    expect(iconFor("stuff", { folder: true })).toBe("_folder");
    expect(iconFor("stuff", { folder: true, open: true })).toBe("_folder_open");
  });

  test("an icon outside the set gives way to the next rule, then the generic icon", () => {
    // The pack draws Vite's logo for it, Nim's for .nim and a models folder of its own, which the set leaves out
    expect(iconFor("vite.config.ts")).toBe("config");
    expect(iconFor("main.nim")).toBe("_file");
    expect(iconFor("models", { folder: true })).toBe("_folder");
  });

  test("every icon the tables name is drawn, an open folder too, in colors the stylesheet sets", async () => {
    const named = [
      file,
      folder,
      ...Object.keys(fileNames),
      ...Object.keys(fileExtensions),
      ...Object.keys(folderNames),
    ];
    const open = [folder, ...Object.keys(folderNames)].map((f) => `${f}_open`);
    for (const icon of [...named, ...open]) {
      expect(svgs[icon], icon).toMatch(/^<svg/);
    }
    // The whole sheet: styles.css with each of its parts in place of its @import
    const css = readFileSync(
      join(import.meta.dirname, "../styles.css"),
      "utf-8"
    ).replaceAll(/^@import "(\.\/.+)";$/gm, (_, f: string) =>
      readFileSync(join(import.meta.dirname, "..", f), "utf-8")
    );
    for (const [icon, svg] of Object.entries(svgs)) {
      for (const [, v] of svg.matchAll(/var\((--ci-[\w-]+)\)/g)) {
        expect(css, `${icon}: ${v}`).toContain(`${v}:`);
      }
    }
    expect(svgs.typescript).toContain("var(--ci-blue)");
  });
});

describe("kindOf and bytes: what a binary file is, in words", () => {
  test("a known type by its extension, else the extension; a size as a person reads it", () => {
    expect(kindOf("docs/plan.pdf")).toBe("PDF document");
    expect(kindOf("q3.XLSX")).toBe("Excel spreadsheet");
    expect(kindOf("art/logo.png")).toBe("PNG image");
    expect(kindOf("bin/tool.wasm")).toBe("WASM file");
    expect(kindOf("LICENSE")).toBe("Binary file");
    expect(bytes(0)).toBe("0 bytes");
    expect(bytes(1)).toBe("1 byte");
    expect(bytes(2048)).toBe("2.0 KB");
    expect(bytes(5 * 1024 * 1024 + 1)).toBe("5.0 MB");
  });
});

describe("opens: the files treefy hands to the OS's default app", () => {
  test("documents, sheets, decks, images, audio, video and fonts", () => {
    for (const p of [
      "docs/plan.pdf",
      "a/b.XLSX",
      "deck.pptx",
      "pic.png",
      "clip.mp4",
      "song.mp3",
      "f.woff2",
    ]) {
      expect(opens(p), p).toBe(true);
    }
  });

  test("never a program or a script, which the OS would run, nor an archive or a legacy Office file, which can carry them: by any case, after any other dot, or with no extension", () => {
    for (const p of [
      "setup.exe",
      "run.BAT",
      "a.cmd",
      "x.ps1",
      "tool.js",
      "x.vbs",
      "go.sh",
      "app.jar",
      "i.msi",
      "x.desktop",
      "x.lnk",
      "x.scr",
      "x.command",
      "x.app",
      "plan.pdf.exe",
      "Makefile",
      "bin/tool",
      "old.doc",
      "old.xls",
      "old.ppt",
      "x.rtf",
      "pack.zip",
      "a.tar.gz",
    ]) {
      expect(opens(p), p).toBe(false);
    }
  });
});

test("an image in Files: before and after side by side when modified or renamed, one side when added or deleted, the working tree's alone outside a change", () => {
  expect(imageSides("modified")).toEqual(["base", "head"]);
  expect(imageSides("renamed")).toEqual(["base", "head"]);
  expect(imageSides("added")).toEqual(["head"]);
  expect(imageSides("deleted")).toEqual(["base"]);
  expect(imageSides()).toEqual([undefined]);
  expect(kindOf("a.svg")).toBe("SVG image");
  expect(kindOf("a.avif")).toBe("AVIF image");
  expect(kindOf("a.bmp")).toBe("BMP image");
});

test("a file of a change opens on a side that has it: the one asked for, a deleted or moved-away one before it, an added one after", () => {
  const f = (path: string, status: FileChange["status"], from?: string) => ({
    path,
    status,
    hunks: [],
    ...(from && { from }),
  });
  const files = [
    f("src/pay.ts", "modified"),
    f("src/old.ts", "deleted"),
    f("src/new.ts", "added"),
    f("src/money.ts", "renamed", "src/cash.ts"),
  ];
  expect(sideIn(files, "src/pay.ts")).toBe("head");
  expect(sideIn(files, "src/pay.ts", "base")).toBe("base");
  expect(sideIn(files, "src/old.ts")).toBe("base");
  expect(sideIn(files, "src/new.ts", "base")).toBe("head");
  expect(sideIn(files, "src/cash.ts", "head")).toBe("base");
  expect(sideIn(files, "src/money.ts", "base")).toBe("head");
  expect(sideIn(files, "src/other.ts")).toBeUndefined();
  expect(sideIn(undefined, "src/pay.ts")).toBeUndefined();
});

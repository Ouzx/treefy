import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// A change bigger than any a person reads at once, for what a normal one hides: 1,500 files, 2,000 nodes, one file of 20,000 lines

const NODES = 2000;
const FILES = 1500;
const LINES = 20_000;

const pathOf = (i: number) => `src/shelf${i % 40}/book${i}.ts`;
const bookOf = (i: number, turn: number) =>
  Array.from(
    { length: 12 },
    (_, k) =>
      `export const page${i}x${k} = (at: number) => at * ${k === 5 ? turn + k : k};`
  ).join("\n");
/** A changed line in every hundred. */
const longOf = (turn: number) =>
  Array.from(
    { length: LINES },
    (_, k) =>
      `export const row${k} = { id: ${k}, at: ${k % 100 === 50 ? k + turn : k}, note: "row ${k} of the catalog" };`
  ).join("\n");
/** 40 shelves of 49 books each; the first thousand books name their file, so a third of the files is Everything else. */
const treeOf = (now: string) => {
  const shelves = 40;
  const books = NODES / shelves - 1;
  return [
    "Library: every book, by its shelf",
    ...Array.from({ length: shelves }, (_, s) => {
      const end = s === shelves - 1;
      return [
        `${end ? "└──" : "├──"} shelf ${s} → holds its books${now}`,
        ...Array.from({ length: books }, (_, b) => {
          const i = (s * books + b) % 1000;
          return `${end ? "    " : "│   "}${b === books - 1 ? "└──" : "├──"} book ${s}-${b} → is lent out${now}, then put back → ${pathOf(i)}`;
        }),
      ];
    }).flat(),
  ].join("\n");
};
const doc = (title: string, tree: string) =>
  `# ${title}\n\n\`\`\`tree\n${tree}\n\`\`\`\n`;

/** Its branches, and what each changes. */
export const SIZES = {
  files: "1,500 files",
  nodes: "2,000 nodes",
  long: "20,000 lines",
} as const;

/** Makes the repo in an empty folder: main, and a branch for each size. */
export function large(dir: string) {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], {
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Ada",
        GIT_AUTHOR_EMAIL: "ada@example.com",
        GIT_COMMITTER_NAME: "Ada",
        GIT_COMMITTER_EMAIL: "ada@example.com",
      },
      maxBuffer: Infinity,
      stdio: ["ignore", "pipe", "pipe"],
    });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `${text}\n`);
  };
  const commit = (subject: string) => {
    git("add", "-A");
    git("-c", "core.hooksPath=/dev/null", "commit", "-qm", subject);
  };
  mkdirSync(dir, { recursive: true });
  git("init", "-q", "-b", "main");
  for (let i = 0; i < FILES; i++) {
    write(pathOf(i), bookOf(i, 0));
  }
  write("src/catalog.ts", longOf(0));
  write("docs/library.md", doc("Library", treeOf("")));
  write(
    "docs/catalog.md",
    doc("Catalog", "Catalog: a row a book → src/catalog.ts")
  );
  write(
    "docs/index.md",
    doc(
      "Attic",
      "Attic: what is kept, and where\n├── library → [[docs/library]]\n└── catalog → [[docs/catalog]]"
    )
  );
  commit("chore: the attic");
  const branch = (name: string, change: () => void) => {
    git("checkout", "-q", "main");
    git("checkout", "-q", "-b", name);
    change();
    commit(`feat: ${name}`);
  };
  branch("wt/files", () => {
    for (let i = 0; i < FILES; i++) {
      write(pathOf(i), bookOf(i, 7));
    }
  });
  branch("wt/nodes", () =>
    write("docs/library.md", doc("Library", treeOf(" now")))
  );
  branch("wt/long", () => write("src/catalog.ts", longOf(9)));
  git("checkout", "-q", "main");
}

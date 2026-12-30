// bun scripts/preview/shoebox.ts <folder>: makes <folder>/shoebox, the site's made-up photo backup as a workspace, for the README's
// pictures (apps/web/scripts/capture.ts): two repos beside each other, a feature with a PR in both, one stacked on it, a draft and a
// merged one, what their agents wrote of them, and a review session; and <folder>/gh, a stand-in that lists those PRs. Prints both.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { io } from "../../apps/local/shared/io.ts";
import {
  home,
  saveNote,
  savePrereview,
  saveTaskLine,
  saveTour,
} from "../../apps/local/shared/notes.ts";

type Files = Record<string, string>;

const HOUR = 3_600_000;
// When this run began
const now = performance.timeOrigin;
const ago = (hours: number) => new Date(now - hours * HOUR).toISOString();

const fence = (kind: string, text: string) =>
  `\`\`\`${kind}\n${text.trim()}\n\`\`\`\n`;
const doc = (title: string, tree: string, words = "") =>
  `# ${title}\n\n${fence("tree", tree)}${words && `\n${words.trim()}\n`}`;

/** The phone's repo: `patient` once its retries wait, `shown` once it draws how far an upload is. */
const phone = (patient: boolean, shown: boolean): Files => ({
  "docs/index.md": doc(
    "phone",
    `
phone: the app that backs your photos up
├── Uploads → [[docs/uploads]]
├── Retries → [[docs/retries]]
└── The gallery → src/gallery.ts#gallery
      newest first, a day at a time`
  ),
  "docs/retries.md": doc(
    "Retries",
    patient
      ? `
Legend: ① must read
Retries: a failed send waits, then tries again
├── 1. wait twice as long each time → src/retry.ts#delay
│     a second at first, thirty at most
├── 2. try again → src/retry.ts#retry
│   └── ① offline → wait for the network, spend no try → src/net.ts#online
└── 3. give up after five tries → src/retry.ts#TRIES`
      : `
Legend: ① must read
Retries: a failed send waits, then tries again
├── 1. wait a second → src/retry.ts#retry
├── 2. try again → src/retry.ts#retry
└── 3. give up after five tries → src/retry.ts#TRIES`,
    patient
      ? `
## wait twice as long each time

A tunnel lasts longer than five seconds, so a second's wait spent all five tries in it. Doubling it covers a minute, and the cap keeps a phone that is back from waiting for nothing.`
      : ""
  ),
  "docs/uploads.md": doc(
    "Uploads",
    `
Upload job: send each batch of new photos while the phone is awake
├── 1. pick the batch → src/upload.ts#nextBatch
│     newest first, twenty at most
├── 2. send it → src/upload.ts#send
${
  patient
    ? `│   ├── ask the server how much of it has arrived → src/upload.ts#arrived
│   │     and go on from there, not from the first byte
`
    : ""
}│   └── it fails → by the rules for that ← see [[docs/retries]]
${
  shown
    ? `├── 3. show how far it is → src/progress.ts#progress
│     drawn once a second, however fast it goes
└── mark them backed up → src/upload.ts#markDone`
    : `└── mark them backed up → src/upload.ts#markDone`
}`
  ),
  "src/gallery.ts": `import type { Photo } from "./photo";

/** The photos of each day, the newest day first. */
export function gallery(photos: Photo[]) {
  return Map.groupBy(
    photos.toSorted((a, b) => b.taken - a.taken),
    (photo) => new Date(photo.taken).toDateString()
  );
}
`,
  "src/net.ts": `/** Whether the phone has a network, as its system says. */
export const connected = () => navigator.onLine;
${
  patient
    ? `
/** Once the phone has a network: at once when it has one now. */
export function online(): Promise<void> {
  if (connected()) {
    return Promise.resolve();
  }
  return new Promise((done) =>
    addEventListener("online", () => done(), { once: true })
  );
}
`
    : ""
}`,
  "src/photo.ts": `export interface Photo {
  id: string;
  taken: number;
  bytes: Blob;
  backedUp?: boolean;
}
`,
  "src/retry.ts": patient
    ? `import { online } from "./net";

export const TRIES = 5;
const FIRST = 1000;
const MOST = 30_000;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** How long to wait after a try: twice as long each time, 30 s at most. */
export const delay = (attempt: number) =>
  Math.min(FIRST * 2 ** (attempt - 1), MOST);

/** Runs a send until it works, five tries at most; none is spent while the phone is offline. */
export async function retry<T>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    await online();
    try {
      return await send();
    } catch (error) {
      if (attempt === TRIES) {
        throw error;
      }
      await sleep(delay(attempt));
    }
  }
}
`
    : `export const TRIES = 5;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Runs a send until it works, five tries at most. */
export async function retry<T>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (attempt === TRIES) {
        throw error;
      }
      await sleep(1000);
    }
  }
}
`,
  "src/upload.ts": `import type { Photo } from "./photo";
${shown ? 'import { progress } from "./progress";\n' : ""}import { retry } from "./retry";

const BATCH = 20;

/** The next photos to send: the newest that aren't backed up. */
export const nextBatch = (photos: Photo[]) =>
  photos
    .filter((photo) => !photo.backedUp)
    .toSorted((a, b) => b.taken - a.taken)
    .slice(0, BATCH);
${
  patient
    ? `
/** How many of a photo's bytes the server has from a send that broke off. */
export async function arrived(photo: Photo): Promise<number> {
  const answer = await fetch(\`/photos/\${photo.id}\`, { method: "HEAD" });
  return Number(answer.headers.get("upload-offset") ?? 0);
}

/** Sends a photo, from where the last try broke off. */
export const send = (photo: Photo) =>
  retry(async () => {
    const from = await arrived(photo);
    console.debug("[upload]", photo.id, "from", from);
    await fetch(\`/photos/\${photo.id}\`, {
      method: "PATCH",
      headers: { "upload-offset": String(from) },
      body: ${shown ? "progress(photo.bytes.slice(from))" : "photo.bytes.slice(from)"},
    });
  });
`
    : `
/** Sends a photo, whole. */
export const send = (photo: Photo) =>
  retry(() =>
    fetch(\`/photos/\${photo.id}\`, { method: "PUT", body: photo.bytes })
  );
`
}
export function markDone(batch: Photo[]) {
  for (const photo of batch) {
    photo.backedUp = true;
  }
}
`,
  ...(patient && {
    "src/retry.test.ts": `import { expect, test } from "vitest";

import { delay } from "./retry";

test("each wait is twice the one before, 30 s at most", () => {
  expect([1, 2, 3, 6].map(delay)).toEqual([1000, 2000, 4000, 30_000]);
});
`,
  }),
  ...(shown && {
    "src/progress.ts": `const EACH = 1000;

/** The bytes as they go, the bar redrawn once a second. */
export function progress(bytes: Blob) {
  let sent = 0;
  let drawn = 0;
  return bytes.stream().pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        sent += chunk.length;
        if (Date.now() - drawn > EACH) {
          drawn = Date.now();
          postMessage({ sent, of: bytes.size });
        }
        out.enqueue(chunk);
      },
    })
  );
}
`,
  }),
});

/** The server's repo: `patient` once an upload goes on where it broke off, `thumbs` once a worker makes its thumbnails. */
const server = (patient: boolean, thumbs: boolean): Files => ({
  "docs/index.md": doc(
    "backup",
    `
backup: keeps the photos, and gives them back
├── Receiving a photo → [[docs/receive]]
└── Thumbnails → src/thumbs.ts#thumbnail
      ${thumbs ? "made on a worker, once the photo is whole" : "made as the photo comes in"}`
  ),
  "docs/receive.md": doc(
    "Receiving a photo",
    `
Legend: ① must read
A photo from the phone: kept once it is whole
├── 1. ① its sender owns the album → else 403 → src/receive.ts#allowed
${
  patient
    ? `├── 2. HEAD → how many bytes are here already → src/resume.ts#offset
│     none of a photo never seen
├── 3. PATCH → the rest is added → src/receive.ts#receive
│   └── ① it starts elsewhere than we stopped → 409, and nothing is written → src/receive.ts#receive
└── whole → moved into the album → src/receive.ts#keep`
    : `├── 2. PUT → its bytes are written → src/receive.ts#receive
└── whole → moved into the album → src/receive.ts#keep`
}`,
    patient
      ? `
## it starts elsewhere than we stopped

Two sends of one photo at a time would write over each other. The phone asks again where to start.`
      : ""
  ),
  "src/receive.ts": `import { append, move } from "./disk";
${patient ? 'import { offset } from "./resume";\n' : ""}import type { Session } from "./session";

/** Whether the sender may put photos in the album. */
export const allowed = (session: Session, album: string) =>
  session.albums.includes(album);

${
  patient
    ? `/** Adds the rest of a photo, from where the last try broke off. */
export async function receive(id: string, request: Request) {
  const from = Number(request.headers.get("upload-offset"));
  if (from !== (await offset(id))) {
    return new Response("starts elsewhere", { status: 409 });
  }
  const size = await append(id, request.body!);
  return new Response(null, {
    status: 204,
    headers: { "upload-offset": String(size) },
  });
}`
    : `/** Writes a photo, whole. */
export async function receive(id: string, request: Request) {
  await append(id, request.body!);
  return new Response(null, { status: 204 });
}`
}

/** Moves a whole photo from the drafts into its album. */
export const keep = (id: string, album: string) =>
  move(\`drafts/\${id}\`, \`albums/\${album}/\${id}\`);
`,
  "src/disk.ts": `import { createWriteStream } from "node:fs";
import { rename, stat } from "node:fs/promises";

/** Adds bytes to a draft, and says how many it has. */
export async function append(id: string, body: ReadableStream) {
  const file = createWriteStream(\`drafts/\${id}\`, { flags: "a" });
  for await (const chunk of body) {
    file.write(chunk);
  }
  await new Promise((done) => file.end(done));
  return (await stat(\`drafts/\${id}\`)).size;
}

export const move = rename;
`,
  "src/session.ts": `export interface Session {
  who: string;
  albums: string[];
}
`,
  "src/thumbs.ts": thumbs
    ? `import { Worker } from "node:worker_threads";

const worker = new Worker("./thumbs.worker.js");

/** Asks the worker for a photo's thumbnail: a big one no longer holds up the next upload. */
export const thumbnail = (id: string) => worker.postMessage({ id, wide: 320 });
`
    : `import sharp from "sharp";

/** A photo's thumbnail, 320 px wide. */
export const thumbnail = (id: string) =>
  sharp(\`drafts/\${id}\`).resize(320).toFile(\`thumbs/\${id}.webp\`);
`,
  ...(patient && {
    "src/resume.ts": `import { stat } from "node:fs/promises";

/** How many of a photo's bytes are here: none of one never seen. */
export const offset = (id: string) =>
  stat(\`drafts/\${id}\`).then(
    (draft) => draft.size,
    () => 0
  );
`,
  }),
});

/** A PR to be: its repo, branch and base, its files as the branch leaves them. */
interface Change {
  repo: "phone" | "backup";
  number: number;
  branch: string;
  base?: string;
  title: string;
  files: Files;
  hours: number;
  state?: "OPEN" | "MERGED";
  draft?: true;
  failing?: true;
  approved?: true;
}
const PATIENT = "wt/patient-uploads";
const PROGRESS = "wt/upload-progress";
const THUMBS = "wt/thumbnails";
const changes: Change[] = [
  {
    branch: "wt/gallery-days",
    files: {
      "src/gallery.test.ts": `import { expect, test } from "vitest";

import { gallery } from "./gallery";

test("no photos, no days", () => {
  expect(gallery([]).size).toBe(0);
});
`,
    },
    hours: 70,
    number: 36,
    repo: "phone",
    state: "MERGED",
    title: "Group the gallery by day",
  },
  {
    approved: true,
    branch: PATIENT,
    files: server(true, false),
    hours: 9,
    number: 18,
    repo: "backup",
    title: "Say how much of a photo has arrived",
  },
  {
    branch: PATIENT,
    files: phone(true, false),
    hours: 8,
    number: 41,
    repo: "phone",
    title: "Wait longer after each failed send",
  },
  {
    base: PATIENT,
    branch: PROGRESS,
    failing: true,
    files: phone(true, true),
    hours: 3,
    number: 42,
    repo: "phone",
    title: "Show how far an upload is",
  },
  {
    branch: THUMBS,
    draft: true,
    files: server(false, true),
    hours: 26,
    number: 17,
    repo: "backup",
    title: "Make thumbnails on a worker",
  },
];

/** What the stand-in gh answers, from the JSON beside it. */
const GH = `#!/bin/sh
here=$(dirname "$0")
repo=$(basename "$(git config --get remote.origin.url)" .git)
case "$1 $2" in
  "pr list")
    case "$*" in *"--state open"*) cat "$here/$repo.open.json" ;; *) cat "$here/$repo.all.json" ;; esac ;;
  "pr view")
    name=$(printf %s "$3" | tr / _); cat "$here/$repo.pr.$name.json" 2>/dev/null || { echo "no pull requests found" >&2; exit 1; } ;;
  "repo view")
    echo '{"viewerDefaultMergeMethod":"SQUASH","mergeCommitAllowed":true,"squashMergeAllowed":true,"rebaseMergeAllowed":true}' ;;
  "api graphql")
    echo '{"data":{"repository":{"open":{"totalCount":2},"merged":{"totalCount":1},"closed":{"totalCount":0}}}}' ;;
  *) echo "gh: not in the sample: $*" >&2; exit 1 ;;
esac
`;

const out = path.resolve(process.argv[2] ?? "");
if (!process.argv[2] || existsSync(path.join(out, "shoebox"))) {
  console.error(
    "usage: bun scripts/preview/shoebox.ts <folder>, which holds no shoebox yet"
  );
  process.exit(2);
}
const [top, origins, gh] = ["shoebox", "origins", "gh"].map((name) =>
  path.join(out, name)
) as [string, string, string];
for (const dir of [origins, gh]) {
  mkdirSync(dir, { recursive: true });
}
writeFileSync(path.join(gh, "gh"), GH, { mode: 0o755 });

const git = (dir: string, hours: number, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-C",
      dir,
      "-c",
      "protocol.file.allow=always",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    {
      encoding: "utf-8",
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: ago(hours),
        GIT_AUTHOR_EMAIL: "robin@example.com",
        GIT_AUTHOR_NAME: "Robin Ash",
        GIT_COMMITTER_DATE: ago(hours),
        GIT_COMMITTER_EMAIL: "robin@example.com",
        GIT_COMMITTER_NAME: "Robin Ash",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  ).trim();
const write = (dir: string, files: Files) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
};
const commit = (dir: string, hours: number, files: Files, message: string) => {
  write(dir, files);
  git(dir, hours, "add", "-A");
  git(dir, hours, "commit", "-qm", message);
};
/** A repo with an origin of its own, cloned to `at`. */
const repo = (name: string, at: string) => {
  const origin = path.join(origins, `${name}.git`);
  git(out, 0, "init", "-q", "--bare", "-b", "main", origin);
  git(out, 0, "clone", "-q", origin, at);
  return at;
};

/** The main branch of each, in steps, so Overview has commits to show. */
const starts: Record<Change["repo"], [Files, [string, string, string]]> = {
  phone: [
    phone(false, false),
    [
      "feat: back up new photos, twenty at a time",
      "docs: the upload's flow, and its retries",
      "fix: a photo taken twice is sent once",
    ],
  ],
  backup: [
    server(false, false),
    [
      "feat: keep a photo once it is whole",
      "docs: receiving a photo, step by step",
      "fix: an album's owner alone adds to it",
    ],
  ],
};
for (const [name, [files, subjects]] of Object.entries(starts)) {
  const at = repo(name, path.join(out, `${name}-seed`));
  const [docs, code] = [true, false].map((want) =>
    Object.fromEntries(
      Object.entries(files).filter(
        ([file]) => file.startsWith("docs/") === want
      )
    )
  ) as [Files, Files];
  commit(at, 200, code, subjects[0]);
  commit(at, 170, docs, subjects[1]);
  commit(at, 120, { "README.md": `# ${name}\n` }, subjects[2]);
  git(at, 0, "push", "-q", "origin", "HEAD:main");
}
repo("shoebox", top);
commit(
  top,
  210,
  {
    ".gitignore": "worktrees/\n",
    "docs/index.md": doc(
      "shoebox",
      `
shoebox: your photos, backed up from your phone to a computer at home
├── The phone → [[phone/docs/index]]
└── The server → [[backup/docs/index]]`
    ),
  },
  "docs: the root tree of both repos"
);
for (const name of ["phone", "backup"]) {
  git(
    top,
    0,
    "submodule",
    "--quiet",
    "add",
    path.join(origins, `${name}.git`),
    name
  );
}
git(top, 100, "commit", "-qam", "chore: the phone and the server");
git(top, 0, "push", "-q", "origin", "HEAD:main");

const listed: Record<string, Record<string, unknown>[]> &
  Record<Change["repo"], Record<string, unknown>[]> = {
  backup: [],
  phone: [],
  shoebox: [],
};
for (const c of changes) {
  const at = path.join(top, c.repo);
  const open = c.state !== "MERGED";
  git(at, 0, "checkout", "-q", "-B", c.branch, c.base ?? "main");
  commit(at, c.hours, c.files, `feat: ${c.title.toLowerCase()}`);
  git(at, 0, "push", "-q", "-u", "origin", c.branch);
  const stat = git(
    at,
    0,
    "diff",
    "--numstat",
    `${c.base ?? "main"}...${c.branch}`
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"));
  const sum = (k: number) => stat.reduce((n, row) => n + Number(row[k]), 0);
  const pr = {
    additions: sum(0),
    author: { login: "robin" },
    autoMergeRequest: null,
    baseRefName: c.base ?? "main",
    body: "",
    closedAt: open ? null : ago(c.hours - 2),
    comments: [],
    createdAt: ago(c.hours),
    deletions: sum(1),
    files: stat.map((row) => ({ path: row.at(-1) })),
    headRefName: c.branch,
    headRefOid: git(at, 0, "rev-parse", c.branch),
    isCrossRepository: false,
    isDraft: c.draft === true,
    labels: [],
    mergeStateStatus: c.approved ? "CLEAN" : "BLOCKED",
    mergeable: "MERGEABLE",
    mergedAt: open ? null : ago(c.hours - 2),
    number: c.number,
    reviewDecision: c.approved ? "APPROVED" : "REVIEW_REQUIRED",
    state: open ? "OPEN" : "MERGED",
    statusCheckRollup: ["lint", "test", "build"].map((name) => ({
      conclusion: c.failing && name === "test" ? "FAILURE" : "SUCCESS",
      detailsUrl: `https://github.com/example/${c.repo}/actions`,
      name,
      status: "COMPLETED",
    })),
    title: c.title,
    updatedAt: ago(c.hours),
    url: `https://github.com/example/${c.repo}/pull/${c.number}`,
  };
  listed[c.repo].push(pr);
  for (const name of [c.number, c.branch.replaceAll("/", "_")]) {
    writeFileSync(
      path.join(gh, `${c.repo}.pr.${name}.json`),
      JSON.stringify(pr)
    );
  }
  git(at, 0, "checkout", "-q", "main");
}
for (const [name, prs] of Object.entries(listed)) {
  const put = (kind: string, list: unknown[]) =>
    writeFileSync(path.join(gh, `${name}.${kind}.json`), JSON.stringify(list));
  put(
    "open",
    prs.filter((pr) => pr.state === "OPEN")
  );
  put("all", prs);
}

const { store } = await home(io, top);
const entry = `branch:${PATIENT}`;
const line = (
  branch: string,
  title: string,
  says: string,
  after: string[] = []
) =>
  saveTaskLine(store, {
    after,
    entry: `branch:${branch}`,
    repos: ["backup", "phone"],
    says,
    title,
    written: ago(2),
  });
line(
  PATIENT,
  "Patient uploads",
  "A photo that breaks off in a tunnel goes on from there, and no try is spent offline."
);
line(
  PROGRESS,
  "Upload progress",
  "A bar shows how much of a photo has arrived.",
  [PATIENT]
);
line(
  THUMBS,
  "Thumbnail worker",
  "A big photo's thumbnail no longer holds up the next upload."
);
saveTour(store, {
  entry,
  intro:
    "The server says what it has first, then the phone goes on from there, then how long it waits between tries.",
  steps: [
    {
      at: {
        doc: "backup/docs/receive.md",
        node: "HEAD",
      },
      text: "The phone asks this before each try. A photo never seen has none, and no error.",
      title: "What has arrived already",
    },
    {
      at: {
        doc: "backup/docs/receive.md",
        node: "it starts elsewhere than we stopped",
      },
      text: "Check that nothing is written before the two are compared: a second send must not mix into the first.",
      title: "Two sends of one photo",
    },
    {
      at: { file: "phone/src/upload.ts", lines: [14, 33] },
      text: "`send` asks on every try, not once, as each one may have added some.",
      title: "The phone goes on from there",
    },
    {
      at: {
        doc: "phone/docs/retries.md",
        node: "wait twice as long each time",
      },
      text: "1, 2, 4 and 8 seconds: the five tries cover a tunnel now. Is 30 s the right cap for a phone in a pocket?",
      title: "How long it waits",
    },
    {
      at: { file: "phone/src/net.ts", lines: [4, 12] },
      text: "No try is spent while the phone says it's offline.",
      title: "No network, no try",
    },
  ],
  title: "Uploads that survive a tunnel",
  written: ago(7),
});
savePrereview(store, {
  entry,
  steps: [
    {
      at: {
        doc: "backup/docs/receive.md",
        node: "it starts elsewhere than we stopped",
      },
      call: "✗",
      text: "Two requests can both pass this check before either writes. Lock the draft while it's added to.",
      title: "Checked, then written, with nothing held between",
    },
    {
      at: { file: "phone/src/retry.ts", lines: [10, 12] },
      call: "?",
      text: "Every phone waits the same time, so a server that comes back is asked by all of them at once.",
      title: "No jitter in the wait",
    },
    {
      at: { file: "phone/src/net.ts", lines: [4, 12] },
      call: "✓",
      text: "The listener goes after it's called once.",
      title: "Waiting for the network",
    },
  ],
  title: "A fresh look at both repos",
  written: ago(6),
});
const session = "shoebox-review";
for (const [id, kind, at, text, reply] of [
  [
    "n1",
    "question",
    { doc: "phone/docs/retries.md", node: "give up after five tries" },
    "Does a photo that gave up come back with the next batch?",
    "Yes: it's never marked backed up, so nextBatch picks it again.",
  ],
  [
    "n2",
    "must-fix",
    { file: "phone/src/upload.ts", lines: [25, 25] },
    "A debug line left in. Take it out before the merge.",
    undefined,
  ],
  [
    "n3",
    "fyi",
    { doc: "backup/docs/receive.md", node: "whole" },
    "The album page reads this folder too, from next week on.",
    undefined,
  ],
] as const) {
  saveNote(store, {
    at: at as never,
    created: ago(5),
    entry,
    id,
    kind,
    session,
    text,
    ...(reply && { reply, resolved: ago(4) }),
  } as never);
}
console.log(JSON.stringify({ gh, store, top }));

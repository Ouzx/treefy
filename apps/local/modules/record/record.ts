import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import type { Recorded } from "../../app/types";

// How you use treefy, written down while you ask for it, for you to read (ADR-138): a line of JSON an event, on this computer alone

/** The file's size at most, in bytes; past it the oldest lines go, down to four fifths. */
export const CAP = 5_000_000;

const at = (name: string) =>
  join(
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
    "treefy",
    name
  );
const file = () => at("usage.jsonl");
/** Records while this file is there, for every app of yours, whatever its port. */
const flag = () => at("usage.on");
/** What the page makes the ids of changes, nodes and files with: with the file alone, none can be matched to a name. */
const secret = () => at("usage.key");

const NAME = /^[a-z][\w>-]{0,60}$/i;
const ID = /^[a-z0-9]{4,16}$/;
const PAGE = /^(overview|review|wizard|prs|files|docs|diff|draw)$/;
const WAY = /^(back|forward)$/;
const number = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const text = (re: RegExp) => (v: unknown) =>
  typeof v === "string" && re.test(v);
const bool = (v: unknown) => typeof v === "boolean";
const KIND = /^(must-fix|question|fyi|btw)$/;
const ON = /^(node|lines|file|doc|pr|description|message|words|none)$/;
type Check = (v: unknown) => boolean;
/** What each event holds, by its type: every key it may have, `?` after one it may lack. Nothing else is written, so no words are. */
const SHAPES: Record<string, Record<string, Check>> = {
  start: { "version?": text(/^\d+\.\d+\.\d+[\w.-]{0,20}$/) },
  time: { ms: number, "change?": text(ID) },
  page: {},
  press: { what: text(NAME), by: text(/^(mouse|key)$/) },
  key: { what: text(NAME) },
  open: {
    kind: text(/^(change|node|file|step)$/),
    "change?": text(ID),
    "id?": text(ID),
    "n?": number,
  },
  size: {
    change: text(ID),
    files: number,
    lines: number,
    flows: number,
    flags: number,
  },
  check: {
    change: text(ID),
    on: bool,
    by: text(/^(node|change|file|all)$/),
    n: number,
  },
  verdict: { change: text(ID), to: text(/^(approved|changes|none)$/) },
  note: {
    "change?": text(ID),
    "kind?": text(KIND),
    on: text(ON),
    images: number,
  },
  history: { way: text(WAY) },
  menu: { what: text(NAME), picked: bool, ms: number },
  search: {
    where: text(NAME),
    chars: number,
    found: number,
    picked: bool,
    "rank?": number,
  },
  error: {
    name: text(/^[A-Z][A-Za-z]{0,40}$/),
    "place?": text(/^[\w-]+(\.[\w-]+)*\.js:\d+:\d+$/),
  },
};
const COMMON: Record<string, Check> = {
  at: text(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
  s: text(ID),
  page: text(PAGE),
  t: (v) => typeof v === "string" && Object.hasOwn(SHAPES, v),
};

/** Whether something is an event as the page writes one. */
export function isUsed(x: unknown): boolean {
  if (typeof x !== "object" || x === null || Array.isArray(x)) {
    return false;
  }
  const e = x as Record<string, unknown>;
  if (!COMMON.t!(e.t)) {
    return false;
  }
  const shape = { ...COMMON, ...SHAPES[e.t as string] };
  const keys = Object.keys(shape).map((k) => k.replace("?", ""));
  return (
    Object.keys(e).every((k) => keys.includes(k)) &&
    Object.entries(shape).every(([k, ok]) => {
      const v = e[k.replace("?", "")];
      return v === undefined ? k.endsWith("?") : ok(v);
    })
  );
}

/** Whether it records, and how much; while it does, the ids' secret too, made as it's first asked for and kept till the record is deleted. */
export function recorded(): Recorded {
  const on = existsSync(flag());
  if (on && !existsSync(secret())) {
    writeFileSync(secret(), randomBytes(32).toString("base64url"), {
      mode: 0o600,
    });
  }
  return {
    on,
    path: file(),
    bytes: existsSync(file()) ? statSync(file()).size : 0,
    ...(on && { secret: readFileSync(secret(), "utf-8") }),
  };
}

export function setRecorded(on: boolean) {
  if (on) {
    mkdirSync(dirname(flag()), { recursive: true });
    writeFileSync(flag(), "", { mode: 0o600 });
  } else {
    rmSync(flag(), { force: true });
  }
  return recorded();
}

/** Writes events after the ones there, the file only yours to read; past its cap, the oldest go. */
export function record(events: readonly unknown[]) {
  const path = file();
  appendFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""), {
    mode: 0o600,
  });
  chmodSync(path, 0o600);
  if (statSync(path).size > CAP) {
    const all = readFileSync(path, "utf-8");
    const from = all.indexOf("\n", all.length - CAP * 0.8) + 1;
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, all.slice(from), { mode: 0o600 });
    renameSync(temp, path);
  }
}

/** Deletes it, its secret too: what's recorded next can't be joined with what was. */
export function dropRecorded() {
  rmSync(file(), { force: true });
  rmSync(secret(), { force: true });
}

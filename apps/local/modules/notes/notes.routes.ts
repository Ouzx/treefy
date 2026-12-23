import { IMAGE_CAP, imageType, KINDS_OF_NOTE } from "../../app/types";
import type { Note, NoteKind } from "../../app/types";
import { safe } from "../../shared/data";
import { fail, imageSent, ISO, PR } from "../../shared/http";
import type { Ask } from "../../shared/http";
import {
  activate,
  active,
  deleteNote,
  doubts,
  ID,
  IMAGE,
  imageAt,
  imageFolder,
  noteById,
  notes,
  renameSession,
  message,
  prereview,
  saveImage,
  saveNote,
  sessions,
  setResolved,
  tour,
  tourIn,
} from "../../shared/notes";
import type { Repo } from "../repos/repo";

/** Where in the app a note was written: the views and the tours, and what each keeps of it. */
const WRITTEN_IN = [
  "overview",
  "review",
  "wizard",
  "files",
  "docs",
  "prs",
  "diff",
  "tour",
];
const FROM_KEYS = [
  "view",
  "entry",
  "mode",
  "doc",
  "node",
  "file",
  "hunk",
  "side",
  "line",
  "to",
  "symbol",
  "commits",
  "step",
  "pr",
  "tour",
  "label",
];

/** Why a request's body is no Note, or undefined when it is one: no key it doesn't know, each of its type and in its bounds, the anchor's paths in the repo. */
function flaw(x: unknown): string | undefined {
  const object = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const string = (v: unknown, max = Infinity): v is string =>
    typeof v === "string" && v.length <= max;
  const date = (v: unknown) =>
    string(v) && ISO.test(v) && !Number.isNaN(Date.parse(v));
  if (!object(x)) {
    return "a note is a JSON object";
  }
  // Where in the app it was written: a view or a tour, what it showed, and the part in words (packages/core/src/notes.ts#NoteFrom)
  const written = (f: unknown, name: string): string | undefined => {
    if (!object(f)) {
      return `${name} is an object`;
    }
    const extra = Object.keys(f).filter((k) => !FROM_KEYS.includes(k));
    if (extra.length) {
      return `a note has no ${extra.map((k) => `${name}.${k}`).join(", ")}`;
    }
    if (!WRITTEN_IN.includes(f.view as string)) {
      return `${name}.view is ${WRITTEN_IN.join(", ")}`;
    }
    for (const [k, max] of [
      ["label", 200],
      ["entry", 512],
      ["node", 200],
      ["symbol", 500],
      ["commits", 200],
      ["tour", 100],
    ] as const) {
      if (
        (f[k] !== undefined || k === "label") &&
        !(string(f[k], max) && f[k] !== "")
      ) {
        return `${name}.${k} is 1 to ${max} characters`;
      }
    }
    for (const k of ["doc", "file"]) {
      if (f[k] !== undefined && !(string(f[k]) && safe(f[k]))) {
        return `${name}.${k} is a path in the repo`;
      }
    }
    for (const [k, least] of [
      ["hunk", -1],
      ["step", 0],
      ["line", 1],
      ["to", 1],
    ] as const) {
      const n = f[k];
      if (n !== undefined && !(Number.isInteger(n) && (n as number) >= least)) {
        return `${name}.${k} is a whole number from ${least}`;
      }
    }
    if (
      f.mode !== undefined &&
      !["split", "map", "flags", "pr"].includes(f.mode as string)
    ) {
      return `${name}.mode is split, map, flags or pr`;
    }
    if (f.side !== undefined && f.side !== "base" && f.side !== "head") {
      return `${name}.side is base or head`;
    }
    if (f.pr !== undefined && !(string(f.pr) && PR.test(f.pr))) {
      return `${name}.pr is a PR, pr:<number>, or a branch, branch:<name>`;
    }
    return undefined;
  };
  // A place: a node, lines of a file, a PR, a change's text (its PR's description, its review message), the words picked there, and where in the app it was added
  const place = (at: unknown, name: string): string | undefined => {
    if (!object(at)) {
      return `${name} is an object`;
    }
    const extra = Object.keys(at).filter(
      (k) =>
        ![
          "doc",
          "node",
          "file",
          "lines",
          "symbol",
          "pr",
          "repo",
          "text",
          "quote",
          "from",
        ].includes(k)
    );
    if (extra.length) {
      return `a note has no ${extra.map((k) => `${name}.${k}`).join(", ")}`;
    }
    if (at.from !== undefined) {
      const why = written(at.from, `${name}.from`);
      if (why) {
        return why;
      }
    }
    for (const k of ["doc", "node", "file", "symbol"]) {
      if (at[k] !== undefined && !string(at[k])) {
        return `${name}.${k} is a string`;
      }
    }
    for (const k of ["doc", "file"]) {
      if (at[k] !== undefined && !safe(at[k] as string)) {
        return `${name}.${k} is not a path in the repo`;
      }
    }
    if (at.pr !== undefined && !(string(at.pr) && PR.test(at.pr))) {
      return `${name}.pr is a PR, pr:<number>, or a branch, branch:<name>`;
    }
    if (at.repo !== undefined && !(string(at.repo) && safe(at.repo) && at.pr)) {
      return `${name}.repo is the path of the repo ${name}.pr is in`;
    }
    if (
      at.text !== undefined &&
      at.text !== "description" &&
      at.text !== "message"
    ) {
      return `${name}.text is description or message`;
    }
    if (at.quote !== undefined && !string(at.quote, 20_000)) {
      return `${name}.quote is at most 20000 characters`;
    }
    const l = at.lines;
    if (
      l !== undefined &&
      !(
        Array.isArray(l) &&
        l.length === 2 &&
        l.every(Number.isInteger) &&
        l[0] >= 1 &&
        l[1] >= l[0]
      )
    ) {
      return `${name}.lines is [first, last], from line 1`;
    }
    return undefined;
  };
  const unknown = Object.keys(x).filter(
    (k) =>
      ![
        "id",
        "session",
        "entry",
        "at",
        "refs",
        "text",
        "images",
        "created",
        "resolved",
        "reply",
        "kind",
        "suggest",
        "from",
        "edited",
      ].includes(k)
  );
  if (unknown.length) {
    return `a note has no ${unknown.join(", ")}`;
  }
  // A note sent again carries the mark the store gave it, which the store sets again itself (shared/notes.ts#saveNote)
  if (x.edited !== undefined && !date(x.edited)) {
    return "edited is an ISO 8601 date and time";
  }
  if (x.from !== undefined) {
    const why = written(x.from, "from");
    if (why) {
      return why;
    }
  }
  if (!string(x.id) || !/^[A-Za-z0-9_-]{1,64}$/.test(x.id)) {
    return "id is 1 to 64 letters, digits, _ or -";
  }
  if (!string(x.session) || !ID.test(x.session)) {
    return "session is 1 to 64 letters, digits, _ or -";
  }
  if (x.entry !== undefined && (!string(x.entry, 512) || !x.entry)) {
    return "entry is 1 to 512 characters";
  }
  if (!string(x.text, 20_000)) {
    return "text is at most 20000 characters";
  }
  if (
    x.images !== undefined &&
    !(
      Array.isArray(x.images) &&
      x.images.length <= 20 &&
      x.images.every((i) => string(i) && IMAGE.test(i))
    )
  ) {
    return "images is a list of at most 20 images, by the names POST /api/notes/image gave them";
  }
  if (!date(x.created)) {
    return "created is an ISO 8601 date and time";
  }
  if (x.resolved !== undefined && !date(x.resolved)) {
    return "resolved is an ISO 8601 date and time";
  }
  if (x.reply !== undefined && !string(x.reply, 20_000)) {
    return "reply is at most 20000 characters";
  }
  if (x.refs !== undefined && !(Array.isArray(x.refs) && x.refs.length <= 20)) {
    return "refs is a list of at most 20 places";
  }
  if (x.kind !== undefined && !KINDS_OF_NOTE.includes(x.kind as NoteKind)) {
    return `kind is ${KINDS_OF_NOTE.join(", ")}`;
  }
  const sg = x.suggest as Record<string, unknown> | undefined;
  if (
    sg !== undefined &&
    !(
      object(sg) &&
      Object.keys(sg).sort().join(",") === "from,to" &&
      string(sg.from, 20_000) &&
      string(sg.to, 20_000)
    )
  ) {
    return 'suggest is {"from", "to"}: the lines as they read and as they should, each at most 20000 characters';
  }
  if (sg !== undefined && !(object(x.at) && x.at.file && x.at.lines)) {
    return "a suggestion is for lines of a file: at.file and at.lines";
  }
  for (const [at, name] of [
    [x.at, "at"],
    ...((x.refs as unknown[] | undefined) ?? []).map((r, i) => [
      r,
      `refs.${i}`,
    ]),
  ] as [unknown, string][]) {
    const why = place(at, name);
    if (why) {
      return why;
    }
  }
  return undefined;
}

/** A repo's review sessions and their notes, the active one, and the tours, pre-reviews and doubts its store holds. */
export async function notesRoutes(
  { req, url, q }: Ask,
  repo: Repo
): Promise<Response | undefined> {
  const { store } = repo;
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/notes": {
      return ID.test(q("session"))
        ? Response.json(notes(await store(), q("session")))
        : fail(400, "session is 1 to 64 letters, digits, _ or -");
    }
    case "GET /api/sessions": {
      return Response.json({
        active: active(await store()) ?? null,
        sessions: sessions(await store()),
        images: imageFolder(await store()),
      });
    }
    // An image pasted into a note: its bytes in base64, as every action is JSON; kept under a random name, which the note then holds
    case "POST /api/notes/image": {
      const body: unknown = await req.json().catch(() => undefined);
      const data = (body as { data?: unknown } | undefined)?.data;
      if (typeof data !== "string") {
        return fail(400, 'send {"data": "<the image\'s bytes in base64>"}');
      }
      const bytes = Buffer.from(data, "base64");
      if (bytes.length > IMAGE_CAP) {
        return fail(413, `an image is at most ${IMAGE_CAP / 1024 / 1024} MB`);
      }
      const kept = saveImage(await store(), bytes);
      return kept
        ? Response.json({ name: kept })
        : fail(415, "not a PNG, JPEG, GIF or WebP image");
    }
    case "GET /api/notes/image": {
      const bytes = imageAt(await store(), q("name"));
      return bytes
        ? imageSent(bytes, imageType(q("name"))!)
        : fail(404, `no image ${q("name")}`);
    }
    case "PUT /api/sessions/active": {
      const body: unknown = await req.json().catch(() => undefined);
      const id =
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        Object.keys(body).join(",") === "id"
          ? (body as { id: unknown }).id
          : undefined;
      if (typeof id !== "string" || !ID.test(id)) {
        return fail(
          400,
          'send {"id": "<session>"}: 1 to 64 letters, digits, _ or -'
        );
      }
      activate(await store(), id);
      return Response.json({ active: id });
    }
    case "POST /api/notes": {
      const body: unknown = await req.json().catch(() => undefined);
      const why = flaw(body);
      if (why) {
        return fail(400, why);
      }
      // A note your agent resolved stays as it is: a new note goes instead
      try {
        return Response.json(saveNote(await store(), body as Note));
      } catch (error) {
        return /is resolved/.test(String(error))
          ? fail(409, (error as Error).message)
          : Promise.reject(error);
      }
    }
    case "PUT /api/sessions/name": {
      // A session named, or its name taken away with none: at most 80 characters, kept in its file
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as { id?: unknown; name?: unknown };
      if (
        typeof body !== "object" ||
        body === null ||
        Array.isArray(body) ||
        Object.keys(body).sort().join(",") !== "id,name" ||
        typeof b.id !== "string" ||
        !ID.test(b.id) ||
        typeof b.name !== "string" ||
        b.name.trim().length > 80
      ) {
        return fail(
          400,
          'send {"id": "<session>", "name": "<at most 80 characters, none to take it away>"}'
        );
      }
      renameSession(await store(), b.id, b.name);
      return Response.json({ id: b.id, name: b.name.trim() });
    }
    case "POST /api/notes/resolve": {
      // Resolved, or open again, as the note's file holds it under its lock, never the page's copy: a reply written since stays
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as { id: unknown; resolved: unknown; reply?: unknown };
      if (
        typeof body !== "object" ||
        body === null ||
        !Object.keys(body).every((k) =>
          ["id", "resolved", "reply"].includes(k)
        ) ||
        typeof b.id !== "string" ||
        typeof b.resolved !== "boolean" ||
        !(
          b.reply === undefined ||
          (typeof b.reply === "string" && b.reply.length <= 20_000)
        )
      ) {
        return fail(
          400,
          'send {"id": "<note>", "resolved": true or false, "reply"?: "<the app\'s own words, at most 20000 characters>"}'
        );
      }
      return noteById(await store(), b.id)
        ? Response.json(
            setResolved(await store(), b.id, b.resolved, b.reply as string)
          )
        : fail(404, `no note ${b.id}`);
    }
    case "DELETE /api/notes": {
      // Gone already, by another tab or another page, is gone
      deleteNote(await store(), q("id"));
      return new Response(null, { status: 204 });
    }
    case "GET /api/tour":
    case "GET /api/prereview": {
      const pre = url.pathname === "/api/prereview";
      const t = (pre ? prereview : tour)(await store(), q("entry"));
      // Its places from this repo's top: the CLI writes them from the home's, a submodule's under its path
      return t
        ? Response.json(tourIn(t, (await repo.path()).replaceAll("\\", "/")))
        : new Response(null, { status: 204 });
    }
    // The review message its agent saved for an entry: Markdown, its references read as the PR's description reads them (round 17)
    case "GET /api/message": {
      const m = message(await store(), q("entry"));
      return m ? Response.json(m) : new Response(null, { status: 204 });
    }
    // Every doubt the home holds: each from its own repo's top, which a review's path is or ends with (packages/core/src/notes.ts#doubtsIn)
    case "GET /api/doubts": {
      return Response.json(doubts(await store()));
    }
  }
  return undefined;
}

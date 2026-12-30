import { hash } from "@treefy/core";
import type { TasksSaid, FileChange } from "@treefy/core";

import {
  applied,
  askedIn,
  fileKey,
  IMAGE_CAP,
  newestFirst,
  resolvedAs,
  summary,
} from "./types";
import type {
  About,
  Asked,
  Commit,
  Lanes,
  Linked,
  Note,
  Placed,
  PrGraph,
  Recorded,
  Project,
  Review,
  ReviewChange,
  Reviewed,
  Session,
  Side,
  Snapshot,
  Source,
  Synced,
  TimedDay,
  Tour,
  Doubt,
} from "./types";

const enc = encodeURIComponent;
const oldestFirst = (a: Note, b: Note) =>
  Date.parse(a.created) - Date.parse(b.created);

/**
 * A project's review as this browser kept it, by entry, before the server kept it, as a snapshot page still does: marks, marked and
 * answers under a key for each entry, verdicts and seen-at under one for the project. And the keys it read.
 */
function keptReview(
  name: string,
  keys: string[],
  read: (key: string) => string | undefined
) {
  const entries: Record<string, Reviewed> = {};
  const used: string[] = [];
  const of = (e: string) =>
    (entries[e] ??= { marks: [], marked: {}, answers: {} });
  const value = (key: string) => {
    try {
      return JSON.parse(read(key) ?? "null") as unknown;
    } catch {
      return null;
    }
  };
  for (const key of keys) {
    for (const kind of ["marks", "marked", "answers"] as const) {
      const e = key.startsWith(`treefy:${kind}:${name}:`)
        ? key.slice(`treefy:${kind}:${name}:`.length)
        : "";
      // An entry's id names its kind: another project, whose name starts with this one's and a colon, has none here
      const v = /^(branch|worktree|commit):/.test(e) && value(key);
      if (v) {
        (of(e) as unknown as Record<string, unknown>)[kind] = v;
        used.push(key);
      }
    }
  }
  for (const [kind, field] of [
    ["verdicts", "verdict"],
    ["seen-at", "seen"],
  ] as const) {
    const all = value(`treefy:${kind}:${name}`);
    if (all) {
      for (const [e, v] of Object.entries(all)) {
        (of(e) as unknown as Record<string, unknown>)[field] = v;
      }
      used.push(`treefy:${kind}:${name}`);
    }
  }
  return { entries, keys: used };
}

/** An image as a request's body, its bytes in base64; one over the cap is refused before it's read. */
async function imageBody(image: Blob) {
  if (image.size > IMAGE_CAP) {
    throw new Error(`an image is at most ${IMAGE_CAP / 1024 / 1024} MB`);
  }
  const url = await new Promise<string>((done, failed) => {
    const r = new FileReader();
    r.addEventListener("load", () => done(r.result as string));
    r.addEventListener("error", () => failed(r.error));
    r.readAsDataURL(image);
  });
  return JSON.stringify({ data: url.slice(url.indexOf(",") + 1) });
}

/** The keys this browser keeps, none where it keeps nothing or refuses. */
function storedKeys() {
  try {
    return Array.from(
      { length: localStorage.length },
      (_, i) => localStorage.key(i) ?? ""
    );
  } catch {
    return [];
  }
}

/**
 * The run's key: the link's, kept in this tab's session storage for a reload, which is this origin's alone and so this port's (a
 * cookie would go to every port of 127.0.0.1); else the one kept there. Where storage is refused, the link's alone.
 */
export function runKey(link: URL, session: () => Storage) {
  const given = link.searchParams.get("key") ?? undefined;
  try {
    if (given) {
      session().setItem("treefy:key", given);
    }
    return given ?? session().getItem("treefy:key") ?? undefined;
  } catch {
    return given;
  }
}

/**
 * Listens to a stream of what changed, one for every window of the app: a browser opens six connections to a server at most, for all
 * its windows together, and a stream holds one for as long as it's open, so with one each the sixth window left none for a save or a
 * read. The window that holds the lock `name` has the stream, and passes on what it hears. As it closes, the next in turn opens its
 * own, and every window reads all again (`on` with no project), for what no one heard in between. The browser may freeze a window out
 * of sight, though not one that holds a lock: one that waits leaves the turn as it's frozen, where it would take it and hear nothing,
 * and is back in it, all read again, once it runs.
 */
function hear(
  url: string,
  name: string,
  on: (project?: string, marks?: boolean) => void
) {
  const others = new BroadcastChannel(name);
  type Told = { project?: string; marks?: boolean };
  const take = ({ project, marks }: Told) => on(project, marks);
  others.onmessage = (m) => take(m.data as Told);
  const tell = (told: Told) => (others.postMessage(told), take(told));
  let leave = () => {};
  /** Has the stream until it leaves; `behind` when another window had it before, so what's told until it opens is missed. */
  const hold = (behind: boolean) =>
    new Promise<void>((done) => {
      const stream = new EventSource(url);
      leave = () => (stream.close(), done());
      stream.onopen = () => {
        if (behind) {
          tell({});
        }
        // The browser opens it again by itself when it drops
        behind = true;
      };
      stream.onmessage = (m) => {
        try {
          tell(JSON.parse(m.data as string) as Told);
        } catch {}
      };
    });
  const join = async () => {
    const waiting = new AbortController();
    leave = () => waiting.abort();
    const had = await navigator.locks.request(
      name,
      { ifAvailable: true },
      async (lock) => (lock && (await hold(false)), !!lock)
    );
    if (!had) {
      await navigator.locks
        .request(name, { signal: waiting.signal }, () => hold(true))
        .catch(() => {});
    }
  };
  void join();
  document.addEventListener("freeze", () => leave());
  document.addEventListener("resume", () => (on(), void join()));
}

/**
 * The local server's API (`treefy app`): the repos it serves, each route naming one, and more connected by their folders. The run's
 * `key` goes with every ask, as a header, or in the address where none can be sent (an EventSource, an <img>).
 */
export function api(key?: string): Source {
  /** This window's name to the server, among the others open. */
  const page = crypto.randomUUID();
  const fetch = (url: string, init: RequestInit = {}) =>
    globalThis.fetch(
      url,
      key
        ? {
            ...init,
            headers: {
              ...(init.headers as Record<string, string>),
              authorization: `Bearer ${key}`,
            },
          }
        : init
    );
  const ok = async (r: Response) => {
    if (!r.ok) {
      throw new Error(
        ((await r.json().catch(() => ({}))) as { error?: string }).error ??
          `${r.status} ${r.statusText}`
      );
    }
    return r;
  };
  const json = async <T>(url: string, init?: RequestInit): Promise<T> =>
    (await ok(await fetch(url, init))).json() as Promise<T>;
  const of = (name: string) => `project=${enc(name)}`;
  // The projects whose review this browser kept before has gone to the server, or found none
  const moved = new Set<string>();
  const side = (at?: { entry: string; side: Side }) =>
    at ? `&entry=${enc(at.entry)}&side=${at.side}` : "";
  // What this page was last given of each address, by its tag, for as long as the page holds it: the server sends it no more
  const held = new Map<string, { tag: string; value: WeakRef<object> }>();
  /**
   * What the server keeps: its copy at once; when it was a kept one, the one built behind it goes to `fresh`, unless it's the same.
   * With `again`, as after a change: the one built after this ask alone, given and to `fresh`. What the page holds already is the same
   * object again, and to `fresh` nothing. The one behind a kept copy that can't be had is told to `failed`.
   */
  const kept = async <T extends object>(
    url: string,
    fresh?: (v: T) => void,
    again = false,
    failed?: (why: unknown) => void
  ): Promise<T> => {
    const had = held.get(url);
    const mine = had?.value.deref() as T | undefined;
    /** What an answer gives: a copy this page hasn't, else none. */
    const given = async (r: Response) => {
      if (r.status === 204) {
        return undefined;
      }
      const value = (await r.json()) as T;
      const tag = r.headers.get("x-treefy-tag");
      if (tag) {
        held.set(url, { tag, value: new WeakRef(value) });
      }
      return value;
    };
    const have = mine ? enc(had!.tag) : "";
    const r = await ok(
      await fetch(
        `${url}${again ? "&again=1" : ""}${have && `&${again ? "after" : "have"}=${have}`}`
      )
    );
    const value = await given(r);
    if (again) {
      if (value) {
        fresh?.(value);
      }
    } else if (fresh) {
      const tag = r.headers.get("x-treefy-kept");
      const behind = async () => {
        const next = await given(
          await ok(await fetch(`${url}&after=${enc(tag!)}`))
        );
        if (next) {
          fresh(next);
        }
      };
      if (tag) {
        void behind().catch((e: unknown) => failed?.(e));
      }
    }
    return value ?? mine!;
  };
  return {
    snapshot: false,
    projects: () => json<string[]>("/api/projects"),
    order: () => json<Placed[]>("/api/projects/order"),
    reorder: (names) =>
      json<Placed[]>("/api/projects/order", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ names }),
      }),
    version: async () =>
      (await json<{ version: string }>("/api/version")).version,
    started: async () =>
      (await json<{ started?: string }>("/api/version")).started,
    connect: (path) =>
      json("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path }),
      }),
    pick: async () =>
      (
        await json<{ path: string | null }>("/api/pick", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        })
      ).path,
    draw: async (text) =>
      (
        await json<{ id: string }>("/api/draw", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text }),
        })
      ).id,
    drawn: async (id) => {
      const r = await fetch(`/api/draw?id=${enc(id)}`);
      return r.status === 404
        ? undefined
        : ((await (await ok(r)).json()) as { text: string }).text;
    },
    async launch(name, path, entry) {
      await json(`/api/launch?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path, ...(entry && { entry }) }),
      });
    },
    async visit(url) {
      await ok(
        await fetch("/api/visit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url }),
        })
      );
    },
    async disconnect(name) {
      await ok(
        await fetch(`/api/projects?name=${enc(name)}`, { method: "DELETE" })
      );
    },
    linked: (name) => json<Linked>(`/api/linked?${of(name)}`),
    link: (name, repo, path) =>
      json<Linked>(`/api/linked?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: repo, path }),
      }),
    async unlink(name, repo) {
      await ok(
        await fetch(`/api/linked?${of(name)}&name=${enc(repo)}`, {
          method: "DELETE",
        })
      );
    },
    dismiss: (name, repo, on) =>
      json<Linked>(`/api/linked/dismiss?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: repo, dismissed: on }),
      }),
    autoLink: (name, repos, entry) =>
      json<string[]>(`/api/linked/auto?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ names: repos, entry }),
      }),
    near: (name, repos) =>
      json<Record<string, string>>(
        `/api/linked/near?${of(name)}${repos.map((r) => `&name=${enc(r)}`).join("")}`
      ),
    project: (name, fresh, again) =>
      kept<Project>(`/api/project?${of(name)}`, fresh, again),
    review: (name, entry, fresh, again, failed) =>
      kept<Review>(
        `/api/review?${of(name)}&entry=${enc(entry)}`,
        fresh,
        again,
        failed
      ),
    // A run's own: a window left open from before the app started again has a key this run refuses, and hears nothing
    listen: (on) =>
      hear(
        `/api/events${key ? `?key=${enc(key)}` : ""}`,
        `treefy:events:${hash(key ?? "")}`,
        on
      ),
    async file(name, path, at) {
      // 204 where there's no such file; any other no is one that couldn't be read
      const r = await ok(
        await fetch(
          `/api/file?${of(name)}&maybe=1&path=${enc(path)}${at ? `&entry=${enc(at.entry)}&side=${at.side}` : ""}`
        )
      );
      return r.status === 204 ? undefined : r.text();
    },
    image: (name, path, at) =>
      `/api/image?${of(name)}&path=${enc(path)}${side(at)}${key ? `&key=${enc(key)}` : ""}`,
    log: (name, path) =>
      json<Commit[]>(`/api/log?${of(name)}&path=${enc(path)}`),
    files: (name) => json(`/api/files?${of(name)}`),
    grep: (name, q, at, signal) =>
      json(
        `/api/grep?${of(name)}&pattern=${enc(q.pattern)}${q.word ? "&word=1" : ""}${q.regex ? "&regex=1" : ""}${q.case ? "&case=1" : ""}${(q.paths ?? []).map((p) => `&path=${enc(p)}`).join("")}${side(at)}`,
        { signal }
      ),
    definitions: (name, symbol, from, at) =>
      json(
        `/api/defs?${of(name)}&name=${enc(symbol)}${from ? `&from=${enc(from)}` : ""}${side(at)}`
      ),
    blame: (name, path, at) =>
      json(
        `/api/blame?${of(name)}&path=${enc(path)}${at && "rev" in at ? `&rev=${at.rev}` : side(at)}`
      ),
    commits: (name, q) =>
      json(
        `/api/commits?${of(name)}${q.contents ? `&contents=${enc(q.contents)}` : ""}${q.message ? `&message=${enc(q.message)}` : ""}${(q.paths ?? []).map((p) => `&path=${enc(p)}`).join("")}`
      ),
    async history(name, path, what, at) {
      const r = await fetch(
        `/api/history?${of(name)}&path=${enc(path)}${"lines" in what ? `&lines=${what.lines.join(",")}` : `&symbol=${enc(what.symbol)}`}${side(at)}`
      );
      return r.status === 404 ? undefined : (await ok(r)).json();
    },
    sessions: (name) =>
      json<{
        active: string | null;
        sessions: Session[];
        images: string;
        asked: Asked[];
      }>(`/api/sessions?${of(name)}`),
    async activate(name, id) {
      await ok(
        await fetch(`/api/sessions/active?${of(name)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id }),
        })
      );
    },
    async renameSession(name, id, to) {
      await ok(
        await fetch(`/api/sessions/name?${of(name)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, name: to }),
        })
      );
    },
    notes: (name, session) =>
      json<Note[]>(`/api/notes?${of(name)}&session=${enc(session)}`),
    saveNote: (name, note) =>
      json<Note>(`/api/notes?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(note),
      }),
    resolve: (name, id, on, reply) =>
      json<Note>(`/api/notes/resolve?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, resolved: on, ...(reply && { reply }) }),
      }),
    async deleteNote(name, id) {
      await ok(
        await fetch(`/api/notes?${of(name)}&id=${enc(id)}`, {
          method: "DELETE",
        })
      );
    },
    async addImage(name, image) {
      const kept = await json<{ name: string }>(
        `/api/notes/image?${of(name)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: await imageBody(image),
        }
      );
      return kept.name;
    },
    noteImage: (name, image) =>
      `/api/notes/image?${of(name)}&name=${enc(image)}${key ? `&key=${enc(key)}` : ""}`,
    async tour(name, entry) {
      const r = await fetch(`/api/tour?${of(name)}&entry=${enc(entry)}`);
      return r.status === 204
        ? undefined
        : ((await ok(r)).json() as Promise<Tour>);
    },
    async prereview(name, entry) {
      const r = await fetch(`/api/prereview?${of(name)}&entry=${enc(entry)}`);
      return r.status === 204
        ? undefined
        : ((await ok(r)).json() as Promise<Tour>);
    },
    doubts: async (name) =>
      (await ok(await fetch(`/api/doubts?${of(name)}`))).json() as Promise<
        Doubt[]
      >,
    async reviewed(name) {
      // What this browser kept of the project's review before the server did goes to it once, merged in, and then from here
      if (!moved.has(name)) {
        const old = keptReview(
          name,
          storedKeys(),
          (k) => localStorage.getItem(k) ?? undefined
        );
        try {
          if (old.keys.length) {
            await json(`/api/marks/merge?${of(name)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(old.entries),
            });
            for (const k of old.keys) {
              localStorage.removeItem(k);
            }
          }
          moved.add(name);
          // Refused, the browser's copy stays, for the next read to send
        } catch {}
      }
      return json<Record<string, Reviewed>>(`/api/marks?${of(name)}`);
    },
    saveReview: (name, change) =>
      json<Record<string, Reviewed>>(`/api/marks?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(change),
      }),
    prs: (name, again, fresh) =>
      kept<PrGraph>(`/api/prs?${of(name)}`, fresh, again),
    prsInside: (name, again, fresh) =>
      kept<PrGraph[]>(`/api/prs?${of(name)}&inside=1`, fresh, again),
    prBody: async (name, { number, repo }, fresh) =>
      (
        await kept<{ body: string }>(
          `/api/pr?${of(name)}&number=${number}${repo ? `&repo=${enc(repo)}` : ""}`,
          fresh && ((x) => fresh(x.body))
        )
      ).body,
    // Outlives the page it leaves, so its last word is heard
    front: async (on) =>
      void (await ok(
        await fetch("/api/front", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ page, front: on }),
          keepalive: true,
        })
      )),
    sync: (name, again) =>
      json<Synced>(`/api/sync?${of(name)}${again ? "&again=1" : ""}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    lanes: (name, fresh) => kept<Lanes>(`/api/lanes?${of(name)}`, fresh),
    about: (name, fresh) => kept<About>(`/api/about?${of(name)}`, fresh),
    tasks: (name) => json<TasksSaid>(`/api/tasks?${of(name)}`),
    nameTask: (name, branch, title) =>
      json<TasksSaid>(`/api/tasks/title?${of(name)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ branch, title }),
      }),
    recorded: () => json<Recorded>("/api/record"),
    picture: async () => {
      const r = await ok(await fetch("/api/picture"));
      return r.status === 204 ? undefined : r.blob();
    },
    keepPicture: async (image) =>
      void (await ok(
        await fetch("/api/picture", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: await imageBody(image),
        })
      )),
    time: async (name, entry) =>
      (await json<{ ms: number }>(`/api/time?${of(name)}&entry=${enc(entry)}`))
        .ms,
    // Outlives the page it leaves, so its last minutes count too
    addTime: async (name, change, spans) =>
      (
        await json<{ ms: number }>(`/api/time?${of(name)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...change, spans }),
          keepalive: true,
        })
      ).ms,
    timesheet: (from, to) =>
      json<TimedDay[]>(`/api/timesheet?from=${from}&to=${to}`),
    setRecorded: (on) =>
      json<Recorded>("/api/record", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ on }),
      }),
    // Outlives the page it leaves, so its last events are kept too
    record: async (events) =>
      void (await ok(
        await fetch("/api/record", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(events),
          keepalive: true,
        })
      )),
    dropRecorded: async () =>
      void (await ok(await fetch("/api/record", { method: "DELETE" }))),
    act: (name, action, input, repo) =>
      json(
        `/api/prs/${action}?${of(name)}${repo ? `&repo=${enc(repo)}` : ""}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
        }
      ),
    picks: (name, entry) =>
      json<{ base: string; commits: Commit[] }>(
        `/api/picks?${of(name)}&entry=${enc(entry)}`
      ),
    interdiff: (name, entry, from, to) =>
      json<{ files: FileChange[]; base: Record<string, number[]> }>(
        `/api/interdiff?${of(name)}&entry=${enc(entry)}&from=${enc(from)}&to=${enc(to)}`
      ),
    async suggestion(name, id, undo) {
      await ok(
        await fetch(`/api/suggestion?${of(name)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, ...(undo && { undo }) }),
        })
      );
    },
  };
}

/** A page's embedded data: everything it holds, nothing more; and the notes left on it, in this browser. */
export function snapshot(s: Snapshot): Source {
  const p = (name: string) => {
    const x = s.projects[name];
    if (!x) {
      throw new Error(`No project named ${name} in this snapshot`);
    }
    return x;
  };
  // A page may have no storage (an artifact's frame, a private window) or be refused it: then its sessions last as long as the page
  const memory: Record<string, string> = {};
  const read = (key: string) => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) {
        return saved;
      }
    } catch {}
    return memory[key];
  };
  const write = (key: string, value: string) => {
    memory[key] = value;
    try {
      localStorage.setItem(key, value);
    } catch {}
  };
  const review = (name: string) =>
    keptReview(
      name,
      [...new Set([...Object.keys(memory), ...storedKeys()])],
      read
    ).entries;
  const kept = (name: string): Note[] =>
    JSON.parse(read(`treefy:notes:${name}`) ?? "[]") as Note[];
  // The notes the page came with, and yours, which this browser keeps
  const came = (name: string) => s.projects[name]?.notes ?? [];
  const both = (name: string) => [...came(name), ...kept(name)];
  const given = (name: string, id: string) =>
    came(name).some((n) => n.id === id);
  const mine = (name: string, id: string) => {
    if (given(name, id)) {
      throw new Error("This note came with the page: it's here to read");
    }
  };
  const keep = (name: string, list: Note[]) =>
    write(`treefy:notes:${name}`, JSON.stringify(list));
  // Each session's name, kept as its notes are
  const names = (name: string): Record<string, string> =>
    JSON.parse(read(`treefy:session-names:${name}`) ?? "{}") as Record<
      string,
      string
    >;
  const all = (name: string) =>
    [...Map.groupBy(both(name).sort(oldestFirst), (n) => n.session)]
      .map(([id, list]) => summary(id, list, names(name)[id]))
      .sort(newestFirst);
  return {
    snapshot: true,
    projects: async () => Object.keys(s.projects),
    version: async () => s.version,
    project: async (name) => p(name).project,
    async review(name, entry) {
      const r = p(name).reviews[entry];
      if (!r) {
        throw new Error("This snapshot holds no review for that entry");
      }
      return r;
    },
    file: async (name, path, at?: { entry: string; side: Side }) =>
      p(name).files[fileKey(path, at)],
    log: async (name, path) => p(name).logs[path] ?? [],
    async sessions(name) {
      const list = all(name);
      const active = read(`treefy:session:${name}`) ?? list[0]?.id ?? null;
      return {
        active,
        sessions:
          active && !list.some((x) => x.id === active)
            ? [{ id: active, title: "", notes: 0, open: 0 }, ...list]
            : list,
        asked: askedIn(both(name)),
      };
    },
    activate: async (name, id) => write(`treefy:session:${name}`, id),
    async renameSession(name, id, to) {
      const { [id]: _, ...rest } = names(name);
      const n = to.trim();
      write(
        `treefy:session-names:${name}`,
        JSON.stringify(n ? { ...rest, [id]: n } : rest)
      );
    },
    given,
    notes: async (name, session) =>
      both(name)
        .filter((n) => n.session === session)
        .sort(oldestFirst),
    async saveNote(name, note) {
      mine(name, note.id);
      keep(name, [...kept(name).filter((n) => n.id !== note.id), note]);
      return note;
    },
    async resolve(name, id, on, reply) {
      mine(name, id);
      const n = kept(name).find((x) => x.id === id);
      if (!n) {
        throw new Error(`no note ${id}`);
      }
      const done = resolvedAs(n, on, reply);
      keep(name, [...kept(name).filter((x) => x.id !== id), done]);
      return done;
    },
    async deleteNote(name, id) {
      mine(name, id);
      keep(
        name,
        kept(name).filter((n) => n.id !== id)
      );
    },
    tour: async (name, entry) => p(name).tours?.[entry],
    prereview: async (name, entry) => p(name).prereviews?.[entry],
    doubts: async (name) => p(name).doubts ?? [],
    reviewed: async (name) => review(name),
    async saveReview(name, c: ReviewChange) {
      const e = c.entry;
      const r = applied(review(name)[e], c);
      // Each part under its key, as before: only what the change touched
      if (c.mark || c.unmark) {
        write(`treefy:marks:${name}:${e}`, JSON.stringify(r.marks));
        write(`treefy:marked:${name}:${e}`, JSON.stringify(r.marked));
      }
      if (c.answers) {
        write(`treefy:answers:${name}:${e}`, JSON.stringify(r.answers));
      }
      for (const [kind, field] of [
        ["verdicts", "verdict"],
        ["seen-at", "seen"],
      ] as const) {
        if (c[field] !== undefined) {
          const all = JSON.parse(
            read(`treefy:${kind}:${name}`) ?? "{}"
          ) as Record<string, unknown>;
          const { [e]: _, ...rest } = all;
          write(
            `treefy:${kind}:${name}`,
            JSON.stringify(r[field] ? { ...rest, [e]: r[field] } : rest)
          );
        }
      }
      return { [e]: r };
    },
    prs: async (name) =>
      p(name).prs ?? {
        base: p(name).project.head.branch ?? "main",
        source: "local",
        prs: [],
      },
    prsInside: async (name) => p(name).inside ?? [],
    tasks: async (name) => p(name).tasks ?? { lines: [], links: {} },
  };
}

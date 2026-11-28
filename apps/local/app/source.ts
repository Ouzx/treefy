import type { FileChange, Hunk } from "@treefy/core";

import { fileKey, newestFirst, summary } from "./types";
import type {
  Commit,
  Lanes,
  Note,
  PrGraph,
  PrLink,
  Project,
  Review,
  Session,
  Side,
  Snapshot,
  Source,
  Tour,
} from "./types";

const enc = encodeURIComponent;
const oldestFirst = (a: Note, b: Note) =>
  Date.parse(a.created) - Date.parse(b.created);

/** The local server's API (`treefy web`): the repos it serves, each route naming one, and more connected by their folders. */
export function api(): Source {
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
  const side = (at?: { entry: string; side: Side }) =>
    at ? `&entry=${enc(at.entry)}&side=${at.side}` : "";
  /**
   * What the server keeps: its copy at once; when it was a kept one, the one built behind it goes to `fresh`, unless it's the same.
   * With `again`, a copy built fresh goes to `fresh` too, being newer than the page's.
   */
  const kept = async <T>(
    url: string,
    fresh?: (v: T) => void,
    again = false
  ): Promise<T> => {
    const r = await ok(await fetch(url));
    const tag = r.headers.get("x-treefy-kept");
    if (tag && fresh) {
      void fetch(`${url}&after=${enc(tag)}`)
        .then(async (n) => n.status === 200 && fresh((await n.json()) as T))
        .catch(() => {});
    }
    const value = (await r.json()) as T;
    if (again && !tag) {
      fresh?.(value);
    }
    return value;
  };
  return {
    snapshot: false,
    projects: () => json<string[]>("/api/projects"),
    connect: async (path) =>
      (
        await json<{ name: string }>("/api/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ path }),
        })
      ).name,
    pick: async () =>
      (
        await json<{ path: string | null }>("/api/pick", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        })
      ).path,
    async disconnect(name) {
      await ok(
        await fetch(`/api/projects?name=${enc(name)}`, { method: "DELETE" })
      );
    },
    project: (name, fresh, again) =>
      kept<Project>(`/api/project?${of(name)}`, fresh, again),
    review: (name, entry, fresh, again) =>
      kept<Review>(`/api/review?${of(name)}&entry=${enc(entry)}`, fresh, again),
    listen(on) {
      // The browser opens it again by itself when it drops
      new EventSource("/api/events").onmessage = (m) => {
        try {
          on((JSON.parse(m.data as string) as { project: string }).project);
        } catch {}
      };
    },
    async file(name, path, at) {
      const r = await fetch(
        `/api/file?${of(name)}&path=${enc(path)}${at ? `&entry=${enc(at.entry)}&side=${at.side}` : ""}`
      );
      return r.ok ? r.text() : undefined;
    },
    log: (name, path) =>
      json<Commit[]>(`/api/log?${of(name)}&path=${enc(path)}`),
    files: (name) => json(`/api/files?${of(name)}`),
    grep: (name, q, at) =>
      json(
        `/api/grep?${of(name)}&pattern=${enc(q.pattern)}${q.word ? "&word=1" : ""}${q.regex ? "&regex=1" : ""}${q.case ? "&case=1" : ""}${(q.paths ?? []).map((p) => `&path=${enc(p)}`).join("")}${side(at)}`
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
      json<{ active: string | null; sessions: Session[] }>(
        `/api/sessions?${of(name)}`
      ),
    async activate(name, id) {
      await ok(
        await fetch(`/api/sessions/active?${of(name)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id }),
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
    async deleteNote(name, id) {
      await ok(
        await fetch(`/api/notes?${of(name)}&id=${enc(id)}`, {
          method: "DELETE",
        })
      );
    },
    async tour(name, entry) {
      const r = await fetch(`/api/tour?${of(name)}&entry=${enc(entry)}`);
      return r.status === 404
        ? undefined
        : ((await ok(r)).json() as Promise<Tour>);
    },
    prs: (name, again, fresh) =>
      kept<PrGraph>(`/api/prs?${of(name)}${again ? "&again=1" : ""}`, fresh),
    lanes: (name, fresh) => kept<Lanes>(`/api/lanes?${of(name)}`, fresh),
    act: (name, action, input) =>
      json(`/api/prs/${action}?${of(name)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      }),
    links: (name) => json<PrLink[]>(`/api/links?${of(name)}`),
    async saveLink(name, link) {
      await ok(
        await fetch(`/api/links?${of(name)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(link),
        })
      );
    },
    async deleteLink(name, from, to) {
      await ok(
        await fetch(`/api/links?${of(name)}&from=${enc(from)}&to=${enc(to)}`, {
          method: "DELETE",
        })
      );
    },
    picks: (name, entry) =>
      json<{ base: string; commits: Commit[] }>(
        `/api/picks?${of(name)}&entry=${enc(entry)}`
      ),
    interdiff: (name, entry, from, to) =>
      json<{ files: FileChange[]; base: string[] }>(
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
    hunk: async (name, ask) =>
      (
        await json<{ hunks: Hunk[] }>(`/api/hunk?${of(name)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(ask),
        })
      ).hunks,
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
  const kept = (name: string): Note[] =>
    JSON.parse(read(`treefy:notes:${name}`) ?? "[]") as Note[];
  const keep = (name: string, list: Note[]) =>
    write(`treefy:notes:${name}`, JSON.stringify(list));
  const all = (name: string) =>
    [...Map.groupBy(kept(name).sort(oldestFirst), (n) => n.session)]
      .map(([id, list]) => summary(id, list))
      .sort(newestFirst);
  return {
    snapshot: true,
    projects: async () => Object.keys(s.projects),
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
      };
    },
    activate: async (name, id) => write(`treefy:session:${name}`, id),
    notes: async (name, session) =>
      kept(name)
        .filter((n) => n.session === session)
        .sort(oldestFirst),
    async saveNote(name, note) {
      keep(name, [...kept(name).filter((n) => n.id !== note.id), note]);
      return note;
    },
    deleteNote: async (name, id) =>
      keep(
        name,
        kept(name).filter((n) => n.id !== id)
      ),
    tour: async (name, entry) => p(name).tours?.[entry],
    prs: async (name) =>
      p(name).prs ?? {
        base: p(name).project.head.branch ?? "main",
        source: "local",
        prs: [],
      },
    links: async (name) =>
      JSON.parse(read(`treefy:links:${name}`) ?? "[]") as PrLink[],
    async saveLink(name, l) {
      const all = JSON.parse(read(`treefy:links:${name}`) ?? "[]") as PrLink[];
      write(
        `treefy:links:${name}`,
        JSON.stringify([
          ...all.filter((x) => x.from !== l.from || x.to !== l.to),
          l,
        ])
      );
    },
    async deleteLink(name, from, to) {
      const all = JSON.parse(read(`treefy:links:${name}`) ?? "[]") as PrLink[];
      write(
        `treefy:links:${name}`,
        JSON.stringify(all.filter((x) => x.from !== from || x.to !== to))
      );
    },
  };
}

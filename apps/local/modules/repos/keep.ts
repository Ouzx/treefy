import { readFile } from "node:fs/promises";

import { hashOf } from "../../shared/http";
import { putText } from "../../shared/notes";

/** How long a stamp that stays the same stands for the copy built with it: what no stamp holds, as git's config, is read again then. */
const STANDS = 10 * 60_000;

/** A copy kept: what was built, its JSON as it goes out and to disk, its tag, when, and the stamp of what it was built from. */
interface Copy<T> {
  value: T;
  body: Buffer;
  tag: string;
  at: number;
  built: number;
  stamp?: string;
}

/**
 * What a route answers from what it built last, so it answers at once: the first ask builds it; a later one gets the copy kept, its
 * tag in x-treefy-kept, and a build starts behind it, unless the copy is younger than `fresh` ms; an ask after a tag waits for the
 * build running, else makes one, and gets 204 when it came out the same; one that says `again` gets a build that starts after it.
 * Every answer's tag is in x-treefy-tag. A build that fails drops the copy, so the next ask says so too. With a `file`, each copy
 * that came out another is written there too, and a server started later begins from it, as old as can be. With a `stamp`, a short
 * word for all a build reads, a build whose stamp is the copy's is none: the copy stands, for STANDS at most.
 */
export function keep<T>(
  /** Given the copy kept, if there is one. */
  build: (last?: T) => Promise<T>,
  fresh = 0,
  file?: () => Promise<string>,
  /** Undefined when it can't say, and then it is built. */
  stamp?: () => Promise<string | undefined>
) {
  let last: Copy<T> | undefined;
  let running: Promise<Copy<T>> | undefined;
  // The build after the one running, for the asks made while it ran: one that read the repo before them can't answer them
  let queued: Promise<Copy<T>> | undefined;
  // The newest copy given as kept, by its tag, and the build started behind it, which the ask after that tag waits for
  let behind: { tag: string; next: Promise<Copy<T>> } | undefined;
  let read: Promise<void> | undefined;
  const load = () =>
    (read ??= (async () => {
      if (!file || last) {
        return;
      }
      try {
        const body = await readFile(await file());
        last ??= {
          value: JSON.parse(body.toString("utf-8")) as T,
          body,
          tag: hashOf(body),
          at: 0,
          built: 0,
        };
      } catch {}
    })());
  const make = async (): Promise<Copy<T>> => {
    // Read before the build, so a change made while it runs gives the next one another
    const from = await stamp?.();
    if (
      last &&
      from !== undefined &&
      from === last.stamp &&
      Date.now() - last.built < STANDS
    ) {
      return (last = { ...last, at: Date.now() });
    }
    // Its place too: it may name what the build reads, as the branch a PR merges into
    const place = file?.().catch(() => undefined);
    const value = await build(last?.value);
    const body = Buffer.from(JSON.stringify(value));
    const tag = hashOf(body);
    if (tag !== last?.tag) {
      void place?.then((path) => path && putText(path, body)).catch(() => {});
    }
    const now = Date.now();
    return (last = { value, body, tag, at: now, built: now, stamp: from });
  };
  const run = () =>
    (running ??= make()
      .catch((e: unknown) => {
        last = undefined;
        throw e;
      })
      .finally(() => (running = undefined)));
  /** A build that starts after now: a new one, else the one after the one running. */
  const anew = () =>
    running
      ? (queued ??= running
          .then(
            () => {},
            () => {}
          )
          .then(() => ((queued = undefined), run())))
      : run();
  /** A copy given as kept, with the build started behind it. */
  const kept = (c: Copy<T>, next: Promise<Copy<T>>, have?: string) => {
    behind = { tag: c.tag, next };
    // The ask after the tag says why it failed
    next.catch(() => {});
    return sent(c, have, { "x-treefy-kept": c.tag });
  };
  /** A copy as it goes out: its tag alone, 204, to a page that has it. */
  const sent = (
    c: Copy<T>,
    have?: string,
    headers: Record<string, string> = {}
  ) =>
    c.tag === have
      ? new Response(null, {
          status: 204,
          headers: { "x-treefy-tag": c.tag, ...headers },
        })
      : new Response(new Uint8Array(c.body), {
          headers: {
            "content-type": "application/json",
            "x-treefy-tag": c.tag,
            ...headers,
          },
        });
  return {
    /** The copy kept, else the one being built, else a new one. */
    value: async () => (await load(), last ?? (await run())).value,
    /** What the builds running now come to, else the copy kept, else a new one. */
    settled: async () =>
      queued || running
        ? (await (queued ?? running)!).value
        : (await load(), last ?? (await run())).value,
    /** A build that starts now, or after the one running, however young the copy kept: what it built. */
    again: async () => (await load(), await anew()).value,
    /**
     * The answer to an ask, by its query: after a tag, the build behind it; with again, a new build; the copy this page has, by its
     * tag, isn't sent.
     */
    async answer(q: (key: string) => string): Promise<Response> {
      const [after, again, have] = [q("after"), q("again") === "1", q("have")];
      await load();
      if (after || again) {
        const next = after === behind?.tag ? behind.next : undefined;
        return sent(
          await (again ? anew() : (next ?? queued ?? running ?? run())),
          after
        );
      }
      if (!last) {
        // A build that started before this ask may have read what changed since: its copy, and the one after it behind
        const before = running;
        const now = await run();
        return !before || fresh ? sent(now) : kept(now, anew());
      }
      if (!running && Date.now() - last.at < fresh) {
        return sent(last, have);
      }
      // One that may be `fresh` ms old waits for no build after the one running
      return kept(last, fresh ? run() : anew(), have);
    },
  };
}

/** What `keep` gives. */
export type Kept<T> = ReturnType<typeof keep<T>>;

import { readFile } from "node:fs/promises";

import { hashOf } from "../../shared/http";
import { putText } from "../../shared/notes";

/** JSON already written out, with more headers. */
const sendJson = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    headers: { "content-type": "application/json", ...headers },
  });

/**
 * What a route answers from what it built last, so it answers at once: the first ask builds it; a later one gets the copy kept, its
 * tag in x-treefy-kept, and a build starts behind it, unless the copy is younger than `fresh` ms; an ask after a tag waits for the
 * build running, else makes one, and gets 204 when it came out the same. Every answer's tag is in x-treefy-tag. A build that fails
 * drops the copy, so the next ask says so too. With a `file`, each copy is written there too, and a server started later begins
 * from it, as old as can be.
 */
export function keep<T>(
  /** Given the copy kept, if there is one. */
  build: (last?: T) => Promise<T>,
  fresh = 0,
  file?: () => Promise<string>
) {
  let last: { value: T; body: string; tag: string; at: number } | undefined;
  let running: Promise<NonNullable<typeof last>> | undefined;
  // The build after the one running, for the asks made while it ran: one that read the repo before them can't answer them
  let queued: Promise<NonNullable<typeof last>> | undefined;
  let read: Promise<void> | undefined;
  const load = () =>
    (read ??= (async () => {
      if (!file || last) {
        return;
      }
      try {
        const body = await readFile(await file(), "utf-8");
        last ??= {
          value: JSON.parse(body) as T,
          body,
          tag: hashOf(body),
          at: 0,
        };
      } catch {}
    })());
  const run = () =>
    (running ??= build(last?.value)
      .then((value) => {
        const body = JSON.stringify(value);
        if (file) {
          void file()
            .then((path) => putText(path, body))
            .catch(() => {});
        }
        return (last = { value, body, tag: hashOf(body), at: Date.now() });
      })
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
    /** The answer to an ask: after a tag, the build behind it; with again, a new build. */
    async answer(after: string, again = false): Promise<Response> {
      await load();
      const tagged = (
        b: NonNullable<typeof last>,
        more: Record<string, string> = {}
      ) => sendJson(b.body, { "x-treefy-tag": b.tag, ...more });
      if (after) {
        const now = await (queued ?? running ?? run());
        return now.tag === after
          ? new Response(null, {
              status: 204,
              headers: { "x-treefy-tag": now.tag },
            })
          : tagged(now);
      }
      if (!last) {
        return tagged(await run());
      }
      if (again) {
        return tagged(await anew());
      }
      if (!running && Date.now() - last.at < fresh) {
        return tagged(last);
      }
      const kept = last;
      void anew().catch(() => {});
      return tagged(kept, { "x-treefy-kept": kept.tag });
    },
  };
}

/** What `keep` gives. */
export type Kept<T> = ReturnType<typeof keep<T>>;

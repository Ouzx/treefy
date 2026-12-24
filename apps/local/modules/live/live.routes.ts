import type { Ask } from "../../shared/http";
import type { Served } from "../repos/repo";

/** The stream that tells a page which repo changed. */
export async function liveRoutes(
  { req, url }: Ask,
  { listeners, repos, heard }: Served
): Promise<Response | undefined> {
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/events": {
      // A stream of the repos that changed, one message each; a comment every few seconds keeps it open. It opens once every repo
      // is watched, so a page that sees it open is told of any change from then on
      const line = new TextEncoder();
      const ready: (Promise<unknown> | undefined)[] = [];
      let done: (() => void) | undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          const send = (project: string, marks: boolean) =>
            c.enqueue(
              line.encode(
                `data: ${JSON.stringify({ project, ...(marks && { marks }) })}\n\n`
              )
            );
          const beat = setInterval(() => c.enqueue(line.encode(":\n\n")), 8000);
          listeners.add(send);
          if (listeners.size === 1) {
            heard(true);
          }
          for (const r of repos.values()) {
            ready.push(r.watching(true));
          }
          c.enqueue(line.encode(":\n\n"));
          done = () => {
            clearInterval(beat);
            // Told twice, as the page's request ends and its stream is cancelled: once is enough
            if (!listeners.delete(send)) {
              return;
            }
            if (!listeners.size) {
              heard(false);
              for (const r of repos.values()) {
                r.watching(false);
              }
            }
          };
          req.signal.addEventListener("abort", () => done?.());
        },
        cancel: () => done?.(),
      });
      await Promise.all(ready);
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
        },
      });
    }
  }
  return undefined;
}

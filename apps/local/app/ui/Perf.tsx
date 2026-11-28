import { signal } from "@preact/signals";
import { render } from "preact";

import { moves } from "../lib/perf";
import type { Move } from "../lib/perf";
import { isFilling, route } from "../store";
import type { Route } from "../store";

/** What a route shows, in a few words: its view, then the most precise thing it names. */
const what = (r: Route) => {
  const named =
    r.file?.split("/").pop() ??
    (r.node
      ? `node ${r.node}`
      : (r.doc?.split("/").pop() ?? r.pr ?? r.entry?.replace(/^\w+:/, "")));
  return named ? `${r.view} · ${named}` : r.view;
};

const shown = signal<Move[]>([]);

/**
 * ?perf: a corner that shows each move's time against 100 ms: a route change, opening a review, a file. A move runs from its
 * input to the paint once the page settled on it: no read it made still out, nothing it draws still changing, code coloring in
 * aside. A newer copy the server builds behind one shown isn't the move's.
 */
export function start() {
  const t = moves((m) => (shown.value = [m, ...shown.value].slice(0, 8)));
  // Each route a move makes, from the input that made it; a page filling in its defaults is part of the move that opened it
  let first = true;
  route.subscribe((r) => {
    if (!first && !isFilling()) {
      t.start(what(r), window.event?.timeStamp ?? performance.now());
    }
    first = false;
  });
  const read = window.fetch;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (
      String(input instanceof Request ? input.url : input).includes("after=")
    ) {
      return read(input, init);
    }
    t.read(1);
    return read(input, init).finally(() => t.read(-1));
  }) as typeof fetch;
  new MutationObserver((changes) => {
    if (
      changes.some(
        (c) =>
          !(
            c.target instanceof Element ? c.target : c.target.parentElement
          )?.closest(".src")
      )
    ) {
      t.redraw();
    }
  }).observe(document.getElementById("app")!, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  const frame = (now: number) => {
    t.frame(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  render(<Perf />, document.body.appendChild(document.createElement("div")));
}

function Perf() {
  return (
    <aside class="perf-hud" aria-label="Each move's time">
      <div class="perf-head">
        Moves <span>against 100 ms</span>
      </div>
      {shown.value.map((m, i) => (
        <div key={i} class={`perf-move ${m.ms > 100 ? "slow" : ""}`}>
          <span class="perf-what">{m.what}</span>
          <span class="perf-bar">
            <i style={{ width: `${Math.min(m.ms, 200) / 2}%` }} />
          </span>
          <span class="perf-ms">
            {m.cut ? "≥" : ""}
            {Math.round(m.ms)} ms
          </span>
        </div>
      ))}
      {!shown.value.length && (
        <div class="perf-none">Each move shows here.</div>
      )}
    </aside>
  );
}

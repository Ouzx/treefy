import { effect, signal, untracked } from "@preact/signals";

import { stats } from "../../shared/derive";
import { takenAs } from "../../shared/keys";
import { openIn } from "../../shared/prs";
import { hearUsed, used } from "../../shared/used";
import { name, reviews, route, src, toast, version } from "../../store";
import type { Route } from "../../store";
import type { Recorded, Used, UsedLine } from "../../types";
import { idOf, nameOf, placeOf, Spent } from "./names";

/** Whether treefy records how you use it, and where, as the server says; none till it's asked, nor on a snapshot page. */
export const recorded = signal<Recorded | undefined>(undefined);

/** What a press may be on: a control, or a row that opens. */
const CONTROL =
  'button, a, summary, input, textarea, select, [role="switch"], [role="option"], .press, .ch';
/** Text the app only shows, an author's: a link in it has no name of ours. */
const WRITTEN = ".prose, .mdv, .article";
/** How often what was done goes to the server, in ms. */
const EVERY = 4000;

const random = () =>
  [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => (b % 36).toString(36))
    .join("");

/** Hears all that's told while it records, and what the page itself says; gives the way to stop. */
function start(send: (events: UsedLine[]) => Promise<void>) {
  const s = random();
  let waits: UsedLine[] = [];
  const lineOf = (e: Used, page: string = route.peek().view): UsedLine => ({
    at: new Date().toISOString(),
    s,
    page,
    ...e,
  });
  // Each change, node and file named as its id before anything waits: no name is ever in a line
  let naming: Promise<void>[] = [];
  const tell = (e: Used, page?: string) => {
    const { change, id, ...said } = e as Used & {
      change?: string;
      id?: string;
    };
    const line = lineOf(said as Used, page);
    waits.push(line);
    const kind = e.t === "open" ? e.kind : "";
    for (const [k, what] of [
      ["change", change],
      ["id", id && `${kind} ${id}`],
    ] as const) {
      if (what) {
        naming.push(
          idOf(recorded.peek()?.secret ?? "", name.peek(), what).then(
            (as) => void Object.assign(line, { [k]: as })
          )
        );
      }
    }
  };
  hearUsed(tell);
  const flush = async () => {
    const [all, named] = [waits, naming];
    [waits, naming] = [[], []];
    if (all.length) {
      await Promise.all(named);
      // Refused, it was turned off elsewhere: this page stops too
      await send(all).catch(() => void load());
    }
  };
  const spent = new Spent(performance.now());
  const time = ({ view, entry }: Partial<Route> = route.peek()) => {
    const ms = spent.take(performance.now());
    if (ms) {
      tell({ t: "time", ms, ...(entry && { change: entry }) }, view);
    }
  };
  tell({ t: "start", ...(version.peek() && { version: version.peek() }) });

  const press = (e: MouseEvent) => {
    const el = e.isTrusted && (e.target as Element).closest?.(CONTROL);
    if (!el) {
      return;
    }
    const chain: HTMLElement[] = [];
    for (let x: Element | null = el; x; x = x.parentElement) {
      chain.push(x as HTMLElement);
    }
    const what = el.closest(WRITTEN)
      ? "written>link"
      : nameOf(
          chain.map((x) => ({
            tag: x.tagName.toLowerCase(),
            keys: x.dataset.keys,
            classes: [...x.classList],
          }))
        );
    if (what) {
      // A press by the keys, Enter or Space on a control, comes with no count of clicks
      used({ t: "press", what, by: e.detail ? "mouse" : "key" });
    }
  };
  // Once every listener had the key: one took it, and by which of its actions. Told before what it did, as the page it went to
  const key = (e: KeyboardEvent) => {
    const [all, at] = [waits, waits.length];
    const line = lineOf({ t: "key", what: "" });
    setTimeout(() => {
      const what = takenAs.get(e);
      if (what && e.defaultPrevented) {
        waits.splice(all === waits ? at : 0, 0, { ...line, t: "key", what });
      }
    }, 0);
  };
  const seen = () => spent.saw(performance.now());
  const hidden = () => {
    if (document.visibilityState === "hidden") {
      time();
      void flush();
    } else {
      spent.back(performance.now());
    }
  };
  const failed = (e: ErrorEvent | PromiseRejectionEvent) => {
    const why: unknown = "reason" in e ? e.reason : e.error;
    const place = placeOf(why instanceof Error ? why.stack : undefined);
    const name = why instanceof Error ? why.name : "Error";
    used({
      t: "error",
      name: /^[A-Z][A-Za-z]{0,40}$/.test(name) ? name : "Error",
      ...(place && { place }),
    });
  };
  const gone = new AbortController();
  const hear = { capture: true, passive: true, signal: gone.signal };
  document.addEventListener("click", press, hear);
  addEventListener("keydown", key, hear);
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) {
    addEventListener(type, seen, hear);
  }
  document.addEventListener("visibilitychange", hidden, hear);
  addEventListener("error", failed, hear);
  addEventListener("unhandledrejection", failed, hear);

  // From nowhere, so where you are as it starts is told too
  let was: Partial<Route> = {};
  const watch = effect(() => {
    const r = route.value;
    const old = was;
    was = r;
    if (old.view && (r.view !== old.view || r.entry !== old.entry)) {
      time(old);
    }
    if (r.view !== old.view) {
      tell({ t: "page" });
    }
    const change = r.entry && { change: r.entry };
    if (change && r.entry !== old.entry) {
      tell({ t: "open", kind: "change", ...change });
    }
    if (r.node !== undefined && (r.node !== old.node || r.doc !== old.doc)) {
      tell({ t: "open", kind: "node", ...change, id: `${r.doc}#${r.node}` });
    }
    if (r.file && r.file !== old.file) {
      tell({ t: "open", kind: "file", ...change, id: r.file });
    }
    if (r.step !== undefined && r.step !== old.step) {
      tell({ t: "open", kind: "step", ...change, n: r.step });
    }
  });
  // How big the change opened is, once it's read: told once for each time it's opened
  let sized: string | undefined;
  const size = effect(() => {
    const { entry } = route.value;
    const r = entry && reviews.value.get(entry);
    if (entry === sized || (entry && !r)) {
      return;
    }
    sized = entry;
    if (entry && r) {
      const { added, removed } = stats(r);
      tell({
        t: "size",
        change: entry,
        files: r.files.length,
        lines: added + removed,
        flows: r.docs.length,
        flags: untracked(() => openIn(entry, r).length),
      });
    }
  });
  const every = setInterval(() => void flush(), EVERY);
  return () => {
    time();
    hearUsed();
    watch();
    size();
    gone.abort();
    clearInterval(every);
    return flush();
  };
}

let stop: (() => Promise<void>) | undefined;
const end = async () => {
  await stop?.();
  stop = undefined;
};
/** Records, or no longer, as the server says now. */
function follow(now: Recorded) {
  recorded.value = now;
  const { record } = src.value;
  if (!now.on) {
    void end();
  } else if (!stop && record) {
    stop = start(record);
  }
}

/** Asks the server whether it records; where there's none, a snapshot page, nothing is asked nor recorded. */
export async function load() {
  const now = await src.value.recorded?.().catch(() => undefined);
  if (now) {
    follow(now);
  }
}

const refused = (e: unknown) =>
  toast(e instanceof Error ? e.message : String(e));

/** Turns it on or off, for every page of the app; off, what this one did till then is written first. */
export async function turn(on: boolean) {
  if (!on) {
    await end();
  }
  await src.value.setRecorded?.(on).then(follow, refused);
}

/** Deletes what was recorded. */
export const drop = () =>
  src.value
    .dropRecorded?.()
    .then(load)
    .then(() => toast("What was recorded is deleted"), refused);

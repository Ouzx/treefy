import { effect } from "@preact/signals";
import { render } from "preact";

import { appWindow, browserKey } from "./lib/appwin";
import { color, warm } from "./lib/highlight";
import { watchRing } from "./lib/ring";
import { wake } from "./lib/sound";
import { store as kept } from "./lib/util";
import { api, snapshot } from "./source";
import {
  active,
  fromHash,
  isFilling,
  listen,
  loadReview,
  names,
  open,
  project,
  readFile,
  route,
  settings,
  src,
  toHash,
} from "./store";
import type { Snapshot } from "./types";
import { Shell } from "./ui/Shell";

import "./styles.css";

declare global {
  interface Window {
    TREEFY_SNAPSHOT?: Snapshot;
  }
}

const data = window.TREEFY_SNAPSHOT;
// The run's key, when the link carried it, kept here and gone from the address, as is the one-load code the server took
const link = new URL(location.href);
const key = link.searchParams.get("key") ?? undefined;
// The project the link names, as the server's POST /api/open sends one: it opens first
const asked = link.searchParams.get("project") ?? "";
if (["key", "once", "project"].some((p) => link.searchParams.has(p))) {
  link.searchParams.delete("key");
  link.searchParams.delete("once");
  link.searchParams.delete("project");
  history.replaceState(history.state, "", link);
}
src.value = data ? snapshot(data) : api(key);

// In the app window treefy app opened: no browser menu outside a field, our own menus kept, and none of the browser's shortcuts
// that break the app's feel; the dev server keeps the developer tools and the menu (lib/appwin.ts)
if (appWindow(location.search, !!data)) {
  const devtools = import.meta.env.DEV;
  addEventListener(
    "keydown",
    (e) => browserKey(e, devtools) && e.preventDefault(),
    true
  );
  addEventListener("contextmenu", (e) => {
    if (
      !devtools &&
      !(e.target as Element).closest?.(
        'input, textarea, select, [contenteditable="true"]'
      )
    ) {
      e.preventDefault();
    }
  });
}

// The local app keeps its place in the address, each move a step of the browser's history; a snapshot page (an artifact) keeps it in memory
if (!data) {
  const start = fromHash(location.hash);
  if (start) {
    route.value = start;
  }
  let first = true;
  effect(() => {
    const h = toHash(route.value);
    if (h !== location.hash) {
      history[first || isFilling() ? "replaceState" : "pushState"](null, "", h);
    }
    first = false;
  });
  const back = () => {
    const r = fromHash(location.hash);
    if (r && toHash(r) !== toHash(route.value)) {
      route.value = r;
    }
  };
  addEventListener("popstate", back);
  addEventListener("hashchange", back);
}

void (async () => {
  try {
    names.value = await src.value.projects();
  } catch (e) {
    names.value = [];
    document.getElementById("app")!.textContent =
      `treefy couldn't reach its server: ${e instanceof Error ? e.message : String(e)}`;
    return;
  }
  watchRing(document);
  // The chime's way out wakes as a press starts, so the chime a click brings rings on it
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, () => settings.value.sound && wake(), true);
  }
  render(<Shell />, document.getElementById("app")!);
  // ?perf: each move's time against 100 ms, in a corner
  if (new URLSearchParams(location.search).has("perf")) {
    void import("./ui/Perf").then((perf) => perf.start());
  }
  // The project the link asked for, else the one open before this load, while the server still serves them; else the one it started with
  const last = kept.get<string>("treefy:project", "");
  const first =
    [asked, last].find((n) => names.value.includes(n)) ?? names.value[0];
  // Listening first: a tour started while the first repo reads swaps the source, and its sample has no events to listen to
  listen();
  if (first) {
    await open(first);
  }
  // Once the page is idle: the grammars, then the files the review changes, colored ahead in the worker; a grammar's rules turn
  // into regular expressions as code first uses them, so real code readies them as a sample can't, and opening one of these is instant
  setTimeout(async () => {
    warm();
    const entry = active.value;
    const r = entry
      ? await loadReview(entry).catch(() => undefined)
      : undefined;
    for (const f of (r?.files ?? [])
      .filter((x) => !x.binary && x.status !== "deleted")
      .slice(0, 6)) {
      const text = await readFile(f.path, { entry: entry!, side: "head" });
      if (text) {
        color(f.path, text.replace(/\n$/, ""), () => {});
      }
    }
    // And the first tree docs, which the Docs tab and the flows open: Markdown's grammar is the slowest to ready
    for (const d of project.value?.catalog.flows.slice(0, 2) ?? []) {
      const text = await readFile(d.path);
      if (text) {
        color(d.path, text.replace(/\n$/, ""), () => {});
      }
    }
  }, 1200);
})();

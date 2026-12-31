import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";

import { Avatar, Empty, Loading, useEvery, useSlide } from "../../shared/bits";
import { Guard } from "../../shared/Guard";
import {
  Alert,
  Arrow,
  Branch,
  Check,
  Code,
  Columns,
  Diff,
  Folder,
  Logo,
  Orbit,
  Pulse,
  Question,
  Refresh,
  Search,
  UpDown,
  Wand,
} from "../../shared/icons";
import { hit, inField, matches, ticks, which } from "../../shared/keys";
import type { Action } from "../../shared/keys";
import { Lightbox } from "../../shared/Lightbox";
import { Menu } from "../../shared/Menu";
import { travel } from "../../shared/nav";
import { leftOver } from "../../shared/onward";
import {
  entryIn,
  graph,
  inside,
  leadEntry,
  prsHere,
  remotes,
} from "../../shared/prs";
import { flash, scrollerOf, scrollPane } from "../../shared/scroll";
import { Keyed, Keys, Tip, tip } from "../../shared/Tip";
import { ago } from "../../shared/util";
import { openInEditor } from "../../shared/where";
import {
  boxQuery,
  failure,
  go,
  helpOpen,
  here,
  home,
  name,
  names,
  paletteOpen,
  project,
  redo,
  route,
  sessionOpen,
  set,
  settings,
  settingsOpen,
  src,
  toast,
  toasts,
  undo,
  writeNote,
} from "../../store";
import type { Tab, View } from "../../store";
import type { Entry } from "../../types";
import { DiffView } from "../diff/Diff";
import { Draw, pasted } from "../draw/Draw";
import { Files } from "../files/Files";
import { FindBar, findKey } from "../find/FindBar";
import { Help } from "../help/Help";
import { Tour } from "../help/Tour";
import { Overview } from "../overview/Overview";
import { nextYours } from "../overview/turns";
import { Palette } from "../palette/Palette";
import { PeekKeys } from "../peek/Peek";
import { Confirm } from "../prs/actions";
import { Atlas } from "../prs/Atlas";
import { sync, synced, syncing } from "../prs/Prs";
import { ReviewView } from "../review/Review";
import { askingVerdict, GitHubVerdict } from "../review/Verdict";
import { Mention, notePicked } from "../session/Mention";
import { nextNote, SessionDock } from "../session/Session";
import { SettingsButton, SettingsDialog } from "../settings/Settings";
import { Sheet } from "../time/Sheet";
import { Timer } from "../time/Timer";
import { Wizard } from "../wizard/Wizard";
import { EntryMenu, OnGitHub } from "./EntryMenu";
import { viewTo } from "./pages";
import { asking, GitHubLink, Projects, Submodules } from "./Projects";
import { slide, zen } from "./zen";
import { ZenTab } from "./ZenTab";

/**
 * The views, in the order of their number keys: the ones a review goes through at the left, the ones for looking around at the right
 * (ADR-141). Each says what it's for in its tooltip, beside its key.
 */
const TABS: {
  view: Tab;
  label: string;
  Icon: typeof Pulse;
  says: string;
}[] = [
  {
    view: "overview",
    label: "Overview",
    Icon: Pulse,
    says: "Whose move each change waits on",
  },
  {
    view: "review",
    label: "Review",
    Icon: Columns,
    says: "The change by its flows",
  },
  {
    view: "wizard",
    label: "Wizard",
    Icon: Wand,
    says: "The change a step at a time",
  },
  {
    view: "diff",
    label: "Diff",
    Icon: Diff,
    says: "The change file by file",
  },
  {
    view: "prs",
    label: "PRs",
    Icon: Branch,
    says: "Every PR and branch on one map",
  },
  {
    view: "files",
    label: "Files",
    Icon: Code,
    says: "Every file, and the nodes that name it",
  },
  {
    view: "docs",
    label: "Docs",
    Icon: Orbit,
    says: "Every tree doc on one map",
  },
];
/** The first of the views at the right. */
const RIGHT: Tab = "prs";

/** The entry a review opens on when none is picked: the first variant, else the newest commit. */
export const firstEntry = (entries: Entry[]) => leadEntry(entries, prsHere());

/** Whether gh answered for the project open, for every repo of it: until then the change picker says its PRs are loading. */
export const prsRead = () =>
  graph.value?.at === name.value && inside.value?.at === name.value;

/** Goes to a view, on the change open, as it was left there or at what's picked here (pages.ts#viewTo). */
export const goView = (view: View) => go(viewTo(view));

/** The keys that open something over the page. */
const OVER: ReadonlySet<Action> = new Set([
  "help",
  "settings",
  "box",
  "session",
  "note",
]);

export function Shell() {
  const p = project.value;
  const r = route.value;
  // The tab underline slides to the view open, across the room between the two sides
  const tabs = useSlide<HTMLElement>(r.view, '[aria-current="page"]');
  useEffect(() => {
    let bt: { n: number; at: number } | undefined;
    const keys = (e: KeyboardEvent) => {
      // A drawn tree's page is the tree alone: a key for a dialog, the box or the session does nothing, as one opened would show only
      // on the next page
      const alone = route.value.view === "draw";
      // F1 the keys, F2 the settings, F3 (or Ctrl or ⌘ and K, or P) the box: each opens and, pressed again, closes, in a field too,
      // as what they open has its search field's focus; so does the code's search, as the browser's own Ctrl or ⌘ keys do. Ctrl or ⌘
      // and Shift and P opens the box at its commands, as VS Code's does
      const open =
        ((e.ctrlKey || e.metaKey) && hit(e, "box")) || /^F[123]$/.test(e.key)
          ? which(e, ["help", "settings", "box"])
          : undefined;
      if (open) {
        e.preventDefault();
        const on = { help: helpOpen, settings: settingsOpen, box: paletteOpen }[
          open
        ];
        if (!e.repeat && !alone) {
          if (!on.value && matches(e, "Mod+Shift+P")) {
            boxQuery.value = ">";
          }
          on.value = !on.value;
        }
        return;
      }
      // F4 shows or hides the review session, as T does, from its text box or any field too
      if (e.key === "F4" && hit(e, "session")) {
        e.preventDefault();
        if (!e.repeat && !alone) {
          sessionOpen.value = !sessionOpen.value;
        }
        return;
      }
      // On Review, the Wizard and Diff, the page's own find, opened and closed so; elsewhere Files' code search (modules/find/FindBar.tsx#findKey)
      if (hit(e, "searchCode")) {
        e.preventDefault();
        if (!e.repeat) {
          findKey();
        }
        return;
      }
      // ` twice: the box at prs:, to switch to a PR by its name; a third time, at projects:. Counted on the key, so a third that lands
      // before the box draws, or in its field before the caret moves, still turns it; never in another field
      if (
        hit(e, "switchPr") &&
        !e.repeat &&
        !alone &&
        (!inField(e) || (e.target as Element).closest(".palette"))
      ) {
        bt = ticks(bt, e.timeStamp);
        const scrim = document.querySelector(".scrim");
        if (bt.n === 2 && !scrim) {
          e.preventDefault();
          boxQuery.value = "prs: ";
          paletteOpen.value = true;
          return;
        }
        if (bt.n === 3 && paletteOpen.value) {
          e.preventDefault();
          bt = undefined;
          boxQuery.value = "projects: ";
          return;
        }
        if (!scrim) {
          return;
        }
      }
      if (inField(e)) {
        // Esc leaves a field on the page, so its keys are the page's again; a dialog's, the box's or the session's closes them first
        if (hit(e, "close")) {
          (e.target as HTMLElement).blur();
        }
        return;
      }
      // Back and forward, as the browser's own Alt+arrows and the mouse's side buttons go, where the app keeps its place in the address
      const a = which(e, [
        "back",
        "forward",
        "undo",
        "redo",
        "help",
        "settings",
        ...(document.querySelector(".scrim")
          ? []
          : ([
              "overview",
              "review",
              "wizard",
              "diff",
              "prs",
              "files",
              "docs",
              "box",
              "session",
              "nextNote",
              "note",
              "yours",
              "refresh",
              "editor",
              "wholeFile",
              "zen",
            ] as const)),
      ]);
      if (!a) {
        return;
      }
      // A step not taken here (a preview's first) is the browser's: its own back goes on
      if (a === "back" || a === "forward") {
        if ((a === "back" ? travel.back : travel.forward)()) {
          e.preventDefault();
        }
        return;
      }
      e.preventDefault();
      if (alone && OVER.has(a)) {
        return;
      }
      if (a === "undo" || a === "redo") {
        // Ctrl or ⌘+Z takes the last mark, resolve, delete or git action back, and with Shift (or Y) takes it again; in a field it
        // stays the field's own. What changed lights up where it is, once the place it was taken in has drawn
        void (a === "undo" ? undo() : redo()).then(
          (done) =>
            done &&
            setTimeout(() => {
              for (const el of document.querySelectorAll(
                ".chg.sel, .grp.sel, .nodecard.sel"
              )) {
                flash(el);
              }
            }, 150)
        );
      } else if (a === "help") {
        helpOpen.value = !helpOpen.value;
      } else if (a === "settings") {
        settingsOpen.value = !settingsOpen.value;
      } else if (a === "box") {
        paletteOpen.value = true;
      } else if (a === "session") {
        sessionOpen.value = !sessionOpen.value;
      } else if (a === "nextNote") {
        nextNote();
      } else if (a === "note") {
        if (!notePicked()) {
          (here.note ?? (() => writeNote()))();
        }
      } else if (a === "yours") {
        void nextYours();
      } else if (a === "wholeFile") {
        const lines = settings.value.lines === "whole" ? "around" : "whole";
        set({ lines });
        toast(
          lines === "whole"
            ? "Whole file: every card's file whole, its changes in it"
            : "Around the changes: a row opens the lines between them"
        );
      } else if (a === "refresh") {
        void sync(name.value, "asked");
      } else if (a === "editor") {
        void openInEditor();
      } else if (a === "zen") {
        zen.value = !zen.value;
      } else {
        goView(a);
      }
    };
    document.addEventListener("keydown", keys);
    // A tree pasted anywhere outside a field draws on a page of its own
    const paste = (e: ClipboardEvent) => {
      if (!inField(e)) {
        pasted(e);
      }
    };
    document.addEventListener("paste", paste);
    // The arrows, or Shift and W or S, scroll the right side, what you read, whichever side the keys are on (ADR-111, ADR-140): the
    // dialog, the menu or what a press opened (the legend, your agent's words) on top first, never the page under it; else the view's
    // pane, else the one under the pointer.
    // On the window, after every view's own keys, so a view that moves with them (the atlases' camera) has them first
    const pointer = { x: 0, y: 0 };
    const at = (e: PointerEvent) => (
      (pointer.x = e.clientX),
      (pointer.y = e.clientY)
    );
    const scroll = (e: KeyboardEvent) => {
      if (e.defaultPrevented || inField(e)) {
        return;
      }
      const a = which(e, [
        "scrollUp",
        "scrollDown",
        "scrollLeft",
        "scrollRight",
        "pageUp",
        "pageDown",
      ]);
      if (!a) {
        return;
      }
      e.preventDefault();
      const top = [
        ...document.querySelectorAll(
          ".scrim .modal, .menu, :popover-open:not(.cpeek)"
        ),
      ].at(-1);
      const box = top
        ? [
            top,
            ...top.children,
            // Beside a sidebar, its rows
            ...top.querySelectorAll(".sbody2"),
          ].find(
            (x) =>
              x.scrollHeight > x.clientHeight &&
              /auto|scroll/.test(getComputedStyle(x).overflowY)
          )
        : // What the view says you read; else the pane the keys focused in, else the one under the pointer
          (here.read?.() ??
          (document.activeElement === document.body
            ? undefined
            : scrollerOf(document.activeElement)) ??
          scrollerOf(document.elementFromPoint(pointer.x, pointer.y)) ??
          document.scrollingElement);
      if (!box) {
        return;
      }
      const dir = {
        scrollUp: "up",
        pageUp: "up",
        scrollDown: "down",
        pageDown: "down",
        scrollLeft: "left",
        scrollRight: "right",
      } as const;
      // Sideways, the code picked, to a line's end: the first of it that scrolls sideways, a card's code as one (ADR-123), else a
      // block of its own, as old beside new
      const side = a === "scrollLeft" || a === "scrollRight";
      const code =
        side &&
        [...box.querySelectorAll(".sel :is(.cscroll, .lines)")].find(
          (x) =>
            x.scrollWidth > x.clientWidth &&
            /auto|scroll|hidden/.test(getComputedStyle(x).overflowX)
        );
      scrollPane(
        code || box,
        dir[a],
        a === "pageUp" || a === "pageDown",
        e.repeat
      );
    };
    window.addEventListener("pointermove", at, { passive: true });
    window.addEventListener("keydown", scroll);
    return () => {
      document.removeEventListener("keydown", keys);
      document.removeEventListener("paste", paste);
      window.removeEventListener("pointermove", at);
      window.removeEventListener("keydown", scroll);
    };
  }, []);

  // Zen, by its key, the box or the setting it starts by: with it on, the page opens with no bars, before the paint
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("zen", zen.value);
    return zen.subscribe(slide);
  }, []);
  // A drawn tree's page is its own: treefy's mark and the tree, no header
  if (r.view === "draw") {
    return <Draw />;
  }
  const entry = p && entryIn(p, r.entry);
  return (
    <div class="shell">
      <header class="topbar">
        <div class="bar">
          <button
            type="button"
            class="brand"
            style={{ border: 0, background: "none", padding: 0 }}
            onClick={() => go(home())}
            aria-label="treefy, home"
          >
            <Logo class="brand-mark" />
            <span class="brand-word">treefy</span>
          </button>
          {names.value.length > 0 && <span class="slash">/</span>}
          {names.value.length > 0 && (
            <Menu
              name="project"
              label="Switch project"
              trigger={() => (
                <button
                  type="button"
                  class="switch"
                  aria-busy={!p && !failure.value}
                >
                  <Avatar repo name={name.value || "treefy"} />
                  <span class="label" title={name.value}>
                    {name.value || "…"}
                  </span>
                  {/* A project opened says it's loading until it's read */}
                  {!p && !failure.value ? (
                    <span class="spinner small" aria-label="Loading" />
                  ) : (
                    <UpDown size={14} class="chev" />
                  )}
                </button>
              )}
            >
              {(close) => <Projects close={close} />}
            </Menu>
          )}
          {p &&
            (r.view === "review" ||
              r.view === "wizard" ||
              r.view === "docs" ||
              r.view === "diff" ||
              (r.view === "files" && r.entry)) && (
              <>
                <span class="slash">/</span>
                <EntryMenu
                  entries={p.entries}
                  remote={remotes.value}
                  current={entry}
                  // Another change: this page of it as it was left, nothing picked in the old one carried over
                  onPick={(e) => go(viewTo(r.view, e.id))}
                />
                <OnGitHub entry={entry?.id} />
              </>
            )}
          <span class="spacer" />
          <div class="seek">
            <button
              type="button"
              class="search"
              onClick={() => (paletteOpen.value = true)}
              aria-label="Search and run commands"
            >
              <Search size={14} />
              <span class="lbl">Search flows, nodes, files…</span>
              <Keys chord="Mod+K" />
            </button>
            <Timer />
          </div>
          {src.value.sync && <SyncButton />}
          <SettingsButton />
          <button
            type="button"
            class="iconbtn roomy"
            onClick={() => (helpOpen.value = true)}
            aria-label="Help"
            {...tip("Help: the keys, the marks, a tour", "help")}
          >
            <Question />
          </button>
        </div>
        <nav class="tabs" aria-label="Views" ref={tabs}>
          {TABS.map((t) => (
            <Fragment key={t.view}>
              {t.view === RIGHT && <span class="spacer" />}
              <button
                type="button"
                class="tab"
                aria-label={t.label}
                aria-current={r.view === t.view ? "page" : undefined}
                onClick={() => goView(t.view)}
                {...tip(t.says, t.view)}
              >
                <t.Icon size={15} />
                <span class="tlbl">{t.label}</span>
              </button>
            </Fragment>
          ))}
        </nav>
        <ZenTab />
      </header>
      <main>
        {p ? (
          // A page that fails to draw says so under the bar, which still goes everywhere
          <Guard
            of={`${name.value} ${r.view} ${r.entry}`}
            instead={(why) => (
              <Empty icon={<Alert />} title="This page can't be drawn">
                {why}
              </Empty>
            )}
          >
            {/* Drawn anew as a file's changes are split into cards or joined */}
            <Page key={String(settings.value.split)} view={r.view} />
          </Guard>
        ) : failure.value ? (
          <Empty icon={<Alert />} title="This repo can't be read">
            {failure.value}
          </Empty>
        ) : names.value.length === 0 ? (
          // Opened from the menu with no repo yet: the switcher's connect form, open
          <Empty icon={<Folder />} title="Connect a repo to review">
            <p>
              A folder in a git repo, or a GitHub link. treefy keeps it for the
              next time.
            </p>
            <div class="first-repo">
              <Projects close={() => {}} start />
            </div>
          </Empty>
        ) : (
          <Loading text="Reading the repo…" />
        )}
      </main>
      <FindBar />
      {paletteOpen.value && <Palette />}
      {helpOpen.value && <Help />}
      {settingsOpen.value && <SettingsDialog />}
      {asking.value?.kind === "github" && <GitHubLink />}
      {askingVerdict.value && <GitHubVerdict />}
      {asking.value?.kind === "submodules" && (
        <Submodules of={asking.value.of} list={asking.value.list} />
      )}
      <SessionDock />
      <Tour />
      <Mention />
      <PeekKeys />
      <Confirm />
      <Lightbox />
      <Tip />
      <div class="toasts" aria-live="polite">
        <LeftOver />
        {toasts.value.map((t) => (
          <div key={t.id} class={`toast ${t.out ? "out" : ""}`}>
            <span>
              <Keyed text={t.text} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** What a check left the other way (shared/onward.ts): quiet, in the toasts' corner, a press going there. */
function LeftOver() {
  const at = leftOver.value;
  return at ? (
    <button type="button" class="toast leftover" onClick={at.go}>
      {at.n} left {at.up ? "above" : "below"}
      <Arrow size={13} class={at.up ? "up" : "down"} />
    </button>
  ) : null;
}

function Page({ view }: { view: View }) {
  if (view === "review") {
    return <ReviewView />;
  }
  if (view === "wizard") {
    return <Wizard />;
  }
  if (view === "docs") {
    return <Atlas key={view} kind="docs" />;
  }
  if (view === "prs") {
    return <Atlas key={view} kind="prs" />;
  }
  if (view === "files") {
    return <Files />;
  }
  if (view === "diff") {
    return <DiffView />;
  }
  if (view === "time") {
    return <Sheet />;
  }
  return <Overview />;
}

/**
 * Refresh, from any page: every repo fetched and the PRs read again (modules/prs/Prs.tsx#sync), no file of yours touched. It turns
 * while one runs, by itself every five minutes too, ticks as it's over, and says when the last was, or which repo couldn't be
 * fetched, a dot on it till the next.
 */
function SyncButton() {
  const at = name.value;
  const busy = syncing.value.has(at);
  const last = synced.value[at];
  const [over, setOver] = useState(false);
  useEvery(30_000);
  // One just over, by the button, its key or the clock: a tick for a moment
  useEffect(() => {
    if (!busy) {
      return;
    }
    return () => {
      setOver(true);
      setTimeout(() => setOver(false), 1400);
    };
  }, [busy]);
  const failed = !busy && last?.error;
  return (
    <button
      type="button"
      class={`iconbtn roomy syncb ${busy ? "busy" : ""} ${failed ? "failed" : ""}`}
      onClick={() => void sync(at, "asked")}
      aria-busy={busy}
      aria-label="Refresh: fetch every repo, and read the PRs again"
      {...tip(
        busy
          ? "Fetching every repo, and reading the PRs…"
          : failed
            ? `Not all fetched: ${last.error}`
            : `Fetch every repo, and read the PRs again${last ? `. Last: ${ago(last.at)}` : ""}`,
        "refresh"
      )}
    >
      {over && !busy && !failed ? <Check /> : <Refresh />}
    </button>
  );
}

import { signal } from "@preact/signals";
import { Fragment } from "preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import {
  Avatar,
  Empty,
  EntryIcon,
  flash,
  Keyed,
  Keys,
  Loading,
  Menu,
  Modal,
  onTop,
  scrollerOf,
  scrollPane,
  Tabs,
  Tip,
  tip,
  useSlide,
} from "../../shared/bits";
import {
  Alert,
  Branch,
  ChevronRight,
  Code,
  Columns,
  Folder,
  Link,
  Logo,
  Monitor,
  Moon,
  Mute,
  Orbit,
  PathIcon,
  Pulse,
  PullRequest,
  Question,
  Search,
  Sun,
  UpDown,
  Volume,
  Wand,
  X,
} from "../../shared/icons";
import {
  caps,
  findKeys,
  hit,
  inField,
  matches,
  twice,
  which,
} from "../../shared/keys";
import { travel } from "../../shared/nav";
import {
  leadEntry,
  pickerGroups,
  prsByEntry,
  titleOf,
  viewOn,
  withWorktrees,
} from "../../shared/prs";
import { openInEditor } from "../../shared/where";
import {
  cycleTheme,
  failure,
  go,
  helpOpen,
  here,
  name,
  names,
  open,
  boxQuery,
  paletteOpen,
  patch,
  project,
  redo,
  route,
  sessionOpen,
  set,
  settings,
  settingsOpen,
  src,
  startedWith,
  toast,
  toasts,
  undo,
  writeNote,
} from "../../store";
import type { Tab, View } from "../../store";
import type { Entry } from "../../types";
import { Draw, pasted } from "../draw/Draw";
import { Files } from "../files/Files";
import { FindBar, findKey } from "../find/FindBar";
import { LegendButton, LegendTab } from "../help/Legend";
import { canTour, helpTab, Tour, TourOffer, ToursTab } from "../help/Tour";
import { Overview } from "../overview/Overview";
import { Palette } from "../palette/Palette";
import { PeekKeys } from "../peek/Peek";
import { Atlas } from "../prs/Atlas";
import { Confirm, graph, TurnBell } from "../prs/Prs";
import { ReviewView } from "../review/Review";
import { nextYours } from "../review/Verdict";
import { Mention, notePicked } from "../session/Mention";
import { nextNote, SessionDock } from "../session/Session";
import { SettingsButton, SettingsDialog } from "../settings/Settings";
import { Wizard } from "../wizard/Wizard";

const TABS: { view: Tab; label: string; icon: ComponentChildren }[] = [
  { view: "overview", label: "Overview", icon: <Pulse size={15} /> },
  { view: "review", label: "Review", icon: <Columns size={15} /> },
  { view: "wizard", label: "Wizard", icon: <Wand size={15} /> },
  { view: "prs", label: "PRs", icon: <Branch size={15} /> },
  { view: "files", label: "Files", icon: <Code size={15} /> },
  { view: "docs", label: "Docs", icon: <Orbit size={15} /> },
];

/** The entry a review opens on when none is picked: the first variant, else the newest commit. */
export const firstEntry = (entries: Entry[]) => leadEntry(entries, prsHere());

/** Each branch here's PR, by its review entry, as the PRs last read say; none before they're read. */
export const prsHere = () =>
  prsByEntry(graph.value?.at === name.value ? graph.value.g.prs : []);

/** Goes to a view, on the change open; Review and the Wizard on the lead one when none is; the PRs on the open change's PR. */
export const goView = (view: View) => go(viewTo(view));

/** Where a tab, its key or the box goes for a view (viewOn). */
export const viewTo = (view: View) =>
  viewOn(view, project.value?.entries ?? [], prsHere(), route.value.entry);

/** The chime muted, or ringing again, from the top bar, the box or its key. */
export function flipMute() {
  set({ sound: !settings.value.sound });
  toast(settings.value.sound ? "The chime rings again" : "The chime is muted");
}

export function Shell() {
  const p = project.value;
  const r = route.value;
  // The tab underline slides to the view open
  const tabs = useSlide<HTMLElement>(r.view, '[aria-current="page"]');
  useEffect(() => {
    let tick: { what: string; at: number } | undefined;
    const keys = (e: KeyboardEvent) => {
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
        if (!e.repeat) {
          if (!on.value && matches(e, "Mod+Shift+P")) {
            boxQuery.value = ">";
          }
          on.value = !on.value;
        }
        return;
      }
      // On Review and the Wizard, the page's own find, opened and closed so; elsewhere Files' code search (ui/Find.tsx#findKey)
      if (hit(e, "searchCode")) {
        e.preventDefault();
        if (!e.repeat) {
          findKey();
        }
        return;
      }
      if (inField(e)) {
        // Esc leaves a field on the page, so its keys are the page's again; a dialog's, the box's or the session's closes them first
        if (hit(e, "close")) {
          (e.target as HTMLElement).blur();
        }
        return;
      }
      // ` twice: the box at prs:, to switch to a PR by its name
      if (hit(e, "switchPr") && !document.querySelector(".scrim")) {
        const was = tick;
        tick = { what: "switchPr", at: e.timeStamp };
        if (!e.repeat && twice(was, "switchPr", e.timeStamp)) {
          e.preventDefault();
          tick = undefined;
          boxQuery.value = "prs: ";
          paletteOpen.value = true;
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
              "prs",
              "files",
              "docs",
              "box",
              "session",
              "nextNote",
              "note",
              "yours",
              "theme",
              "center",
              "mute",
              "editor",
              "details",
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
      } else if (a === "theme") {
        cycleTheme();
      } else if (a === "details") {
        set({ details: !settings.value.details });
      } else if (a === "center") {
        set({ centered: !settings.value.centered });
      } else if (a === "mute") {
        flipMute();
      } else if (a === "editor") {
        void openInEditor();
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
    // The arrows scroll where you are: the dialog or the menu on top, never the page under it; else the view's pane, else the one
    // under the pointer. On the window, after every view's own keys, so a view that moves with them (the atlases' camera) has them first
    const pointer = { x: 0, y: 0 };
    const at = (e: PointerEvent) => (
      (pointer.x = e.clientX),
      (pointer.y = e.clientY)
    );
    const scroll = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        inField(e) ||
        document.querySelector(":popover-open")
      ) {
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
      const top = [...document.querySelectorAll(".scrim .modal, .menu")].at(-1);
      const box = top
        ? [top, ...top.children].find(
            (x) =>
              x.scrollHeight > x.clientHeight &&
              /auto|scroll/.test(getComputedStyle(x).overflowY)
          )
        : // The view's pane for the keys' side, else the one the keys focused in, else the one under the pointer
          (here.pane?.() ??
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
      // Sideways, the code picked: its lines scroll on their own to a line's end
      const side = a === "scrollLeft" || a === "scrollRight";
      scrollPane(
        (side && box.querySelector(".sel .lines")) || box,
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

  // A drawn tree's page is its own: treefy's mark and the tree, no header
  if (r.view === "draw") {
    return <Draw />;
  }
  const entry = p?.entries.find((e) => e.id === r.entry);
  return (
    <div>
      <header class="topbar">
        <div class="bar">
          <button
            type="button"
            class="brand"
            style={{ border: 0, background: "none", padding: 0 }}
            onClick={() => go({ view: "overview" })}
            aria-label="treefy, overview"
          >
            <Logo class="brand-mark" />
            <span class="brand-word">treefy</span>
          </button>
          {names.value.length > 0 && <span class="slash">/</span>}
          {names.value.length > 0 && (
            <Menu
              label="Switch project"
              trigger={() => (
                <button type="button" class="switch">
                  <Avatar name={name.value || "treefy"} />
                  <span class="label">{name.value || "…"}</span>
                  <UpDown size={14} class="chev" />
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
              (r.view === "files" && r.entry)) && (
              <>
                <span class="slash">/</span>
                <EntryMenu
                  entries={p.entries}
                  current={entry}
                  // Another change: nothing picked in the old one carries over
                  onPick={(e) =>
                    patch({
                      entry: e.id,
                      doc: undefined,
                      node: undefined,
                      file: undefined,
                      hunk: undefined,
                      commits: undefined,
                      step: undefined,
                      line: undefined,
                      to: undefined,
                      symbol: undefined,
                      side: undefined,
                    })
                  }
                />
              </>
            )}
          <span class="spacer" />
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
          <TurnBell />
          <MuteButton />
          <ThemeButton />
          <SettingsButton />
          <button
            type="button"
            class="iconbtn roomy"
            onClick={() => (helpOpen.value = true)}
            aria-label="Keyboard shortcuts"
            {...tip("Keyboard shortcuts and tours", "help")}
          >
            <Question />
          </button>
        </div>
        <nav class="tabs" aria-label="Views" ref={tabs}>
          {TABS.map((t) => (
            <button
              type="button"
              key={t.view}
              class="tab"
              aria-label={t.label}
              aria-current={r.view === t.view ? "page" : undefined}
              onClick={() => goView(t.view)}
              {...tip(t.label, t.view)}
            >
              {t.icon}
              <span class="tlbl">{t.label}</span>
            </button>
          ))}
          {p && <LegendButton />}
        </nav>
      </header>
      <main>
        {p ? (
          <Page view={r.view} />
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
      {asking.value?.kind === "submodules" && (
        <Submodules of={asking.value.of} list={asking.value.list} />
      )}
      <SessionDock />
      <TourOffer />
      <Tour />
      <Mention />
      <PeekKeys />
      <Confirm />
      <Tip />
      <div class="toasts" aria-live="polite">
        {toasts.value.map((t) => (
          <div key={t.id} class={`toast ${t.out ? "out" : ""}`}>
            <Keyed text={t.text} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A dialog the connect buttons open: a GitHub link to connect, or the submodules of a repo just connected, to connect as well. */
const asking = signal<
  | { kind: "github" }
  | {
      kind: "submodules";
      of: string;
      list: { path: string; folder: string }[];
    }
  | undefined
>();

/** Connects a folder's repo or a GitHub link's and opens it; its submodules checked out there are offered next. */
async function attach(to: string) {
  const s = src.value;
  const { name: n, submodules } = await s.connect!(to.trim());
  names.value = await s.projects();
  if (n !== name.value) {
    go({ view: "overview" });
    void open(n);
  }
  if (submodules.length) {
    asking.value = { kind: "submodules", of: n, list: submodules };
  }
}

/** The project switcher's list: each repo, and with the server, a folder's repo connected through the system's dialog, a GitHub link's, or one disconnected. */
function Projects({
  close,
  start = false,
}: {
  close: () => void;
  start?: boolean;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pick = (n: string) => {
    close();
    if (n !== name.value) {
      go({ view: "overview" });
      void open(n);
    }
  };
  // Refused: the reason shows in place, under the list
  const run = (act: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    act()
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e))
      )
      .finally(() => setBusy(false));
  };
  const s = src.value;
  return (
    <>
      {names.value.length > 0 && <div class="mg">Projects</div>}
      {names.value.map((n) => (
        <div key={n} style={{ display: "flex", alignItems: "center" }}>
          <button
            type="button"
            class={`mi ${n === name.value ? "on" : ""}`}
            onClick={() => pick(n)}
          >
            <Avatar name={n} />
            <span>{n}</span>
            {n === name.value && <span class="faint">current</span>}
          </button>
          {n !== startedWith.value && s.disconnect && (
            <button
              type="button"
              class="iconbtn sm"
              aria-label={`Disconnect ${n}`}
              title="Disconnect"
              onClick={() =>
                run(async () => {
                  await s.disconnect!(n);
                  names.value = names.value.filter((x) => x !== n);
                  if (n === name.value) {
                    pick(names.value[0]!);
                  }
                })
              }
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {s.connect && (
        // A folder through the system's own dialog; a GitHub link in a dialog of its own
        <div class={`connect-row ${start ? "start" : ""}`}>
          {s.pick && (
            <button
              type="button"
              class={`btn ${start ? "" : "small"} primary`}
              disabled={busy}
              title="Pick a folder in your system's dialog"
              onClick={() =>
                run(async () => {
                  const to = await s.pick!();
                  if (to) {
                    await attach(to);
                    close();
                  }
                })
              }
            >
              <Folder size={14} />
              {busy ? "Connecting…" : "Browse…"}
            </button>
          )}
          <button
            type="button"
            class={`btn ${start ? "" : "small"} ghost`}
            disabled={busy}
            onClick={() => {
              close();
              asking.value = { kind: "github" };
            }}
          >
            <Link size={14} />
            GitHub link…
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          style={{
            padding: "8px 12px",
            color: "var(--red)",
            fontSize: "var(--text-md)",
            overflowWrap: "anywhere",
          }}
        >
          {error}
        </div>
      )}
    </>
  );
}

/** A GitHub repo connected by its link: gh clones it once into treefy's own folder, which a big one takes minutes for. */
function GitHubLink() {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; n: number }>();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const close = () => !busy && (asking.value = undefined);
  return (
    <Modal
      cls="pask"
      icon={<Link />}
      title="Connect a GitHub repo"
      onClose={close}
    >
      <form
        style={{ display: "contents" }}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          attach(link)
            .then(() => {
              if (asking.value?.kind === "github") {
                asking.value = undefined;
              }
            })
            .catch((x: unknown) =>
              setError((was) => ({
                text: x instanceof Error ? x.message : String(x),
                n: (was?.n ?? 0) + 1,
              }))
            )
            .finally(() => setBusy(false));
        }}
      >
        <div class="connect-gh">
          <p class="faint">
            Its link, as github.com/owner/name. treefy clones it once with gh,
            then keeps it for the next time.
          </p>
          <input
            ref={field}
            class="input"
            required
            disabled={busy}
            placeholder="https://github.com/owner/name"
            value={link}
            onInput={(e) => setLink(e.currentTarget.value)}
            aria-label="A GitHub repo's link"
          />
        </div>
        {error && (
          <p key={error.n} class="pask-no shake" role="alert">
            {error.text}
          </p>
        )}
        <div class="pask-foot">
          <button
            type="button"
            class="btn small ghost"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button type="submit" class="btn small primary" disabled={busy}>
            {busy && <span class="pspin" aria-hidden="true" />}
            {busy ? "Cloning…" : "Connect"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** A repo just connected has submodules checked out: the ones ticked are connected as repos of their own, each with its branches and PRs. */
function Submodules({
  of,
  list,
}: {
  of: string;
  list: { path: string; folder: string }[];
}) {
  const [ticked, setTicked] = useState(
    () => new Set(list.map((m) => m.folder))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; n: number }>();
  const close = () => !busy && (asking.value = undefined);
  const go = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const s = src.value;
      for (const m of list.filter((x) => ticked.has(x.folder))) {
        await s.connect!(m.folder);
      }
      names.value = await s.projects();
      toast(
        `Connected ${ticked.size === 1 ? "one submodule" : `${ticked.size} submodules`}: switch to ${ticked.size === 1 ? "it" : "each"} from the project menu`
      );
      asking.value = undefined;
    } catch (x) {
      setError((was) => ({
        text: x instanceof Error ? x.message : String(x),
        n: (was?.n ?? 0) + 1,
      }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      cls="pask"
      icon={<Folder />}
      title="Load its submodules as separate repos?"
      onClose={close}
    >
      <div class="connect-subs">
        <p class="faint">
          <b>{of}</b> has {list.length === 1 ? "a submodule" : "submodules"}.
          Each one you tick is connected as a repo of its own, with its own
          branches, reviews and PRs; its files stay in {of} too.
        </p>
        {list.map((m) => (
          <label key={m.folder} class="connect-sub">
            <input
              type="checkbox"
              checked={ticked.has(m.folder)}
              disabled={busy}
              onChange={(e) => {
                const next = new Set(ticked);
                if (e.currentTarget.checked) {
                  next.add(m.folder);
                } else {
                  next.delete(m.folder);
                }
                setTicked(next);
              }}
            />
            <PathIcon path={m.path} folder size={14} />
            <span class="mono">{m.path}</span>
          </label>
        ))}
      </div>
      {error && (
        <p key={error.n} class="pask-no shake" role="alert">
          {error.text}
        </p>
      )}
      <div class="pask-foot">
        <button
          type="button"
          class="btn small ghost"
          disabled={busy}
          onClick={close}
        >
          Not now
        </button>
        <button
          type="button"
          class="btn small primary"
          disabled={busy || ticked.size === 0}
          onClick={() => void go()}
        >
          {busy && <span class="pspin" aria-hidden="true" />}
          {ticked.size === 0
            ? "Connect"
            : `Connect ${ticked.size === 1 ? "it" : `these ${ticked.size}`}`}
        </button>
      </div>
    </Modal>
  );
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
  return <Overview />;
}

function EntryMenu({
  entries,
  current,
  onPick,
}: {
  entries: Entry[];
  current?: Entry;
  onPick: (e: Entry) => void;
}) {
  // A PR is what you review; its branch, its worktree and its commits are how it's made
  const by = withWorktrees(entries, prsHere());
  const now = current && titleOf(current, by.get(current.id));
  return (
    <Menu
      label="Switch the change under review"
      trigger={() => (
        <button type="button" class="switch" title={now?.sub}>
          {current && by.has(current.id) ? (
            <PullRequest size={14} />
          ) : (
            <EntryIcon entry={current} />
          )}
          <span
            class={`label ${current && by.has(current.id) ? "" : "mono"}`}
            style={{ fontSize: "var(--text-md)" }}
          >
            {now?.title ?? "Pick a change"}
          </span>
          {/* A PR's branch and the one it merges into, beside its title */}
          {current && by.has(current.id) && now?.sub && (
            <span class="sw-sub mono">{now.sub}</span>
          )}
          <UpDown size={14} class="chev" />
        </button>
      )}
    >
      {(close) => (
        <Picks
          entries={entries}
          current={current}
          onPick={(e) => (close(), onPick(e))}
        />
      )}
    </Menu>
  );
}

/** The picker's list: the PRs and the branches and worktrees with none; the commits behind Recent commits, or C, open while one is picked. */
function Picks({
  entries,
  current,
  onPick,
}: {
  entries: Entry[];
  current?: Entry;
  onPick: (e: Entry) => void;
}) {
  const [commits, setCommits] = useState(current?.target.kind === "commit");
  // C while the picker is open is its own, before the view's (Review's commits)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!inField(e) && hit(e, "commits")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setCommits((x) => !x);
      }
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, []);
  return (
    <>
      {pickerGroups(entries, prsHere()).map((g, i) => {
        const shut = i === 2 && !commits;
        return (
          <div key={g.title}>
            {i === 2 ? (
              <button
                type="button"
                class="mg mmore"
                aria-expanded={commits}
                onClick={() => setCommits(!commits)}
                {...tip(
                  commits
                    ? "Hide the recent commits"
                    : "Show the recent commits",
                  "commits"
                )}
              >
                <ChevronRight size={12} />
                Recent commits
              </button>
            ) : (
              <div class="mg">{g.title}</div>
            )}
            {!shut && !g.rows.length && <div class="mnone">{g.empty}</div>}
            {!shut &&
              g.rows.map(({ entry: e, pr }) => {
                const t = titleOf(e, pr);
                return (
                  <button
                    key={e.id}
                    type="button"
                    class={`mi ${e.id === current?.id ? "on" : ""}`}
                    onClick={() => onPick(e)}
                  >
                    {pr ? <PullRequest size={14} /> : <EntryIcon entry={e} />}
                    <span style={{ minWidth: 0 }}>
                      <span
                        class={pr ? "" : "mono"}
                        style={{ fontSize: "var(--text-md)" }}
                      >
                        {t.title}
                      </span>
                      {t.sub && (
                        <span class={`sub ${pr ? "mono" : ""}`}>{t.sub}</span>
                      )}
                    </span>
                    <span />
                  </button>
                );
              })}
          </div>
        );
      })}
    </>
  );
}

function ThemeButton() {
  const t = settings.value.theme;
  const next = t === "system" ? "light" : t === "light" ? "dark" : "system";
  return (
    <button
      type="button"
      class="iconbtn roomy"
      onClick={cycleTheme}
      aria-label={`Theme: ${t}. Switch to ${next}`}
      {...tip(`Theme: ${t}; switch to ${next}`, "theme")}
    >
      {t === "system" ? <Monitor /> : t === "light" ? <Sun /> : <Moon />}
    </button>
  );
}

/** The chime, muted or ringing, beside the theme. */
function MuteButton() {
  const on = settings.value.sound;
  return (
    <button
      type="button"
      class="iconbtn roomy"
      onClick={flipMute}
      aria-pressed={!on}
      aria-label={on ? "Mute the chime" : "Unmute the chime"}
      {...tip(
        on ? "Mute the chime" : "The chime is muted; let it ring",
        "mute"
      )}
    >
      {on ? <Volume /> : <Mute />}
    </button>
  );
}

/** The box's prefixes, which narrow what it finds, as written in it. */
const BOX: [string, string][] = [
  ["Commands, each with its key", ">"],
  ["Symbols in this file", "@"],
  ["Symbols anywhere", "#"],
  ["A line", ":"],
  ["History: contents:, message:, path:", "contents:"],
  ["The next kind of search; Shift for the one before", "Tab"],
];

/**
 * `?`: the legend, first, at the page you're on; the keys; and the tours where the app can take one, each a tab. It opens on the
 * legend unless asked for the tours (openTours).
 */
function Help() {
  const tab = canTour() || helpTab.value !== "tours" ? helpTab.value : "legend";
  // Closed however it closes, it opens on the legend next time
  useEffect(() => () => void (helpTab.value = "legend"), []);
  return (
    <Modal
      icon={<Question />}
      title="Help"
      onClose={() => (helpOpen.value = false)}
    >
      <Tabs
        label="Help"
        value={tab}
        onChange={(t) => (helpTab.value = t)}
        options={[
          { value: "legend", label: "Legend" },
          { value: "keys", label: "Shortcuts" },
          ...(canTour() ? [{ value: "tours" as const, label: "Tours" }] : []),
        ]}
      />
      {tab === "tours" ? (
        <ToursTab />
      ) : tab === "keys" ? (
        <KeysTab />
      ) : (
        <LegendTab />
      )}
    </Modal>
  );
}

/**
 * Every key, place by place, and a search over them: what they do, where, and their caps, every word typed. Its field waits for the
 * box's key, as /, or a click, so till then Q and E switch Help's tabs.
 */
function KeysTab() {
  const [q, setQ] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!inField(e) && hit(e, "box") && onTop(field.current)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        field.current?.focus();
      }
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, []);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = findKeys(q);
  const boxRows = BOX.filter(([label, chord]) => {
    const tokens = [
      ...`the box ${label}`.toLowerCase().split(/[^\p{L}\p{N}]+/u),
      ...caps(chord).map((x) => x.toLowerCase()),
    ];
    return words.every((w) => tokens.some((t) => t.startsWith(w)));
  });
  return (
    <>
      <div class="ksearch">
        <input
          class="input"
          type="search"
          placeholder="Search the keys: what they do, or the keys"
          aria-label="Search the keys"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          ref={field}
        />
        <Keys chord="/" />
      </div>
      <div class="mb">
        {!q.trim() && (
          <p class="kmotions">
            <strong>Tree motions</strong>{" "}
            <Keyed text="go the same way on every page and in every dialog: [[up]] [[down]] the list at hand, [[out]] [[in]] out and in, [[prevTab]] [[nextTab]] the tabs, [[act]] marks, [[scrollUp]] [[scrollDown]] scroll the side they're on. Pressed twice, [[markNode]] marks a whole node and [[unmarkNode]] unmarks it; [[nextNode]] and [[prevNode]] go on or back, marking nothing." />
          </p>
        )}
        {!found.length && !boxRows.length && (
          <p class="faint">No key does “{q.trim()}”.</p>
        )}
        {found.map(([title, rows]) => (
          <Fragment key={title}>
            <h4>{title}</h4>
            {rows.map(([label, keys]) => (
              <div class="krow" key={label}>
                <span>{label}</span>
                <Keys k={keys} />
              </div>
            ))}
          </Fragment>
        ))}
        {boxRows.length > 0 && <h4>The box</h4>}
        {boxRows.map(([label, chord]) => (
          <div class="krow" key={label}>
            <span>{label}</span>
            <Keys chord={chord} />
          </div>
        ))}
      </div>
    </>
  );
}

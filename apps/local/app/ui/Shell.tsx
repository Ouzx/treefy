import { signal } from "@preact/signals";
import { Fragment } from "preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import {
  cycleTheme,
  failure,
  go,
  helpOpen,
  name,
  names,
  open,
  paletteOpen,
  patch,
  project,
  route,
  sessionOpen,
  set,
  settings,
  settingsOpen,
  src,
  toast,
  toasts,
  undo,
} from "../store";
import type { View } from "../store";
import type { Entry } from "../types";
import { Atlas } from "./Atlas";
import {
  Avatar,
  Empty,
  EntryIcon,
  Keys,
  Loading,
  Menu,
  useSlide,
} from "./bits";
import { Files, filterFiles } from "./Files";
import {
  Alert,
  Book,
  Branch,
  Code,
  Columns,
  Folder,
  Gear,
  Keyboard,
  Link,
  Logo,
  Monitor,
  Moon,
  Orbit,
  PathIcon,
  Pulse,
  Search,
  Sun,
  UpDown,
  Wand,
  X,
} from "./icons";
import { Mention } from "./Mention";
import { Overview } from "./Overview";
import { Palette } from "./Palette";
import { PeekKeys } from "./Peek";
import { Confirm, TurnBell } from "./Prs";
import { ReviewView, typing } from "./Review";
import { searchCode } from "./Search";
import { nextNote, SessionDock } from "./Session";
import { SettingsDialog } from "./Settings";
import { canTour, Tour, TourOffer, ToursDialog, toursOpen } from "./Tour";
import { nextYours } from "./Verdict";
import { openInEditor } from "./where";
import { Wizard } from "./Wizard";

const TABS: { view: View; label: string; icon: ComponentChildren }[] = [
  { view: "overview", label: "Overview", icon: <Pulse size={15} /> },
  { view: "review", label: "Review", icon: <Columns size={15} /> },
  { view: "wizard", label: "Wizard", icon: <Wand size={15} /> },
  { view: "prs", label: "PRs", icon: <Branch size={15} /> },
  { view: "files", label: "Files", icon: <Code size={15} /> },
  { view: "docs", label: "Docs", icon: <Orbit size={15} /> },
];

/** The entry a review opens on when none is picked: the first variant, else the newest commit. */
export const firstEntry = (entries: Entry[]) =>
  entries.find((e) => e.target.kind !== "commit") ?? entries[0];

export function Shell() {
  const p = project.value;
  const r = route.value;
  // The tab underline slides to the view open
  const tabs = useSlide<HTMLElement>(r.view, '[aria-current="page"]');
  useEffect(() => {
    let g = false;
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        paletteOpen.value = !paletteOpen.value;
        return;
      }
      // Search the code, as VS Code's Ctrl or Cmd+Shift+F: Files' search, its box picked
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        searchCode();
        return;
      }
      // Back and forward, as the browser's own Alt+arrows and the mouse's side buttons go, where the app keeps its place in the address
      if (
        e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        !typing(e) &&
        !src.value.snapshot
      ) {
        e.preventDefault();
        if (e.key === "ArrowLeft") {
          history.back();
        } else {
          history.forward();
        }
        return;
      }
      // Ctrl or ⌘+Z takes the last mark, resolve, delete or git action back; in a field it stays the field's own
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z" &&
        !typing(e)
      ) {
        e.preventDefault();
        void undo();
        return;
      }
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (e.key === "?") {
        helpOpen.value = !helpOpen.value;
      } else if (e.key === "Escape") {
        ((paletteOpen.value = false),
          (helpOpen.value = false),
          (settingsOpen.value = false),
          (sessionOpen.value = false),
          (asking.value = undefined),
          (toursOpen.value = false));
      } else if (e.key === ",") {
        settingsOpen.value = !settingsOpen.value;
      } else if (e.key === "N") {
        sessionOpen.value = !sessionOpen.value;
      } else if (e.key === "L") {
        set({ centered: !settings.value.centered });
      } else if (e.key === "O") {
        nextNote();
      } else if (e.key === "y" && !g) {
        void nextYours();
      } else if (e.key === "/") {
        e.preventDefault();
        paletteOpen.value = true;
      } else if (g) {
        g = false;
        const view = (
          {
            o: "overview",
            r: "review",
            w: "wizard",
            d: "docs",
            p: "prs",
            f: "files",
          } as Record<string, View>
        )[e.key];
        if (view) {
          go({ view, entry: route.value.entry });
        }
      } else if (e.key === "g") {
        g = true;
        setTimeout(() => (g = false), 900);
      } else if (e.key === "t") {
        // GitHub's letter: filter the files; the theme is a command in the box
        e.preventDefault();
        filterFiles();
      } else if (e.key === ".") {
        void openInEditor();
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);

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
            treefy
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
                  onPick={(e) =>
                    patch({
                      entry: e.id,
                      doc: undefined,
                      node: undefined,
                      file: undefined,
                      hunk: undefined,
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
            <Keys keys={["⌘", "K"]} />
          </button>
          <TurnBell />
          <ThemeButton />
          <button
            type="button"
            class="iconbtn"
            onClick={() => (settingsOpen.value = true)}
            aria-label="Settings"
            title="Settings (,)"
          >
            <Gear />
          </button>
          <button
            type="button"
            class="iconbtn"
            onClick={() => (helpOpen.value = true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard />
          </button>
        </div>
        <nav class="tabs" aria-label="Views" ref={tabs}>
          {TABS.map((t) => (
            <button
              type="button"
              key={t.view}
              class="tab"
              aria-current={r.view === t.view ? "page" : undefined}
              onClick={() =>
                go({
                  view: t.view,
                  entry:
                    r.entry ??
                    ((t.view === "review" || t.view === "wizard") && p
                      ? firstEntry(p.entries)?.id
                      : undefined),
                })
              }
            >
              {t.icon}
              {t.label}
              {t.view === "review" && p && (
                <span class="count">
                  {p.entries.filter((e) => e.target.kind !== "commit").length ||
                    p.entries.length}
                </span>
              )}
            </button>
          ))}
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
      {paletteOpen.value && <Palette />}
      {helpOpen.value && <Help />}
      {settingsOpen.value && <SettingsDialog />}
      {asking.value?.kind === "github" && <GitHubLink />}
      {asking.value?.kind === "submodules" && (
        <Submodules of={asking.value.of} list={asking.value.list} />
      )}
      {toursOpen.value && <ToursDialog />}
      <SessionDock />
      <TourOffer />
      <Tour />
      <Mention />
      <PeekKeys />
      <Confirm />
      <div class="toasts" aria-live="polite">
        {toasts.value.map((t) => (
          <div key={t.id} class="toast">
            {t.text}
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
      {names.value.map((n, i) => (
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
          {i > 0 && s.disconnect && (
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
    <div
      class="scrim"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        class="modal pask"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gh-title"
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
          <div class="mh">
            <Link />
            <h2 id="gh-title">Connect a GitHub repo</h2>
            <span class="spacer" />
            <kbd>esc</kbd>
          </div>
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
      </div>
    </div>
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
    <div
      class="scrim"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        class="modal pask"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subs-title"
      >
        <div class="mh">
          <Folder />
          <h2 id="subs-title">Load its submodules as separate repos?</h2>
          <span class="spacer" />
          <kbd>esc</kbd>
        </div>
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
      </div>
    </div>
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
    return <Atlas kind="docs" />;
  }
  if (view === "prs") {
    return <Atlas kind="prs" />;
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
  const groups: [string, Entry[]][] = [
    [
      "Branches and worktrees",
      entries.filter((e) => e.target.kind !== "commit"),
    ],
    ["Commits", entries.filter((e) => e.target.kind === "commit")],
  ];
  return (
    <Menu
      label="Switch the change under review"
      trigger={() => (
        <button type="button" class="switch">
          <EntryIcon entry={current} />
          <span class="label mono" style={{ fontSize: "var(--text-md)" }}>
            {current?.label ?? "Pick a change"}
          </span>
          <UpDown size={14} class="chev" />
        </button>
      )}
    >
      {(close) =>
        groups.map(([title, list]) =>
          list.length ? (
            <div key={title}>
              <div class="mg">{title}</div>
              {list.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  class={`mi ${e.id === current?.id ? "on" : ""}`}
                  onClick={() => {
                    close();
                    onPick(e);
                  }}
                >
                  <EntryIcon entry={e} />
                  <span style={{ minWidth: 0 }}>
                    <span class="mono" style={{ fontSize: "var(--text-md)" }}>
                      {e.label}
                    </span>
                    {e.subject && <span class="sub">{e.subject}</span>}
                  </span>
                  <span />
                </button>
              ))}
            </div>
          ) : null
        )
      }
    </Menu>
  );
}

function ThemeButton() {
  const t = settings.value.theme;
  const next = t === "system" ? "light" : t === "light" ? "dark" : "system";
  return (
    <button
      type="button"
      class="iconbtn"
      onClick={cycleTheme}
      aria-label={`Theme: ${t}. Switch to ${next}`}
      title={`Theme: ${t}`}
    >
      {t === "system" ? <Monitor /> : t === "light" ? <Sun /> : <Moon />}
    </button>
  );
}

function Help() {
  const groups: [string, [string, string[]][]][] = [
    [
      "Anywhere",
      [
        ["Command menu", ["⌘", "K"]],
        ["Search", ["/"]],
        ["Shortcuts", ["?"]],
        ["Settings", [","]],
        ["Open or fold the review session", ["⇧", "N"]],
        ["Center the content, or let it fill the pane", ["⇧", "L"]],
        [
          "Go to Overview, Review, Wizard, Docs, PRs, Files",
          ["g", "o r w d p f"],
        ],
        ["Back or forward, as the mouse’s side buttons", ["Alt", "←", "→"]],
        ["The next open note in the session", ["⇧", "O"]],
        ["The next change whose turn is yours", ["y"]],
        ["Undo the last mark, resolve, delete or git action", ["⌘", "Z"]],
      ],
    ],
    [
      "Review",
      [
        ["Next or previous node to review", ["j", "k"]],
        ["Next or previous change", ["n", "p"]],
        ["Mark what you picked reviewed", ["x"]],
        ["Open or close its section and flags", ["o"]],
        ["Add what you picked to the review session", ["c"]],
        ["Back to the whole flow", ["esc"]],
        ["Flows, map, flags", ["s", "m", "f"]],
        ["Hide or show whitespace-only changes", ["w"]],
        ["The change picked old beside new, or back", ["v"]],
        ["Approve the change, or take it back", ["r", "a"]],
        ["Request changes: a must-fix to write", ["r", "n"]],
        ["The next unanswered flag", ["u"]],
      ],
    ],
    [
      "Wizard",
      [
        ["Next or previous step", ["→", "←"]],
        ["Mark the step reviewed and go on", ["x"]],
        ["Add the step to the review session", ["c"]],
      ],
    ],
    [
      "Code",
      [
        ["Filter the files", ["t"]],
        ["Search the code", ["⇧", "⌘", "F"]],
        ["Blame: who last changed each line, in Files", ["b"]],
        ["Open VS Code at the line you’re on", ["."]],
        ["Where a name is defined, under its line; or ⌘ and a click", ["F12"]],
        ["Where it’s used", ["⇧", "F12"]],
        ["Close the peek", ["esc"]],
      ],
    ],
    [
      "The box",
      [
        ["Commands, each with its key", [">"]],
        ["Symbols in this file, or anywhere", ["@", "#"]],
        ["A line, or a PR by its number", [":", "123"]],
        ["History: contents:, message:, path:", ["contents:"]],
        ["The next or previous kind of search", ["Tab", "⇧ Tab"]],
      ],
    ],
    [
      "A stacked review",
      [["Open the branch above or below it in the stack", ["⇧", "J", "K"]]],
    ],
  ];
  return (
    <div
      class="scrim"
      onMouseDown={(e) =>
        e.target === e.currentTarget && (helpOpen.value = false)
      }
    >
      <div class="modal" role="dialog" aria-label="Keyboard shortcuts">
        <div class="mh">
          <Keyboard />
          <h2>Keyboard shortcuts</h2>
          <span class="spacer" />
          {canTour() && (
            <button
              type="button"
              class="btn small ghost"
              onClick={() => {
                helpOpen.value = false;
                toursOpen.value = true;
              }}
            >
              <Book size={14} /> Tours
            </button>
          )}
          <kbd>esc</kbd>
        </div>
        <div class="mb">
          {groups.map(([title, rows]) => (
            <Fragment key={title}>
              <h4>{title}</h4>
              {rows.map(([label, keys]) => (
                <div class="krow" key={label}>
                  <span>{label}</span>
                  <Keys keys={keys} />
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

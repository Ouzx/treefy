import { createContext } from "preact";
import type { ComponentChildren } from "preact";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "preact/hooks";

import { Seg, Tabs } from "../../shared/bits";
import { found, holds, typedIn } from "../../shared/found";
import { Folder, Gear, Volume } from "../../shared/icons";
import { light, literal } from "../../shared/lit";
import { Modal } from "../../shared/Modal";
import { SearchField } from "../../shared/SearchField";
import { chime } from "../../shared/sound";
import { Keyed, tip } from "../../shared/Tip";
import { autoSize, CODE_SIZES, plural } from "../../shared/util";
import {
  active,
  COLORS,
  DEFAULTS,
  mark,
  marked,
  marks,
  name,
  pickColors,
  project,
  set,
  settings,
  settingsOpen,
  src,
  step,
  toast,
  version,
} from "../../store";
import type { Settings } from "../../store";
import { drop, load, recorded, turn } from "../record/recorder";
import { askLink, linked, loadLinked, needLink, unlinked } from "./LinkedRepos";

/** The words typed in the settings' search; none while it's empty. */
const Typed = createContext<string[]>([]);

/** A tab's groups, a title over its rows each; with words typed in the search, what they find of them (found.ts). */
function Groups({ children }: { children: ComponentChildren }) {
  const typed = useContext(Typed);
  return <>{typed.length ? found(children, typed) : children}</>;
}

/** A switch: on or off. */
function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      class={`switch2 ${on ? "on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span />
    </button>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <div class="srow">
      <div>
        <div class="sl">{label}</div>
        {hint && <div class="sh2">{hint}</div>}
      </div>
      <div class="sc">{children}</div>
    </div>
  );
}

/**
 * The repos linked to the project open, which its docs' links open by their first folder: first the ones its docs link into that
 * aren't linked yet, each with its links and one press to link it (the folder found for it, else the system's folder dialog) or to
 * dismiss it as one you don't have; then each linked by its name and folder, to remove, and a name and a path to link one. Kept for
 * the project, out of its repo, where treefy link writes them too.
 */
function LinkedRepos() {
  const l = linked.value;
  const needs = needLink.value;
  // The repo a link asked for, kept while open: its row lit; one not to link (dismissed) fills the form's name
  const [asked] = useState(askLink.peek());
  const [repo, setRepo] = useState(() =>
    asked && !needs.some((r) => r.repo === asked) ? asked : ""
  );
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; n: number }>();
  // The folder found for each repo to link, by its name, once the server says
  const [near, setNear] = useState<Record<string, string>>();
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const shown = !!l && l.project === name.value;
  const s = src.value;
  const at = name.value;
  const typed = useContext(Typed);
  const names = needs.map((r) => r.repo).join("\n");
  useEffect(() => {
    if (shown && s.near && names) {
      void s
        .near(at, names.split("\n"))
        .then(setNear)
        .catch(() => setNear({}));
    }
  }, [shown, at, names]);
  // Asked from a link or a badge: here, at the repo asked when it's one to link; else its name filled in, the path to write
  useEffect(() => {
    const ask = askLink.peek();
    if (shown && ask !== undefined) {
      askLink.value = undefined;
      const row =
        ask && box.current?.querySelector(`[data-repo="${CSS.escape(ask)}"]`);
      (row || box.current)?.scrollIntoView({ block: row ? "center" : "start" });
      if (ask && !row) {
        field.current?.focus();
      }
    }
  }, [shown]);
  if (!(shown && s.link && s.unlink)) {
    return null;
  }
  const says = `The repos ${at}'s tree docs link into: a link whose first folder is a name here, as [[billing/docs/pay]], opens that repo's doc. Kept for this project, out of its repo.`;
  if (
    !holds(
      `Linked repos ${says} ${names} ${Object.entries(l.repos).flat().join(" ")}`,
      typed
    )
  ) {
    return null;
  }
  // Refused: the reason shows in place, under the form
  const run = (act: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    act()
      .catch((e: unknown) =>
        setError((was) => ({
          text: e instanceof Error ? e.message : String(e),
          n: (was?.n ?? 0) + 1,
        }))
      )
      .finally(() => setBusy(false));
  };
  const linkIt = async (n: string, folder: string) => {
    linked.value = { ...(await s.link!(at, n, folder)), project: at };
    toast(`Linked ${n}`);
  };
  const dismiss = (n: string, on: boolean) =>
    run(async () => {
      linked.value = { ...(await s.dismiss!(at, n, on)), project: at };
      toast(
        on
          ? `${n} dismissed: its links won't ask again`
          : `${n} asks to be linked again`
      );
    });
  // A folder beside the project's, said from there; any other in full
  const up = project.value?.root?.replace(/\/[^/]*$/, "/");
  const short = (folder: string) =>
    up && folder.startsWith(up) ? `../${folder.slice(up.length)}` : folder;
  const gone = unlinked.value.filter((r) => l.dismissed?.includes(r.repo));
  return (
    <div ref={box}>
      <h4>Linked repos</h4>
      <p class="sh2 xrepo-hint">{says}</p>
      {needs.length > 0 && (
        <section class="lk-need" aria-label="Repos to link">
          <div class="lk-head">
            Needs linking <span class="lk-badge">{needs.length}</span>
          </div>
          {needs.map((r, i) => {
            const found = near?.[r.repo];
            return (
              <div
                key={r.repo}
                class={`lk-row ${r.repo === asked ? "lk-asked" : ""}`}
                data-repo={r.repo}
                style={{ "--i": i }}
              >
                <div class="lk-what">
                  <code>{r.repo}</code>
                  <span class="lk-from">
                    {plural(r.links, "link")} from{" "}
                    {r.from.map((f, j) => (
                      <span key={f.doc}>
                        {j > 0 && ", "}
                        <span class="mono">{f.doc}</span>
                        {r.from.length > 1 && f.links > 1 && ` ×${f.links}`}
                      </span>
                    ))}
                  </span>
                </div>
                <div class="lk-acts">
                  {near &&
                    (found ? (
                      <button
                        type="button"
                        class="btn small primary lk-go"
                        disabled={busy}
                        title={`Link ${r.repo} to ${found}`}
                        onClick={() => run(() => linkIt(r.repo, found))}
                      >
                        Link <span class="mono">{short(found)}</span>
                      </button>
                    ) : (
                      // Nowhere found: the system's folder dialog, the pick linked under the name; with none, the form below filled in
                      <button
                        type="button"
                        class="btn small"
                        disabled={busy}
                        title={`Pick ${r.repo}'s folder in your system's dialog, and link it`}
                        onClick={() =>
                          run(async () => {
                            const to = await s.pick!().catch(() => {
                              setRepo(r.repo);
                              field.current?.focus();
                              throw new Error(
                                `No folder dialog here: write ${r.repo}'s folder below`
                              );
                            });
                            if (to) {
                              await linkIt(r.repo, to);
                            }
                          })
                        }
                      >
                        <Folder size={14} /> Browse…
                      </button>
                    ))}
                  <button
                    type="button"
                    class="btn small ghost"
                    disabled={busy}
                    title="Dismiss it: its links stay, and won't ask to be linked again"
                    onClick={() => dismiss(r.repo, true)}
                  >
                    Not a repo I have
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
      {Object.entries(l.repos).map(([n, folder]) => (
        <Row key={n} label={n} hint={<span class="mono">{folder}</span>}>
          <button
            type="button"
            class="btn small"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await s.unlink!(at, n);
                await loadLinked();
                toast(`Unlinked ${n}`);
              })
            }
          >
            Remove
          </button>
        </Row>
      ))}
      <form
        class="srow xrepo-add"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await linkIt(repo.trim(), path.trim());
            setRepo("");
            setPath("");
          });
        }}
      >
        <input
          class="input"
          required
          disabled={busy}
          placeholder="name"
          value={repo}
          onInput={(e) => setRepo(e.currentTarget.value)}
          aria-label="The name, the first folder of the links into it"
        />
        <input
          ref={field}
          class="input"
          required
          disabled={busy}
          placeholder="/path/to/the/repo"
          value={path}
          onInput={(e) => setPath(e.currentTarget.value)}
          aria-label="The repo's folder, an absolute path"
        />
        {s.pick && (
          // The system's own folder dialog, as the project switcher's: the path, and the name from the folder's when none is written
          <button
            type="button"
            class="btn small"
            disabled={busy}
            title="Pick the repo's folder in your system's dialog"
            onClick={() =>
              run(async () => {
                const to = await s.pick!().catch(() => {
                  throw new Error(
                    "No folder dialog here: write the repo's folder instead"
                  );
                });
                if (to) {
                  setPath(to);
                  setRepo(
                    (was) =>
                      was.trim() || (to.split(/[\\/]/).findLast(Boolean) ?? "")
                  );
                }
              })
            }
          >
            <Folder size={14} /> Browse…
          </button>
        )}
        <button type="submit" class="btn small primary" disabled={busy}>
          Link
        </button>
      </form>
      {error && (
        <p key={error.n} class="pask-no shake xrepo-no" role="alert">
          {error.text}
        </p>
      )}
      {gone.length > 0 && (
        <p class="sh2 lk-gone">
          Dismissed, as repos you don't have:{" "}
          {gone.map((r) => (
            <button
              key={r.repo}
              type="button"
              class="lk-back"
              disabled={busy}
              title={`Bring ${r.repo} back: its ${plural(r.links, "link")} ask to be linked again`}
              onClick={() => dismiss(r.repo, false)}
            >
              {r.repo}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}

/** The top bar's Settings button: with repos the project's docs link into that aren't linked, their number on it. */
export function SettingsButton() {
  const n = needLink.value.length;
  const words = n ? `Settings: ${plural(n, "repo")} to link` : "Settings";
  return (
    <button
      type="button"
      class="iconbtn lk-at"
      onClick={() => (settingsOpen.value = true)}
      aria-label={words}
      {...tip(words, "settings")}
    >
      <Gear />
      {n > 0 && (
        <span key={n} class="lk-badge lk-on" aria-hidden="true">
          {n}
        </span>
      )}
    </button>
  );
}

/**
 * Settings in tabs, each a group of what they hold: System for the app as this browser keeps it, Project for the project open. Its
 * search finds in both: the rows left, under their groups, the words typed lit; Esc empties it, then closes the dialog (ADR-141).
 */
export function SettingsDialog() {
  // Asked from a link or a badge: at Linked repos
  const [tab, setTab] = useState<"system" | "project">(() =>
    askLink.peek() === undefined ? "system" : "project"
  );
  const n = needLink.value.length;
  const [q, setQ] = useState("");
  const typed = typedIn(q);
  const body = useRef<HTMLDivElement>(null);
  // Where the tab was as the search began, gone back to as it's emptied
  const place = useRef(0);
  const search = (to: string) => {
    if (!typed.length) {
      place.current = body.current!.scrollTop;
    }
    setQ(to);
  };
  useLayoutEffect(() => {
    body.current!.scrollTop = typed.length ? 0 : place.current;
  }, [typed.join(" ")]);
  useEffect(() => {
    light(
      "set-all",
      typed.length
        ? new RegExp(typed.map((w) => literal(w).source).join("|"), "gi")
        : undefined,
      ".sfound :is(h4, .sl, .sh2, .sc button)"
    );
    return () => light("set-all", undefined);
  }, [typed.join(" ")]);
  return (
    <Modal
      cls="settings"
      icon={<Gear />}
      title="Settings"
      onClose={(outside) =>
        q && !outside ? search("") : (settingsOpen.value = false)
      }
      tools={
        version.value && (
          <span class="faint mono sver" title="The version of treefy">
            treefy {version.value}
          </span>
        )
      }
    >
      <SearchField label="Search the settings" value={q} onInput={search} />
      <Tabs
        label="Settings"
        value={typed.length ? undefined : tab}
        onChange={(to) => {
          place.current = 0;
          setQ("");
          setTab(to);
        }}
        options={[
          { value: "system", label: "System" },
          {
            value: "project",
            label: (
              <>
                Project
                {n > 0 && (
                  <span class="lk-badge" title={`${plural(n, "repo")} to link`}>
                    {n}
                  </span>
                )}
              </>
            ),
          },
        ]}
      />
      {typed.length ? (
        <div class="sbody2 sfound" key="found" ref={body}>
          <Typed.Provider value={typed}>
            <SystemTab />
            <ProjectTab />
          </Typed.Provider>
          <p class="sempty">Nothing called that.</p>
        </div>
      ) : (
        <div class="sbody2" key={tab} ref={body}>
          {tab === "system" ? <SystemTab /> : <ProjectTab />}
        </div>
      )}
    </Modal>
  );
}

/** The app as this browser keeps it: the look, reading code, the review's behaviour, the sound. */
function SystemTab() {
  const s = settings.value;
  const picked = COLORS.find((c) => c.id === s.colors) ?? COLORS[0];
  const on = (key: keyof Settings, label: string) => (
    <Toggle on={!!s[key]} label={label} onChange={(v) => set({ [key]: v })} />
  );
  return (
    <Groups>
      <h4>Look</h4>
      <Row label="Theme">
        <Seg
          value={s.theme}
          onChange={(theme) => set({ theme })}
          options={[
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </Row>
      <Row
        label="Colors"
        hint={`${picked.name}, ${picked.idea}; the theme picks its light or dark.`}
      >
        <span class="swpick">
          <Seg
            value={s.colors}
            onChange={pickColors}
            options={COLORS.map((c) => ({
              value: c.id,
              label: (
                <>
                  <span class="cswatch" data-colors={c.id} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  {c.name}
                </>
              ),
            }))}
          />
        </span>
      </Row>
      <Row
        label="Size"
        hint="The whole app, as the browser's zoom makes it; auto by the screen's width."
      >
        <Seg
          value={String(s.scale)}
          onChange={(v) => set({ scale: v === "auto" ? "auto" : Number(v) })}
          options={["auto", "0.9", "1", "1.1", "1.2", "1.3", "1.4"].map(
            (v) => ({
              value: v,
              label:
                v === "auto"
                  ? `Auto, ${Math.round(autoSize(screen.width) * 100)}%`
                  : `${Math.round(Number(v) * 100)}%`,
            })
          )}
        />
      </Row>
      <Row
        label="Center the content"
        hint={
          <Keyed text="Code, changes, the Wizard and trees in a column of readable width; off, they use the pane's whole width. [[center]] anywhere." />
        }
      >
        {on("centered", "Center the content")}
      </Row>
      <Row
        label="Auto zen"
        hint={
          <Keyed text="The top bar and the tabs slide away as you scroll down what you read; a small scroll up, the pointer at the window's top or the top of the page brings them back. [[zen]] folds them anywhere." />
        }
      >
        {on("autoZen", "Auto zen")}
      </Row>
      <Row
        label="Squeeze more"
        hint="The headers and bars held over what you read slim, as zen slims them, and a little more; a small scroll up, or the pointer or the keys on a header, brings it back whole."
      >
        {on("squeeze", "Squeeze more")}
      </Row>
      <Row
        label="Show shortcuts"
        hint={
          <Keyed text="Each button's key small on it, as its tooltip says it; on a card or a row, the picked one's. [[help]] lists them all." />
        }
      >
        {on("showKeys", "Show shortcuts")}
      </Row>
      <Row
        label="Session tab"
        hint={
          <Keyed text="At the window's left edge, with how many of your notes are open. Off, [[session]] opens the session." />
        }
      >
        {on("sessionTab", "Session tab")}
      </Row>
      <Row
        label="Line height"
        hint="The space between lines: in trees, code, the files and text."
      >
        <span class="vol">
          <input
            type="range"
            min={0.8}
            max={1.5}
            step={0.05}
            value={s.space}
            aria-label="Line height"
            onInput={(e) => set({ space: Number(e.currentTarget.value) })}
          />
          <span class="num faint">{s.space.toFixed(2)}×</span>
        </span>
      </Row>
      <Row
        label="Trees"
        hint="Lines and dots, or the text rails the docs hold."
      >
        <Seg
          value={s.tree}
          onChange={(tree) => set({ tree })}
          options={[
            { value: "modern", label: "Modern" },
            { value: "classic", label: "Text" },
          ]}
        />
      </Row>
      <Row
        label="Every node in full"
        hint="Off: each node on one line, its name first; the one you pick opens in full."
      >
        {on("details", "Every node in full")}
      </Row>
      <Row
        label="Tree indent"
        hint="How far each level of a tree steps in: flows, the root tree and the file trees."
      >
        <span class="vol">
          <input
            type="range"
            min={1}
            max={2}
            step={0.05}
            value={s.indent}
            aria-label="Tree indent"
            onInput={(e) => set({ indent: Number(e.currentTarget.value) })}
          />
          <span class="num faint">{s.indent.toFixed(2)}×</span>
        </span>
      </Row>
      <h4>Reading code</h4>
      <Row
        label="Unchanged lines"
        hint="Only the lines around the changes, a row opening the rest, or the whole file after the change, its changes in it. Alt and V switch them."
      >
        <Seg
          value={s.lines}
          onChange={(lines) => set({ lines })}
          options={[
            { value: "around", label: "Around the changes" },
            { value: "whole", label: "Whole file" },
          ]}
        />
      </Row>
      <Row
        label="Minimap"
        hint="A thin map at a file's right edge: its changes, your agent's marks and where you read; a press goes there. Auto, on a long file only."
      >
        <Seg
          value={s.minimap}
          onChange={(minimap) => set({ minimap })}
          options={[
            { value: "auto", label: "Auto" },
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ]}
        />
      </Row>
      <Row label="Minimap size" hint="How wide the map is.">
        <Seg
          value={s.minimapSize}
          onChange={(minimapSize) => set({ minimapSize })}
          options={[
            { value: "s", label: "S" },
            { value: "m", label: "M" },
            { value: "l", label: "L" },
            { value: "xl", label: "XL" },
          ]}
        />
      </Row>
      <Row label="Code size">
        <Seg
          value={String(s.code)}
          onChange={(v) => set({ code: Number(v) })}
          options={CODE_SIZES.map((v) => ({
            value: String(v),
            label: String(v),
          }))}
        />
      </Row>
      <Row label="Tab width" hint="How many spaces a tab takes in code.">
        <Seg
          value={String(s.tabWidth)}
          onChange={(v) => set({ tabWidth: Number(v) as Settings["tabWidth"] })}
          options={["2", "4", "8"].map((v) => ({ value: v, label: v }))}
        />
      </Row>
      <Row label="Wrap long lines of code">
        {on("wrap", "Wrap long lines of code")}
      </Row>
      <Row
        label="Leave out the indentation every shown line shares"
        hint="Deep code reads from the left edge."
      >
        {on("dedent", "Leave out the indentation every shown line shares")}
      </Row>
      <h4>Review</h4>
      <Row
        label="Go on after a check"
        hint="To the next change, then the next node and flow with something left."
      >
        {on("advance", "Go on after a check")}
      </Row>
      <Row
        label="Double Space"
        hint={
          <Keyed text="[[act]] twice marks what you picked reviewed, or unmarks it; once does neither, so no slip marks a thing. [[uncheck]] always unmarks." />
        }
      >
        {on("doubleSpace", "Double Space")}
      </Row>
      <Row
        label="Fold reviewed changes"
        hint="A reviewed change shows as one line until you open it."
      >
        {on("fold", "Fold reviewed changes")}
      </Row>
      <Row
        label="Split a file by its changes"
        hint="Each change of a file a card of its own, checked on its own; off, a file's changes in a row read as one card."
      >
        {on("split", "Split a file by its changes")}
      </Row>
      <Row
        label="Read first"
        hint={
          <Keyed text="A row under Review's header: your agent's calls, its doubts and the must-read changes to read before the rest. Off, [[readFirst]] still goes to the next one." />
        }
      >
        {on("readFirst", "Read first")}
      </Row>
      <Row
        label="A change's check"
        hint="Where it sits in the change's header: at its right end, where GitHub puts Viewed, or at its left, before the file."
      >
        <Seg
          value={s.check}
          onChange={(check) => set({ check })}
          options={[
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
          ]}
        />
      </Row>
      <h4>GitHub</h4>
      <Row
        label="Send my verdict to GitHub"
        hint="A PR's Approve or Request changes, posted as your review under your name: asked each time, always, or never."
      >
        <Seg
          value={s.ghVerdict}
          onChange={(ghVerdict) => set({ ghVerdict })}
          options={[
            { value: "ask", label: "Ask" },
            { value: "always", label: "Always" },
            { value: "never", label: "Never" },
          ]}
        />
      </Row>
      <Row
        label="Mark files Viewed on GitHub"
        hint="A PR's file whose every change you checked is marked Viewed there, and unmarked when you uncheck one. Viewed is yours alone: nobody is told."
      >
        {on("ghViewed", "Mark files Viewed on GitHub")}
      </Row>
      <h4>Sound</h4>
      <Row
        label="Chime when you check"
        hint="A glass bell for a code change, a wooden knock for a node or a flow; brighter when a flow, or the whole change, is done."
      >
        <span class="vol">
          {s.sound && (
            <>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={s.volume}
                aria-label="Volume"
                onInput={(e) => set({ volume: Number(e.currentTarget.value) })}
              />
              <button
                type="button"
                class="iconbtn"
                title="Play them: code, then a node"
                aria-label="Play the chimes"
                onClick={() => (
                  chime("code", s.volume),
                  setTimeout(() => chime("tree", s.volume), 600)
                )}
              >
                <Volume />
              </button>
            </>
          )}
          {on("sound", "Chime when you check")}
        </span>
      </Row>
      {s.sound && (
        <Row
          label="Chime when you uncheck"
          hint="Two knocks falling as a check comes off; a longer fall as the whole change does."
        >
          <span class="vol">
            {s.unsound && (
              <button
                type="button"
                class="iconbtn"
                title="Play them: one unchecked, then all"
                aria-label="Play the uncheck chimes"
                onClick={() => (
                  chime("undo", s.volume),
                  setTimeout(() => chime("undoAll", s.volume), 600)
                )}
              >
                <Volume />
              </button>
            )}
            {on("unsound", "Chime when you uncheck")}
          </span>
        </Row>
      )}
      <Recording />
      <h4>Start over</h4>
      <Row label="Settings" hint="Every setting here as it came.">
        <button
          type="button"
          class="btn small"
          onClick={() =>
            // The tour offered once stays offered
            (
              set({ ...DEFAULTS, toured: settings.value.toured }),
              toast("Settings reset")
            )}
        >
          Reset
        </button>
      </Row>
    </Groups>
  );
}

/** Whether treefy writes down how you use it (ADR-138): what, and where; and what it wrote, to delete. */
function Recording() {
  const r = recorded.value;
  // Its size as the dialog opens
  useEffect(() => void load(), []);
  return (
    r && (
      <Groups>
        <h4>Your own use</h4>
        <Row
          label="Record how I use treefy"
          hint={
            <>
              Writes what you press, where you go and for how long, how big each
              change is and what your review of it came to; never a name, a path
              or a word you type. It goes to{" "}
              <span class="mono rec-path">{r.path}</span> and stays on this
              computer: nothing is sent.
            </>
          }
        >
          <Toggle
            on={r.on}
            label="Record how I use treefy"
            onChange={(on) => void turn(on)}
          />
        </Row>
        {r.bytes > 0 && (
          <Row
            label="What was recorded"
            hint={`${Math.max(1, Math.round(r.bytes / 1000))} kB.`}
          >
            <button type="button" class="btn small" onClick={() => void drop()}>
              Delete
            </button>
          </Row>
        )}
      </Groups>
    )
  );
}

/** The project open: the repos its docs link into, and its review marks. */
function ProjectTab() {
  const entry = project.value?.entries.find((e) => e.id === active.value);
  const searching = useContext(Typed).length > 0;
  if (!project.value) {
    return searching ? null : (
      <p class="sh2 sempty">Open a project to see its settings.</p>
    );
  }
  return (
    <Groups>
      <p class="sh2 sfor">
        For <b>{name.value}</b>, kept for it alone.
      </p>
      <LinkedRepos />
      <h4>Start over</h4>
      <Row
        label="Review marks"
        hint={
          entry ? `On ${entry.label}: ${marks.value.size} marked.` : undefined
        }
      >
        <button
          type="button"
          class="btn small"
          disabled={!marks.value.size}
          onClick={() => {
            // A step as a check is: Ctrl+Z makes each mark again as it was, remembering what it did
            const keys = [...marks.value];
            const was = marked.value;
            mark(keys, false);
            const text = `Cleared ${plural(keys.length, "mark")}`;
            step(
              text,
              () => mark(keys, true, undefined, was),
              () => mark(keys, false)
            );
            toast(text);
          }}
        >
          Clear
        </button>
      </Row>
    </Groups>
  );
}

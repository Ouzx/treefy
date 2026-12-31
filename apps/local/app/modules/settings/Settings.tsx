import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "preact/hooks";

import { Seg, useSlide } from "../../shared/bits";
import { holds, typedIn } from "../../shared/found";
import {
  CheckAll,
  Code,
  Flask,
  Folder,
  Gear,
  Link,
  Monitor,
  Pencil,
  PullRequest,
  Swatches,
  Volume,
} from "../../shared/icons";
import { light, literal } from "../../shared/lit";
import { Modal } from "../../shared/Modal";
import { SearchField, turnTabs } from "../../shared/SearchField";
import { chime } from "../../shared/sound";
import { still, systemStill } from "../../shared/still";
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
import { Background } from "../background/Background";
import { drop, load, recorded, turn } from "../record/recorder";
import { askLink, linked, loadLinked, needLink, unlinked } from "./LinkedRepos";
import { Groups, Row, Toggle, Typed } from "./rows";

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

/** One part of the settings: what it's called, in the sidebar and over its rows. */
interface Section {
  id: string;
  title: string;
  icon: ComponentChildren;
  Rows: () => ComponentChildren;
  /** Whether there's anything to set in it here; always, where it doesn't say. */
  here?: () => boolean;
}

/**
 * The settings by what you'd look for (ADR-170): the app's, as this browser keeps them, then the project's open, kept for it alone.
 * The sidebar names them all, and a press, or the arrows from the search, shows one's rows, in a dialog that stays as large.
 */
const APP: Section[] = [
  { Rows: Looks, icon: <Swatches size={15} />, id: "look", title: "Look" },
  {
    Rows: Motion,
    icon: <Volume size={15} />,
    id: "motion",
    title: "Motion and sound",
  },
  { Rows: Frame, icon: <Monitor size={15} />, id: "window", title: "Window" },
  { Rows: CodeRows, icon: <Code size={15} />, id: "code", title: "Code" },
  {
    Rows: GitHub,
    icon: <PullRequest size={15} />,
    id: "github",
    title: "GitHub",
  },
  { Rows: Lab, icon: <Flask size={15} />, id: "lab", title: "Lab" },
  { Rows: Yours, icon: <Pencil size={15} />, id: "data", title: "Your data" },
];
const PROJECT: Section[] = [
  {
    Rows: LinkedRepos,
    // A snapshot page links none
    here: () => !!src.value.link,
    icon: <Link size={15} />,
    id: "linked",
    title: "Linked repos",
  },
  {
    Rows: ReviewMarks,
    icon: <CheckAll size={15} />,
    id: "marks",
    title: "Review marks",
  },
];
/** The section open, there again as the dialog opens again. */
const shown = signal("look");

/**
 * Settings: its sections in a sidebar under its search, the rows of one beside it. The search finds in all of them: the rows left, each
 * under its section's name, the words typed lit; Esc empties it, then closes the dialog (ADR-141).
 */
export function SettingsDialog() {
  const its = project.value ? PROJECT.filter((x) => x.here?.() ?? true) : [];
  const sections = [...APP, ...its];
  // Asked from a link or a badge: at Linked repos
  const [at, setAt] = useState(() =>
    askLink.peek() === undefined ? shown.peek() : "linked"
  );
  const on = sections.find((x) => x.id === at) ?? sections[0]!;
  const n = needLink.value.length;
  const [q, setQ] = useState("");
  const typed = typedIn(q);
  const body = useRef<HTMLDivElement>(null);
  // Where the section was as the search began, gone back to as it's emptied
  const place = useRef(0);
  const search = (to: string) => {
    if (!typed.length) {
      place.current = body.current!.scrollTop;
    }
    setQ(to);
  };
  const open = (id: string) => {
    place.current = 0;
    setQ("");
    setAt(id);
    shown.value = id;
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
  const list = useSlide<HTMLDivElement>(
    typed.length ? undefined : on.id,
    '[aria-selected="true"]'
  );
  const tab = ({ id, title, icon }: Section) => (
    <button
      type="button"
      role="tab"
      key={id}
      class="snav-i"
      aria-selected={!typed.length && id === on.id}
      tabIndex={id === on.id ? 0 : -1}
      onClick={() => open(id)}
    >
      {icon}
      {title}
      {id === "linked" && n > 0 && (
        <span class="lk-badge" title={`${plural(n, "repo")} to link`}>
          {n}
        </span>
      )}
    </button>
  );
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
      <div class="sset">
        <div class="sside">
          <SearchField label="Search the settings" value={q} onInput={search} />
          <div
            class="snav dtabs"
            role="tablist"
            aria-label="Settings"
            aria-orientation="vertical"
            ref={list}
            // The arrows go through them here too, the focus along
            onKeyDown={(e) => turnTabs(e.currentTarget, e, true)}
          >
            {APP.map(tab)}
            {project.value && (
              <div class="snav-for" role="presentation">
                For {name.value} alone
              </div>
            )}
            {its.map(tab)}
          </div>
        </div>
        {typed.length ? (
          <div class="sbody2 sfound" key="found" ref={body}>
            <Typed.Provider value={typed}>
              {sections.map(({ id, Rows }) => (
                <Rows key={id} />
              ))}
            </Typed.Provider>
            <p class="sempty">Nothing called that.</p>
          </div>
        ) : (
          <div
            class="sbody2"
            key={on.id}
            ref={body}
            role="tabpanel"
            aria-label={on.title}
          >
            <on.Rows />
          </div>
        )}
      </div>
    </Modal>
  );
}

/** A setting that is on or off, by its switch. */
const Switch = ({ of, label }: { of: keyof Settings; label: string }) => (
  <Toggle
    on={!!settings.value[of]}
    label={label}
    onChange={(v) => set({ [of]: v })}
  />
);

function Look() {
  const s = settings.value;
  const picked = COLORS.find((c) => c.id === s.colors) ?? COLORS[0];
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
      <Row label="Colors" hint={`${picked.name}, ${picked.idea}`}>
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
      <Row label="Size" hint="Of everything; auto goes by your screen.">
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
    </Groups>
  );
}

/** How it looks: its theme and size, then the picture behind it. */
function Looks() {
  return (
    <>
      <Look />
      <Background />
    </>
  );
}

/** What moves and what rings: both off by a switch each. */
function Motion() {
  const s = settings.value;
  // As the system asks for it, it's on, whatever this one says
  const all = systemStill.value;
  return (
    <Groups>
      <h4>Motion and sound</h4>
      <Row
        label="Reduce motion"
        hint={
          all
            ? "On, as your system asks every app for less motion."
            : "Nothing in the app moves: what would slide or fade is there at once."
        }
      >
        <Toggle
          on={still()}
          label="Reduce motion"
          disabled={all}
          onChange={(v) => set({ still: v })}
        />
      </Row>
      <Row
        label="Chime when you check"
        hint="Glass for code, wood for a node; brighter as a flow or the whole change is done."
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
          <Switch of="sound" label="Chime when you check" />
        </span>
      </Row>
    </Groups>
  );
}

/** What stands round the page. */
function Frame() {
  return (
    <Groups>
      <h4>Window</h4>
      <Row
        label="Start in zen"
        hint={
          <Keyed text="The top bar and the tabs folded away till [[zen]] brings them back." />
        }
      >
        <Switch of="zen" label="Start in zen" />
      </Row>
      <Row
        label="Session tab"
        hint={
          <Keyed text="At the window's left edge, with how many of your notes are open. Off, [[session]] opens them." />
        }
      >
        <Switch of="sessionTab" label="Session tab" />
      </Row>
    </Groups>
  );
}

function CodeRows() {
  const s = settings.value;
  return (
    <Groups>
      <h4>Code</h4>
      <Row
        label="Lines around a change"
        hint={
          <Keyed text="The nearest, a row opening the rest, or the whole file. [[wholeFile]] switches them." />
        }
      >
        <Seg
          value={s.lines}
          onChange={(lines) => set({ lines })}
          options={[
            { value: "around", label: "The nearest" },
            { value: "whole", label: "Whole file" },
          ]}
        />
      </Row>
      <Row
        label="Minimap"
        hint="A file's changes at its right edge, a press going there; auto, on a long file."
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
      <Row label="Text size">
        <Seg
          value={String(s.code)}
          onChange={(v) => set({ code: Number(v) })}
          options={CODE_SIZES.map((v) => ({
            value: String(v),
            label: String(v),
          }))}
        />
      </Row>
      <Row label="Tab width" hint="In spaces.">
        <Seg
          value={String(s.tabWidth)}
          onChange={(v) => set({ tabWidth: Number(v) as Settings["tabWidth"] })}
          options={["2", "4", "8"].map((v) => ({ value: v, label: v }))}
        />
      </Row>
      <Row label="Wrap long lines">
        <Switch of="wrap" label="Wrap long lines" />
      </Row>
    </Groups>
  );
}

/** A slider for a number that multiplies the usual, what it is beside it. */
const Times = ({
  of,
  label,
  min,
  max,
}: {
  of: "space" | "indent";
  label: string;
  min: number;
  max: number;
}) => (
  <span class="vol">
    <input
      type="range"
      min={min}
      max={max}
      step={0.05}
      value={settings.value[of]}
      aria-label={label}
      onInput={(e) => set({ [of]: Number(e.currentTarget.value) })}
    />
    <span class="num faint">{settings.value[of].toFixed(2)}×</span>
  </span>
);

/**
 * What the calm overhaul dropped and some still want (ADR-171): each as it is without it, at first. What earns its place moves to a section
 * of its own kind.
 */
function Lab() {
  const s = settings.value;
  return (
    <Groups>
      <h4>Lab</h4>
      <Row
        label="Go on after a check"
        hint={
          <Keyed text="By [[act]], to the next one left; off, it only checks." />
        }
      >
        <Switch of="advance" label="Go on after a check" />
      </Row>
      <Row
        label="Double Space"
        hint={
          <Keyed text="[[act]] twice checks what's picked, or unchecks it; once does nothing." />
        }
      >
        <Switch of="doubleSpace" label="Double Space" />
      </Row>
      <Row label="Fold reviewed changes" hint="To one line, till you open it.">
        <Switch of="fold" label="Fold reviewed changes" />
      </Row>
      <Row
        label="Split a file by its changes"
        hint="Each a card of its own, checked on its own."
      >
        <Switch of="split" label="Split a file by its changes" />
      </Row>
      <Row label="A change's check" hint="At which end of its header.">
        <Seg
          value={s.check}
          onChange={(check) => set({ check })}
          options={[
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
          ]}
        />
      </Row>
      <Row label="Chime when you uncheck">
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
          <Switch of="unsound" label="Chime when you uncheck" />
        </span>
      </Row>
      <Row label="Line height" hint="In trees, code, files and text.">
        <Times of="space" label="Line height" min={0.8} max={1.5} />
      </Row>
      <Row label="Tree indent" hint="How far each level steps in.">
        <Times of="indent" label="Tree indent" min={1} max={2} />
      </Row>
      <Row
        label="Center the content"
        hint="What you read in a column of readable width."
      >
        <Switch of="centered" label="Center the content" />
      </Row>
      <Row
        label="Leave out shared indentation"
        hint="Deep code reads from the left edge."
      >
        <Switch of="dedent" label="Leave out shared indentation" />
      </Row>
      <Row label="Minimap size">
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
      <Row
        label="Only a step's part, in the Wizard"
        hint="A step that names a function or some lines draws those of its file, a row opening the rest: in every step, or in the ones after its first."
      >
        <Seg
          value={s.stepPart}
          onChange={(stepPart) => set({ stepPart })}
          options={[
            { value: "every", label: "Every step" },
            { value: "later", label: "Later ones" },
            { value: "never", label: "Off" },
          ]}
        />
      </Row>
      <Row label="Show shortcuts" hint="Each button's key, small on it.">
        <Switch of="showKeys" label="Show shortcuts" />
      </Row>
    </Groups>
  );
}

function GitHub() {
  const s = settings.value;
  return (
    <Groups>
      <h4>GitHub</h4>
      <Row
        label="Send my verdict to GitHub"
        hint="Your approval, or the changes you ask for, as your review there."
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
        hint="A file whose every change you checked. Viewed is yours alone: nobody is told."
      >
        <Switch of="ghViewed" label="Mark files Viewed on GitHub" />
      </Row>
    </Groups>
  );
}

/** What's kept of you: how you use it, if you ask for that (ADR-138), where it's written and what of it to delete; and these settings. */
function Yours() {
  const r = recorded.value;
  // Its size as it shows
  useEffect(() => void load(), []);
  return (
    <Groups>
      <h4>Your data</h4>
      {r && (
        <Row
          label="Record how I use treefy"
          hint={
            <>
              What you press, where you go and for how long; never a name, a
              path or a word you type. It goes to{" "}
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
      )}
      {r && r.bytes > 0 && (
        <Row
          label="What was recorded"
          hint={`${Math.max(1, Math.round(r.bytes / 1000))} kB.`}
        >
          <button type="button" class="btn small" onClick={() => void drop()}>
            Delete
          </button>
        </Row>
      )}
      <Row label="Start over" hint="Every setting of the app as it came.">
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

/** The marks you made on the change open. */
function ReviewMarks() {
  const entry = project.value?.entries.find((e) => e.id === active.value);
  return (
    <Groups>
      <h4>Review marks</h4>
      <Row
        label="Start over"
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

import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { chime } from "../lib/sound";
import { autoSize, CODE_SIZES } from "../lib/util";
import {
  active,
  DEFAULTS,
  mark,
  marks,
  name,
  project,
  set,
  settings,
  settingsOpen,
  src,
  toast,
  version,
} from "../store";
import type { Settings } from "../store";
import { Keyed, Modal, Seg, Tabs } from "./bits";
import { Folder, Gear, Volume } from "./icons";
import { askLink, linked, loadLinked } from "./Linked";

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
 * The repos linked to the project open, which its docs' links open by their first folder: each by its name and folder, to remove,
 * and a name and a path to link one. Kept in the project's store, out of the repo, where treefy link writes them too.
 */
function LinkedRepos() {
  const l = linked.value;
  const asked = askLink.peek();
  const [repo, setRepo] = useState(asked ?? "");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; n: number }>();
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const shown = !!l && l.project === name.value;
  // Asked from a link's note: here, its name filled in, the path to write
  useEffect(() => {
    if (shown && askLink.peek() !== undefined) {
      askLink.value = undefined;
      box.current?.scrollIntoView({ block: "start" });
      field.current?.focus();
    }
  }, [shown]);
  const s = src.value;
  if (!(shown && s.link && s.unlink)) {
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
  const at = name.value;
  return (
    <div ref={box}>
      <h4>Linked repos</h4>
      <p class="sh2 xrepo-hint">
        The repos {at}'s tree docs link into: a link whose first folder is a
        name here, as [[billing/docs/pay]], opens that repo's doc. Kept for this
        project, out of its repo.
      </p>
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
            linked.value = {
              ...(await s.link!(at, repo.trim(), path.trim())),
              project: at,
            };
            toast(`Linked ${repo.trim()}`);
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
    </div>
  );
}

/** Settings in tabs, each a group of what they hold: System for the app as this browser keeps it, Project for the project open. */
export function SettingsDialog() {
  // Asked from a link's note: at Linked repos
  const [tab, setTab] = useState<"system" | "project">(() =>
    askLink.peek() === undefined ? "system" : "project"
  );
  return (
    <Modal
      cls="settings"
      icon={<Gear />}
      title="Settings"
      onClose={() => (settingsOpen.value = false)}
      tools={
        version.value && (
          <span class="faint mono sver" title="The version of treefy">
            treefy {version.value}
          </span>
        )
      }
    >
      <Tabs
        label="Settings"
        value={tab}
        onChange={setTab}
        options={[
          { value: "system", label: "System" },
          { value: "project", label: "Project" },
        ]}
      />
      <div class="sbody2" key={tab}>
        {tab === "system" ? <SystemTab /> : <ProjectTab />}
      </div>
    </Modal>
  );
}

/** The app as this browser keeps it: the look, reading code, the review's behaviour, the sound. */
function SystemTab() {
  const s = settings.value;
  const on = (key: keyof Settings, label: string) => (
    <Toggle on={!!s[key]} label={label} onChange={(v) => set({ [key]: v })} />
  );
  return (
    <>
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
        label="Space twice unmarks"
        hint={
          <Keyed text="On a reviewed change or node, a second [[act]] unmarks it; [[uncheck]] always does." />
        }
      >
        {on("doubleSpace", "Space twice unmarks")}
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
      <h4>Start over</h4>
      <Row label="Settings" hint="Every setting here as it came.">
        <button
          type="button"
          class="btn small"
          onClick={() =>
            // The tour offered once stays offered
            (
              (settings.value = {
                ...DEFAULTS,
                toured: settings.value.toured,
              }),
              toast("Settings reset")
            )}
        >
          Reset
        </button>
      </Row>
    </>
  );
}

/** The project open: the repos its docs link into, and its review marks. */
function ProjectTab() {
  const entry = project.value?.entries.find((e) => e.id === active.value);
  if (!project.value) {
    return <p class="sh2 sempty">Open a project to see its settings.</p>;
  }
  return (
    <>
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
          onClick={() => (
            mark([...marks.value], false),
            toast("Marks cleared")
          )}
        >
          Clear
        </button>
      </Row>
    </>
  );
}

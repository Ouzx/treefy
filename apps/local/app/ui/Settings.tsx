import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";

import { chime } from "../lib/sound";
import { autoSize, CODE_SIZES } from "../lib/util";
import {
  active,
  DEFAULTS,
  mark,
  marks,
  project,
  set,
  settings,
  settingsOpen,
  toast,
  version,
} from "../store";
import type { Settings } from "../store";
import { Keyed, Keys, Seg, useLayer } from "./bits";
import { Gear, Volume } from "./icons";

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

/** Settings: how the app looks, and how a review behaves; all of it kept in this browser. */
export function SettingsDialog() {
  const s = settings.value;
  const close = () => (settingsOpen.value = false);
  const on = (key: keyof Settings, label: string) => (
    <Toggle on={!!s[key]} label={label} onChange={(v) => set({ [key]: v })} />
  );
  const entry = project.value?.entries.find((e) => e.id === active.value);
  const box = useRef<HTMLDivElement>(null);
  useLayer(true, close, box);
  return (
    <div class="scrim">
      <div ref={box} class="modal settings" role="dialog" aria-label="Settings">
        <div class="mh">
          <Gear />
          <h2>Settings</h2>
          <span class="spacer" />
          {version.value && (
            <span class="faint mono sver" title="The version of treefy">
              treefy {version.value}
            </span>
          )}
          <Keys k="close" />
        </div>
        <div class="sbody2">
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
          <Row
            label="Size"
            hint="The whole app, as the browser's zoom makes it; auto by the screen's width."
          >
            <Seg
              value={String(s.scale)}
              onChange={(v) =>
                set({ scale: v === "auto" ? "auto" : Number(v) })
              }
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
          <Row
            label="Center the content"
            hint={
              <Keyed text="Code, changes, the Wizard and trees in a column of readable width; off, they use the pane's whole width. [[center]] anywhere." />
            }
          >
            {on("centered", "Center the content")}
          </Row>
          <Row label="Wrap long lines of code">
            {on("wrap", "Wrap long lines of code")}
          </Row>
          <h4>Review</h4>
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
                    onInput={(e) =>
                      set({ volume: Number(e.currentTarget.value) })
                    }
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
          <Row
            label="Go on after a check"
            hint="To the next change, then the next node and flow with something left."
          >
            {on("advance", "Go on after a check")}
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
          <Row
            label="Open changed sections"
            hint={
              <Keyed text="Under their nodes, when a flow opens. Off: press § or [[open]]." />
            }
          >
            {on("sections", "Open changed sections")}
          </Row>
          <h4>Start over</h4>
          <Row
            label="Review marks"
            hint={
              entry
                ? `On ${entry.label}: ${marks.value.size} marked.`
                : undefined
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
          <Row label="Settings">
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
        </div>
      </div>
    </div>
  );
}

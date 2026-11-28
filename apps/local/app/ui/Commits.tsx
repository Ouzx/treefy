import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";

import { pickOf, picked } from "../lib/commits";
import { ago } from "../lib/util";
import { name, patch, route, src } from "../store";
import type { Commit } from "../types";
import { Check, Commit as CommitIcon, UpDown } from "./icons";

/** Whether the commit picker is open: Shift+C, or its button. */
export const pickerOpen = signal(false);
/** Each branch's commits, once read; and the commit picked last, where a shift-press stretches a range from. */
const lists = new Map<string, { base: string; commits: Commit[] }>();
let anchor: number | undefined;

/**
 * Which of a branch's commits the review shows (R2): all of them, one, or a range; Shift+C opens it. A press picks one commit, shift
 * and a press stretch the pick from the last one picked; the flows, flags and marks follow, the marks the branch's own.
 */
export function Commits({ entry }: { entry: string }) {
  // The review shown is made again for each pick: the list read, and the commit picked last, outlast it
  const key = `${name.value}\u0000${entry}`;
  const [got, setGot] = useState(lists.get(key));
  const box = useRef<HTMLDivElement>(null);
  const open = pickerOpen.value;
  useEffect(() => {
    let live = true;
    src.value.picks?.(name.value, entry).then(
      (g) => (lists.set(key, g), live && setGot(g)),
      () => {}
    );
    return () => {
      live = false;
    };
  }, [key]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const off = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) && (pickerOpen.value = false);
    const esc = (e: KeyboardEvent) =>
      e.key === "Escape" && (pickerOpen.value = false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    box.current?.querySelector<HTMLElement>(".cpick.on, .cpick")?.focus();
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  useEffect(() => () => void (pickerOpen.value = false), []);
  if (!got || got.commits.length < 2) {
    return null;
  }
  const list = got.commits;
  const sel = picked(route.value.commits, got.base, list);
  const choose = (commits: string | undefined) =>
    patch({
      commits,
      doc: undefined,
      node: undefined,
      file: undefined,
      hunk: undefined,
    });
  const press = (k: number, more: boolean) => {
    choose(
      pickOf(more && anchor !== undefined ? anchor : k, k, got.base, list)
    );
    if (!more) {
      anchor = k;
    }
    pickerOpen.value = false;
  };
  const label = sel
    ? sel[0] === sel[1]
      ? `Commit ${sel[0] + 1} of ${list.length}`
      : `Commits ${sel[0] + 1}–${sel[1] + 1} of ${list.length}`
    : `All ${list.length} commits`;
  return (
    <div class="commits" ref={box}>
      <button
        type="button"
        class={`btn small ghost cbtn ${sel ? "on" : ""}`}
        aria-expanded={open}
        onClick={() => (pickerOpen.value = !open)}
        title="Pick the commits to review (⇧C)"
      >
        <CommitIcon size={13} /> {label} <UpDown size={12} />
      </button>
      {open && (
        <div
          class="menu cmenu"
          role="listbox"
          aria-label="The commits to review"
        >
          <button
            type="button"
            class={`mi cpick ${sel ? "" : "on"}`}
            onClick={() => (choose(undefined), (pickerOpen.value = false))}
          >
            <span>{!sel && <Check size={13} />}</span>
            <span>All commits</span>
            <span class="faint">{list.length}</span>
          </button>
          <div class="mg">One, or shift and another for a range</div>
          {list.map((c, k) => {
            const on = !!sel && k >= sel[0] && k <= sel[1];
            return (
              <button
                type="button"
                key={c.rev}
                role="option"
                aria-selected={on}
                class={`mi cpick ${on ? "on" : ""}`}
                onClick={(e) => press(k, e.shiftKey)}
              >
                <span class="cnum">{on ? <Check size={13} /> : k + 1}</span>
                <span style={{ minWidth: 0 }}>
                  <span class="csub">{c.subject}</span>
                  <span class="sub">
                    <span class="mono">{c.short}</span> · {c.author} ·{" "}
                    {ago(c.date)}
                  </span>
                </span>
                <span />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

import { repoName } from "../../shared/prs";
import { repoLine } from "../../shared/repo-colors";
import { under } from "../../shared/under";
import { parted } from "./split";
import type { Share } from "./split";

/** What the popover says: a number's name, or a day; how much in all, as it's written; each repo's share, in the order to list them. */
export interface Told {
  name: string;
  all: string;
  shares: readonly Share[];
  /** The repos with nothing, in one quiet line; left out where which they are changes from day to day. */
  none?: readonly string[];
  /** The repos it couldn't be read of, so it's of the others alone. */
  unread?: readonly string[];
  note?: string;
}

const shown = signal<
  (Told & { box: Pick<DOMRect, "x" | "y" | "width" | "height"> }) | undefined
>();
let wait = 0;
let last = 0;

/** Shows it by its box once the pointer rests there: soon, as it opens nothing and covers little, and at once from another's a moment ago. */
export function tell(told: Told, box: () => DOMRect, now = false) {
  clearTimeout(wait);
  const put = () => (shown.value = { ...told, box: box() });
  if (now || telling() || Date.now() - last < 300) {
    put();
  } else {
    wait = window.setTimeout(put, 120);
  }
}
/** Takes it away. A moment later when the pointer left, so on its way to the number beside it the popover goes along. */
export function untell(now = false) {
  clearTimeout(wait);
  const off = () => {
    if (telling()) {
      last = Date.now();
      shown.value = undefined;
    }
  };
  if (now) {
    off();
  } else {
    wait = window.setTimeout(off, 80);
  }
}

/** Whether it shows: a press or a scroll takes it away wherever the pointer still rests. */
export const telling = () => !!shown.peek();

/** What holds a repo's color: its row here, its part of the wave. */
export const tint = (repo: string) => ({ "--repo": repoLine(repo) });

/** Each repo's share in words, for who can't see the popover. */
export const inWords = (shares: readonly Share[]) =>
  shares.map((s) => `${repoName(s.repo)} ${s.n.toLocaleString()}`).join(", ");

/** What a number of the band needs to show its shares: under the pointer, by the keyboard, and pressed, as on a phone. */
export function sharing(told: Told) {
  const box = (e: { currentTarget: EventTarget | null }) => {
    const el = e.currentTarget as HTMLElement;
    return () => el.getBoundingClientRect();
  };
  return {
    role: "group" as const,
    tabIndex: 0,
    "aria-label": `${told.name}, ${told.all}: ${inWords(told.shares)}`,
    onPointerEnter: (e: PointerEvent) =>
      e.pointerType !== "touch" && tell(told, box(e)),
    onPointerLeave: (e: PointerEvent) => e.pointerType !== "touch" && untell(),
    onClick: (e: MouseEvent) => tell(told, box(e), true),
    onFocus: (e: FocusEvent) =>
      (e.target as Element).matches(":focus-visible") &&
      tell(told, box(e), true),
    onBlur: () => untell(),
  };
}

/** A number's shares as the popover has them, the most first. */
export function toldOf(
  name: string,
  n: number,
  shares: readonly Share[],
  note?: string
): Told {
  const { some, none, unread } = parted(shares);
  const all = `${unread.length ? "at least " : ""}${n.toLocaleString()}`;
  return { name, all, shares: some, none, unread, note };
}

/** Repos named in a line: up to three. */
const named = (repos: readonly string[]) =>
  repos.length > 3 ? `${repos.length} others` : repos.map(repoName).join(", ");

/**
 * The one popover of Overview's numbers and its wave, in a workspace: what each repo has of the number, or of the day, under the pointer,
 * a bar each against the one with the most. It goes along from one to the next, its bars with it, and takes no press itself.
 */
export function Shares() {
  const at = shown.value;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = () => untell(true);
    const key = (e: KeyboardEvent) => e.key === "Escape" && off();
    addEventListener("pointerdown", off, true);
    addEventListener("scroll", off, true);
    addEventListener("blur", off);
    addEventListener("keydown", key, true);
    return () => {
      off();
      removeEventListener("pointerdown", off, true);
      removeEventListener("scroll", off, true);
      removeEventListener("blur", off);
      removeEventListener("keydown", key, true);
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && at) {
      const { left, top } = under(at.box, {
        w: el.offsetWidth,
        h: el.offsetHeight,
      });
      el.style.translate = `${left}px ${top}px`;
      // Once it stands in its first place: from there on it glides
      void el.offsetWidth;
      el.dataset.placed = "";
    }
  }, [at]);
  if (!at) {
    return null;
  }
  const most = Math.max(...at.shares.map((s) => s.n));
  const { none = [], unread = [] } = at;
  return (
    <div ref={ref} class="shares" aria-hidden="true">
      <div class="keytip sh-box">
        <div class="sh-head">
          <span>{at.name}</span>
          <span class="num">{at.all}</span>
        </div>
        {at.shares.map((s, i) => (
          <div key={s.repo} class="sh-row" style={tint(s.repo)}>
            <span class="sh-name">{repoName(s.repo)}</span>
            <i style={{ "--of": s.n / most, "--i": i }} />
            <span class="num">{s.n.toLocaleString()}</span>
          </div>
        ))}
        {none.length > 0 && (
          <div class="sh-quiet">Nothing from {named(none)}</div>
        )}
        {unread.length > 0 && (
          <div class="sh-quiet">Couldn’t read {named(unread)}</div>
        )}
        {at.note && <div class="sh-quiet">{at.note}</div>}
      </div>
    </div>
  );
}

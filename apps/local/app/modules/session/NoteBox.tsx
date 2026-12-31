import { signal } from "@preact/signals";
import { placeText } from "@treefy/core";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Plane } from "../../shared/icons";
import { noRepeats } from "../../shared/keys";
import { useLayer } from "../../shared/Modal";
import { scrollerOf } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { used } from "../../shared/used";
import { store as keep, zoomOf } from "../../shared/util";
import {
  addNote,
  name,
  noting,
  placeKey,
  sessionOpen,
  toast,
} from "../../store";
import type { Noting } from "../../store";
import type { Anchor } from "../../types";
import { notedOn } from "../record/names";
import { SendButton } from "./Ask";
import type { Sends } from "./Ask";
import { Images, keepImage, pasted } from "./Images";
import { placeOf } from "./Mention";
import { beside, mustIn } from "./place";
import type { Edges } from "./place";

/** A note half written: kept by the place it's on till it's sent, over a slip of the hand and a reload. */
interface Draft {
  text: string;
  images: string[];
  must?: boolean;
}
const DRAFTS = "treefy:drafts";
const drafts = () => keep.get<Record<string, Draft>>(DRAFTS, {});
const draftOf = (n: Noting, at = n.at) =>
  JSON.stringify([name.value, n.entry, placeKey(at)]);
/** Keeps one, or lets it go once it's empty or sent; the twenty last written at most. */
function keepDraft(key: string, d?: Draft) {
  const { [key]: _, ...rest } = drafts();
  const full = d && (d.text || d.images.length || d.must);
  keep.set(
    DRAFTS,
    Object.fromEntries(
      [...Object.entries(rest), ...(full ? [[key, d] as const] : [])].slice(-20)
    )
  );
}

/** The words of a note half written, taken from where they wait: the session's window goes on with them. */
export function takeDraft(n: Noting) {
  const key = draftOf(n);
  const d = drafts()[key];
  keepDraft(key);
  return d;
}

/** Files let go on the window, till the box or the session's window takes them. */
export const dropped = signal<readonly File[]>([]);

/** The control pressed last, or where the last key was: what a box opened by a press opens at. */
let press: Element | undefined;

const placed = (at: Anchor) => !!(placeText(at) || at.quote);
const seen = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
};
/** What the keys picked, for a note by its key: the control that notes it by a press, else the thing itself. */
function pickedFor(at: Anchor) {
  const same = (el: Element) => {
    const x = placeOf(el);
    return (
      !!x &&
      placed(at) &&
      x.file === at.file &&
      x.doc === at.doc &&
      x.node === at.node &&
      x.pr === at.pr
    );
  };
  const find = (css: string, ok: (el: Element) => boolean) =>
    [...document.querySelectorAll(css)].find((el) => seen(el) && ok(el));
  return (
    find('.sel [data-keys="note"]', same) ??
    find('[data-keys="note"]', (el) => same(el) || !el.closest("[data-at]")) ??
    find(".sel", same) ??
    find("[data-at]", same)
  );
}

/** The edges of what a note is on: a selection's from its first line's top, at its last one's end; of something tall, its top in sight. */
function edgesOf(on: Element | Range): Edges | undefined {
  if (on instanceof Range) {
    const rs = [...on.getClientRects()];
    const last = rs.at(-1);
    return (
      last && {
        left: last.right,
        right: last.right,
        top: rs[0]!.top,
        bottom: last.bottom,
      }
    );
  }
  const r = on.getBoundingClientRect();
  if (!on.isConnected || !r.width) {
    return undefined;
  }
  const pane = scrollerOf(on)?.getBoundingClientRect().top ?? 0;
  const top = r.height > 160 ? Math.max(r.top, pane) : r.top;
  return {
    left: r.left,
    right: r.right,
    top,
    bottom: r.height > 160 ? top + 40 : r.bottom,
  };
}

/**
 * The note written in place: a small box where the words were picked or the button pressed. Enter sends it to the review session, whose
 * window stays shut, the button says so and the box goes; Esc or a press outside closes it, the selection and the focus back as they
 * were, and its words wait there for the next time. "! " first makes it a must-fix; an image is pasted or dropped in.
 */
export function NoteBox() {
  const n = noting.value;
  useEffect(() => {
    const click = (e: Event) => {
      const el = e.target as Element;
      press = el.closest("button, a, [role=button]") ?? el;
    };
    const key = () => (press = undefined);
    addEventListener("click", click, true);
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("click", click, true);
      removeEventListener("keydown", key, true);
    };
  }, []);
  // The session's window takes its place, and goes on with its note (Session.tsx#SessionDock)
  return n && !sessionOpen.value ? <Box key={n.id} n={n} /> : null;
}

function Box({ n }: { n: Noting }) {
  const key = draftOf(n);
  const [draft, setDraft] = useState<Draft>(() => {
    const all = drafts();
    const before = n.was && draftOf(n, n.was);
    if (before && before !== key && all[before]) {
      keepDraft(before);
      keepDraft(key, all[before]);
      return all[before];
    }
    return {
      ...(all[key] ?? { text: "", images: [] }),
      ...(n.must && { must: true }),
    };
  });
  const [state, setState] = useState<Sends>("rest");
  const [why, setWhy] = useState("");
  const now = useRef(draft);
  const change = (x: Partial<Draft>) => {
    now.current = mustIn({ ...now.current, ...x });
    setDraft(now.current);
    keepDraft(key, now.current);
  };
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    // Pressed at its edge, its field keeps the caret: the page's keys are no place for its words
    box.current!.addEventListener("mousedown", (e) => {
      if (!(e.target as Element).closest("textarea, button")) {
        e.preventDefault();
      }
    });
    return noRepeats();
  }, []);

  // The words picked as it opened, held and lit while it has the caret: a field focused lets the page's own selection go
  const words = useRef<Range>(undefined);
  useLayoutEffect(() => {
    const s = getSelection();
    words.current =
      s?.rangeCount && !s.isCollapsed
        ? s.getRangeAt(0).cloneRange()
        : undefined;
    const quoted = n.at.quote ? words.current : undefined;
    // Your agent's words lie over all the page, and would over this: they step aside, and it opens at their mark
    const shown = document.querySelector<HTMLElement>(".cpop:popover-open");
    const from = words.current?.startContainer;
    // One open by a hover alone, while words are picked elsewhere, is no place of the note's
    const over = !from || shown?.contains(from) ? shown : undefined;
    shown?.hidePopover();
    // By its key on nothing with a place of its own, as code no node explains: at what the page reads, by its heading
    const on =
      n.on ??
      over?.previousElementSibling ??
      quoted ??
      press ??
      pickedFor(n.at) ??
      document.querySelector(".oneread > h2, .wcard > h2") ??
      undefined;
    const lit = n.on instanceof Range ? n.on : quoted;
    if (lit) {
      CSS.highlights?.set("noted", new Highlight(lit));
    }
    let last: Edges | undefined;
    let up: boolean | undefined;
    const put = () => {
      const el = box.current!;
      const z = zoomOf();
      // What's in sight of the window: a phone's keyboard takes its foot
      const v = visualViewport;
      const win = {
        left: v?.offsetLeft ?? 0,
        top: v?.offsetTop ?? 0,
        right: (v?.offsetLeft ?? 0) + (v?.width ?? innerWidth),
        bottom: (v?.offsetTop ?? 0) + (v?.height ?? innerHeight),
      };
      const [w, h] = [el.offsetWidth * z, el.offsetHeight * z];
      const mid = (win.left + win.right - w) / 2;
      // Its lines drawn no more, as you scrolled far: it stays where it was; on nothing, low in the middle
      last = (on && edgesOf(on)) ??
        last ?? {
          left: mid,
          right: mid,
          top: win.top + (win.bottom - win.top) * 0.6,
          bottom: win.top + (win.bottom - win.top) * 0.6,
        };
      const at = beside(last, w, h, win, up);
      ({ up } = at);
      el.style.left = `${at.x / z}px`;
      el.style.top = `${at.y / z}px`;
      el.style.transformOrigin = `${Math.max(0, last.left - at.x) / z}px ${at.up ? "100%" : "0"}`;
    };
    const again = () => ((up = undefined), put());
    put();
    field.current?.focus({ preventScroll: true });
    const grown = new ResizeObserver(put);
    grown.observe(box.current!);
    addEventListener("scroll", put, { capture: true, passive: true });
    addEventListener("resize", again);
    visualViewport?.addEventListener("resize", again);
    visualViewport?.addEventListener("scroll", put);
    return () => {
      CSS.highlights?.delete("noted");
      grown.disconnect();
      removeEventListener("scroll", put, { capture: true });
      removeEventListener("resize", again);
      visualViewport?.removeEventListener("resize", again);
      visualViewport?.removeEventListener("scroll", put);
    };
  }, []);

  const gone = () => {
    if (noting.peek() === n) {
      noting.value = undefined;
    }
  };
  useLayer(
    state !== "sent",
    () => {
      field.current?.blur();
      const s = getSelection();
      if (words.current && s) {
        s.removeAllRanges();
        s.addRange(words.current);
      }
      gone();
    },
    box
  );

  // Its images, each kept by the server as it comes: how many are on their way, which the note waits for
  const [coming, setComing] = useState(0);
  const waits = useRef<Promise<unknown>[]>([]);
  const no = (e: unknown) => {
    waits.current = [];
    setWhy(e instanceof Error ? e.message : String(e));
  };
  const attach = (files: readonly File[]) => {
    setWhy("");
    setComing((c) => c + files.length);
    const at = name.value;
    waits.current.push(
      ...files.map(async (f) => {
        try {
          const x = await keepImage(at, f);
          change({ images: [...now.current.images, x] });
        } catch (e) {
          no(e);
          throw e;
        } finally {
          setComing((c) => c - 1);
        }
      })
    );
    // Said above; a note sent meanwhile hears of it from its own wait
    for (const p of waits.current) {
      p.catch(() => {});
    }
  };
  const files = dropped.value;
  useEffect(() => {
    if (files.length) {
      dropped.value = [];
      attach(files);
    }
  }, [files]);

  const send = async () => {
    const { text, images, must } = now.current;
    if (state === "sending" || state === "sent") {
      return;
    }
    if (
      !placed(n.at) &&
      !text.trim() &&
      !images.length &&
      !waits.current.length
    ) {
      return field.current?.focus();
    }
    setWhy("");
    setState("sending");
    const at = name.value;
    try {
      await Promise.all(waits.current);
      // Never to a project opened while its images came: it says nothing there
      if (name.value !== at) {
        throw new Error(`${name.value} was opened meanwhile`);
      }
      const its = now.current.images;
      await addNote({
        ...(n.entry && { entry: n.entry }),
        at: n.at,
        text: text.trim(),
        ...(its.length && { images: its }),
        ...(must && { kind: "must-fix" }),
        ...(n.from && { from: n.from }),
      });
      used({
        t: "note",
        ...(n.entry && { change: n.entry }),
        ...(must && { kind: "must-fix" }),
        on: notedOn(n.at),
        images: its.length,
      });
      keepDraft(key);
      // The page has the keys again at once, its words let go
      field.current?.blur();
      getSelection()?.removeAllRanges();
      setState("sent");
    } catch (e) {
      no(e);
      setState("failed");
      if (noting.peek() === n) {
        field.current?.focus({ preventScroll: true });
      } else {
        toast(`Your note wasn't saved, its words wait where you wrote it`);
      }
    }
  };
  // Sent, it says so a moment, over nothing you'd press; the Enter that sent it, held, isn't the page's
  useEffect(() => {
    if (state !== "sent") {
      return;
    }
    CSS.highlights?.delete("noted");
    const held = (e: KeyboardEvent) => {
      if (e.repeat && e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    addEventListener("keydown", held, true);
    const t = setTimeout(gone, 1400);
    return () => {
      removeEventListener("keydown", held, true);
      clearTimeout(t);
    };
  }, [state]);

  return (
    <div
      ref={box}
      class={`notebox ${draft.must ? "must" : ""} ${state === "sent" ? "sent" : ""}`}
      role="dialog"
      aria-label="A note for your agent"
      onPaste={(e) => {
        const got = pasted(e);
        if (got.length) {
          attach(got);
        }
      }}
    >
      <div class="noterow">
        {draft.must && (
          <button
            type="button"
            class="nkind must-fix on tag"
            title="It must change before you approve: a press takes it back"
            onClick={() => (
              change({ must: undefined }),
              field.current?.focus()
            )}
          >
            Must-fix
          </button>
        )}
        <textarea
          ref={field}
          rows={1}
          placeholder="A note for your agent"
          aria-label="Your note"
          value={draft.text}
          readOnly={state === "sending"}
          onInput={(e) => {
            change({ text: e.currentTarget.value });
            // The mark it took off the words
            e.currentTarget.value = now.current.text;
          }}
          onKeyDown={(e) => {
            if (e.isComposing) {
              return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            } else if (
              e.key === "Backspace" &&
              now.current.must &&
              !e.currentTarget.selectionEnd
            ) {
              e.preventDefault();
              change({ must: undefined });
            }
          }}
        />
        <SendButton
          state={state}
          cls="notesend"
          why={why}
          label="Send it to your agent"
          onPress={() => void send()}
          {...tip("Enter sends it; “! ” first makes it a must-fix")}
        >
          <Plane />
        </SendButton>
      </div>
      <Images
        list={draft.images}
        coming={coming}
        onDrop={(x) =>
          change({ images: now.current.images.filter((i) => i !== x) })
        }
      />
      {why && (
        <p class="notewhy" role="alert">
          {why}
        </p>
      )}
    </div>
  );
}

import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Check, Message, X } from "../../shared/icons";
import { still } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { askAgent, notes, route, toast } from "../../store";
import type { Anchor, NoteKind } from "../../types";

/** Where a button that sends stands: on its way, there, open since, pressed again while open, or not saved. */
export type Sends = "rest" | "sending" | "sent" | "asked" | "again" | "failed";

const SAYS: Partial<Record<Sends, string>> = {
  sending: "Sending",
  sent: "Sent",
  asked: "Asked",
  again: "Already asked",
  failed: "Not saved, try again",
};

export const Plane = ({ size = 15 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M20.5 3.5 3.5 10.2l6.8 3.5 3.5 6.8zM20.5 3.5 10.3 13.7" />
  </svg>
);

/**
 * What a button that sends shows, in place, as a shop's Place order does: a paper plane crosses it, taking its words along and leaving
 * it filled, then a check draws itself; what it says is on `children` at rest. Its width eases with its words.
 */
export function SendButton({
  state,
  cls = "btn small",
  why,
  label,
  onPress,
  children,
  ...its
}: {
  state: Sends;
  cls?: string;
  /** Why it wasn't saved. */
  why?: string;
  label?: string;
  onPress: () => void;
  children: ComponentChildren;
} & ReturnType<typeof tip>) {
  const el = useRef<HTMLButtonElement>(null);
  const wide = useRef(0);
  const run = useRef<Animation>(undefined);
  useLayoutEffect(() => {
    const it = el.current!;
    // From where it stands: a save is faster than the ease
    const from =
      run.current?.playState === "running" ? it.offsetWidth : wide.current;
    run.current?.cancel();
    const to = it.offsetWidth;
    wide.current = to;
    if (from && from !== to && !still()) {
      // oxlint-disable-next-line react-doctor/no-layout-property-animation -- one button, a quarter of a second after a press: scaled, its words would stretch
      run.current = it.animate([{ width: `${from}px` }, { width: `${to}px` }], {
        duration: 250,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
    }
  }, [state]);
  const says = SAYS[state];
  const goes = state === "sending" || state === "sent";
  return (
    <button
      ref={el}
      type="button"
      class={`snd ${cls}`}
      data-send={state}
      aria-label={says ? undefined : label}
      onClick={onPress}
      {...its}
      {...(state === "failed" && why && tip(why))}
    >
      {(goes || !says) && (
        <span class="snd-w" key="rest" aria-hidden={goes}>
          {children}
        </span>
      )}
      <span class="snd-fly" key="fly" aria-hidden="true">
        <Plane />
      </span>
      <span class="snd-says" key="says" role="status">
        {says && (
          <span class="snd-w" key={state}>
            {state === "failed" ? <X size={12} /> : <Check size={13} />}
            {says}
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * A button that asks your agent something: one press leaves the ask in the review session, whose window stays shut, and the button says
 * how it went (SendButton). While that ask is open on this change it says so, and pressed again sends nothing twice.
 */
export function AskButton({
  ask,
  at,
  kind,
  says,
  icon = <Message size={13} />,
  cls,
  children,
}: {
  ask: string;
  at?: Anchor;
  kind?: NoteKind;
  /** What it asks for, in its tooltip. */
  says?: string;
  icon?: ComponentChildren;
  cls?: string;
  children: ComponentChildren;
}) {
  const [state, setState] = useState<Sends>("rest");
  const [why, setWhy] = useState("");
  const { entry } = route.value;
  const open = notes.value.some(
    (n) => n.entry === entry && !n.resolved && n.text === ask
  );
  // What it says in passing gives way to where the ask stands
  useEffect(() => {
    if (state !== "sent" && state !== "again") {
      return;
    }
    const t = setTimeout(() => setState("rest"), 2000);
    return () => clearTimeout(t);
  }, [state]);
  // Its page left meanwhile, only the app can say it wasn't saved
  const here = useRef(true);
  useEffect(() => () => void (here.current = false), []);
  const press = async () => {
    if (state === "sending" || state === "sent") {
      return;
    }
    if (open) {
      return setState("again");
    }
    setState("sending");
    try {
      await askAgent(ask, at, kind);
      setState("sent");
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e);
      if (!here.current) {
        return toast(`Your ask wasn't saved: ${said}`);
      }
      setWhy(said);
      setState("failed");
    }
  };
  const shows = state === "rest" && open ? "asked" : state;
  return (
    <SendButton
      state={shows}
      cls={cls}
      why={why}
      onPress={() => void press()}
      {...tip(
        open
          ? "Your agent has it, in the review session"
          : (says ?? "Asks your agent, in the review session")
      )}
    >
      {icon} {children}
    </SendButton>
  );
}

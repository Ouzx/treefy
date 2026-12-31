import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { Arrow, Branch, ChevronRight, Link } from "../../shared/icons";
import { NoPrYet, PrRefs } from "../../shared/PrMark";
import { prsHere } from "../../shared/prs";
import { plural } from "../../shared/util";
import { go, project } from "../../store";
import type { About, Entry } from "../../types";
import { goLink, needLink } from "../settings/LinkedRepos";
import { lightAt } from "./light";
import { inWords, tell, telling, tint, untell } from "./Shares";
import { wave, waves } from "./wave";

/** How many of the days saw a commit for there to be a wave: with fewer it's a step at its end. */
const ACTIVE = 6;

/** A day of the wave, as the pointer on it reads it. */
const dayOf = (to: string, back: number) =>
  new Date(Date.parse(to) - back * 86_400_000).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/**
 * The project's name over what its base saw in 90 days, a wave of its commits, and on its row the change to review next: its PR's number
 * and branch, else its name. The grid behind lights up around the pointer, and the wave says the day under it. A workspace's wave is
 * every repo's, a line and a color each, and says what each saw that day (ADR-171).
 */
export function Hero({ lead, about }: { lead?: Entry; about?: About }) {
  const p = project.value!;
  const prs = lead && prsHere().get(lead.id);
  const pulse =
    (about?.pulse?.days.filter(Boolean).length ?? 0) >= ACTIVE
      ? about?.pulse
      : undefined;
  const repos = about?.repos;
  const path = useMemo(() => pulse && wave(pulse.days), [pulse]);
  const bands = useMemo(
    () => pulse && repos && waves(repos.map((r) => r.days)),
    [pulse, repos]
  );
  const [day, setDay] = useState<number>();
  const last = (pulse?.days.length ?? 1) - 1;
  const box = useRef<HTMLElement>(null);
  const waveBox = useRef<HTMLDivElement>(null);
  // The repos as the wave has them, the busiest of its days first, whichever day is under the pointer: no row changes place along it
  const sharesOn = (d: number) =>
    (bands ?? []).flatMap(({ at }) => {
      const { repo, days } = repos![at]!;
      return days[d] ? [{ repo, n: days[d] }] : [];
    });
  const said = (d: number) => dayOf(pulse!.to, last - d);
  /** Says a day, or none: in the popover a workspace's repos are told in, else in the pill by its line. */
  const say = (d?: number) => {
    if (d !== day) {
      setDay(d);
    } else if (d === undefined || telling()) {
      return;
    }
    if (!bands) {
      return;
    }
    if (d === undefined) {
      untell();
      return;
    }
    tell(
      {
        name: said(d),
        all: plural(pulse!.days[d]!, "commit"),
        shares: sharesOn(d),
      },
      // Under the whole of the name's part, so neither the wave nor the words over it are covered
      () => {
        const r = waveBox.current!.getBoundingClientRect();
        const hero = box.current!.getBoundingClientRect();
        return new DOMRect(r.x + (r.width * d) / last, hero.y, 0, hero.height);
      },
      true
    );
  };
  // A press anywhere takes the day away, as it does the popover; one on the wave says its own right after
  useEffect(() => {
    const off = () => setDay(undefined);
    addEventListener("pointerdown", off, true);
    return () => removeEventListener("pointerdown", off, true);
  }, []);
  /** The day at a place on the wave alone, not on the words above it. */
  const dayAt = ({ x, y }: { x: number; y: number }) =>
    pulse && y > 1 - 0.42 ? Math.round(x * last) : undefined;
  return (
    <section
      ref={box}
      class="hero"
      onPointerMove={(e) => {
        const at = lightAt(e.currentTarget, e);
        if (e.pointerType !== "touch") {
          say(dayAt(at));
        }
      }}
      onPointerLeave={(e) => e.pointerType !== "touch" && say(undefined)}
      // A finger has no rest: the day it taps, till it taps elsewhere
      onClick={(e) => say(dayAt(lightAt(e.currentTarget, e)))}
    >
      {pulse && about && (
        <div
          ref={waveBox}
          class="hero-wave"
          role="slider"
          tabIndex={0}
          aria-label={`${plural(
            pulse.days.reduce((a, b) => a + b, 0),
            "commit"
          )} ${repos ? `in ${plural(repos.length, "repo")}` : `on ${about.base}`} in 90 days`}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={day ?? last}
          aria-valuetext={`${said(day ?? last)}: ${plural(pulse.days[day ?? last]!, "commit")}${bands ? `. ${inWords(sharesOn(day ?? last))}` : ""}`}
          onFocus={(e) =>
            e.currentTarget.matches(":focus-visible") && say(last)
          }
          onBlur={() => say(undefined)}
          onKeyDown={(e) => {
            const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (by && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
              e.preventDefault();
              e.stopPropagation();
              say(Math.max(0, Math.min(last, (day ?? last) + by)));
            }
          }}
        >
          <svg viewBox={`0 0 ${last} 100`} preserveAspectRatio="none">
            {bands ? (
              <>
                <path class="hw-line hw-none" d={path} />
                {bands.map((b) => (
                  <g key={b.at} style={tint(repos![b.at]!.repo)}>
                    <path class="hw-fill hw-repo" d={b.fill} />
                    <path class="hw-line hw-repo" d={b.line} />
                  </g>
                ))}
              </>
            ) : (
              <>
                <path class="hw-fill" d={`${path}V100H0Z`} />
                <path class="hw-line" d={path} />
              </>
            )}
          </svg>
          {day !== undefined && (
            <span
              class={`hw-day ${bands ? "hw-glide" : day > last / 2 ? "left" : ""}`}
              style={{ "--at": day / last }}
            >
              {bands ? (
                bands.map(
                  (b) =>
                    repos![b.at]!.days[day]! > 0 && (
                      <i
                        key={b.at}
                        class="hw-dot"
                        style={{
                          ...tint(repos![b.at]!.repo),
                          "--y": `${b.ys[day]}%`,
                        }}
                      />
                    )
                )
              ) : (
                <span class="num">
                  {plural(pulse.days[day]!, "commit")}
                  <span class="faint"> {said(day)}</span>
                </span>
              )}
            </span>
          )}
        </div>
      )}
      <div class="hero-in">
        <div class="hero-top">
          <h1>{p.name}</h1>
          {lead && (
            <button
              type="button"
              class="btn primary hero-go"
              onClick={() => go({ view: "review", entry: lead.id })}
            >
              {/* The PR's icon outside what ends in an ellipsis: in it, Chromium leaves it undrawn once the window is resized */}
              {prs && (
                <>
                  Review <PrRefs prs={prs} />
                  <NoPrYet entry={lead.id} />{" "}
                </>
              )}
              <span class="hero-lead">
                {prs ? prs[0]!.head : `Review ${lead.label}`}
              </span>
              <Arrow size={15} />
            </button>
          )}
        </div>
        <div class="hero-sub">
          <span class="mono">
            <Branch size={15} />
            {p.head.branch ?? "detached"}
            <span class="faint">{p.head.rev.slice(0, 7)}</span>
          </span>
          {p.head.dirty && <span class="hero-dirty">uncommitted changes</span>}
          {/* The repos its docs link into that aren't linked: their number, a press from Settings' list */}
          {needLink.value.length > 0 && (
            <button
              type="button"
              class="lk-ov"
              onClick={() => goLink()}
              title="Link them in Settings › Linked repos, so their links open"
            >
              <Link size={15} />
              {plural(needLink.value.length, "repo")} to link
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

import { useMemo, useState } from "preact/hooks";

import { Arrow, Branch, ChevronRight, Link } from "../../shared/icons";
import { PrRefs } from "../../shared/PrMark";
import { prsHere } from "../../shared/prs";
import { plural } from "../../shared/util";
import { go, project } from "../../store";
import type { About, Entry } from "../../types";
import { goLink, needLink } from "../settings/LinkedRepos";
import { lightAt } from "./light";
import { wave } from "./wave";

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
 * and branch, else its name. The grid behind lights up around the pointer, and the wave says the day under it.
 */
export function Hero({ lead, about }: { lead?: Entry; about?: About }) {
  const p = project.value!;
  const prs = lead && prsHere().get(lead.id);
  const pulse =
    (about?.pulse?.days.filter(Boolean).length ?? 0) >= ACTIVE
      ? about?.pulse
      : undefined;
  const path = useMemo(() => pulse && wave(pulse.days), [pulse]);
  const [day, setDay] = useState<number>();
  const last = (pulse?.days.length ?? 1) - 1;
  return (
    <section
      class="hero"
      onPointerMove={(e) => {
        const at = lightAt(e.currentTarget, e);
        // Over the wave alone, not over the words above it
        const on = pulse && at.y > 1 - 0.42 && e.pointerType !== "touch";
        setDay(on ? Math.round(at.x * last) : undefined);
      }}
      onPointerLeave={() => setDay(undefined)}
    >
      {pulse && about && (
        <div
          class="hero-wave"
          role="img"
          aria-label={`${plural(
            pulse.days.reduce((a, b) => a + b, 0),
            "commit"
          )} on ${about.base} in 90 days`}
        >
          <svg viewBox={`0 0 ${last} 100`} preserveAspectRatio="none">
            <path class="hw-fill" d={`${path}V100H0Z`} />
            <path class="hw-line" d={path} />
          </svg>
          {day !== undefined && (
            <span
              class={`hw-day ${day > last / 2 ? "left" : ""}`}
              style={{ "--at": day / last }}
            >
              <span class="num">
                {plural(pulse.days[day]!, "commit")}
                <span class="faint"> {dayOf(pulse.to, last - day)}</span>
              </span>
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
                  Review <PrRefs prs={prs} />{" "}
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

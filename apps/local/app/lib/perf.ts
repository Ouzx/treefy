/** A move in the app: what it showed, and its time in ms from its input to the paint once the page settled on it; cut, when it ended unsettled. */
export type Move = { what: string; ms: number; cut?: boolean };

/** A move still going after this long ends there. */
const LONGEST = 5000;

/**
 * Times moves, one at a time. A move starts at its input; each frame then asks whether the app read or redrew since the last one,
 * and the move ends at the first of two frames in a row with neither, whose paint showed all it did. The next move cuts an open
 * one short, and one still going after five seconds ends there.
 */
export function moves(done: (m: Move) => void) {
  let open:
    | { what: string; at: number; quiet: number; since: number }
    | undefined;
  let reads = 0;
  let stirred = false;
  const end = (m: Move) => {
    open = undefined;
    done(m);
  };
  return {
    start(what: string, at: number) {
      if (open) {
        end({ what: open.what, ms: at - open.at, cut: true });
      }
      open = { what, at, quiet: 0, since: at };
      stirred = false;
    },
    /** A read starts, 1, or ends, -1. */
    read(n: 1 | -1) {
      reads += n;
      stirred = true;
    },
    /** The page changed what it shows. */
    redraw() {
      stirred = true;
    },
    /** A frame starts. */
    frame(now: number) {
      if (!open) {
        return;
      }
      if (reads > 0 || stirred) {
        open.quiet = 0;
        stirred = false;
      } else if (++open.quiet === 1) {
        open.since = now;
      } else {
        return end({ what: open.what, ms: open.since - open.at });
      }
      if (now - open.at > LONGEST) {
        end({ what: open.what, ms: now - open.at, cut: true });
      }
    },
  };
}

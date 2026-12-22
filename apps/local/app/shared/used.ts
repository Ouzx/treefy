import { useEffect, useRef } from "preact/hooks";

import type { Used } from "../types";

// What the app tells its recorder (modules/record/recorder.ts), which hears nothing while it's off

let hears: ((e: Used) => void) | undefined;
export const hearUsed = (to?: (e: Used) => void) => (hears = to);
/** Tells the recorder something done, if it's on. */
export const used = (e: Used) => hears?.(e);

/** A search tells how it ended, once: as something it found is picked, by its place among them, else as it closes. */
export function useSearched(
  where: string,
  now: { chars: number; found: number }
) {
  const last = useRef({ where, ...now });
  last.current = { where, ...now };
  const told = useRef(false);
  const tell = (rank?: number) => {
    if (!told.current) {
      told.current = true;
      used({
        t: "search",
        ...last.current,
        picked: rank !== undefined,
        ...(rank !== undefined && { rank }),
      });
    }
  };
  useEffect(() => () => tell(), []);
  return tell;
}

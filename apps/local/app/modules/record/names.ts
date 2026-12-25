import type { Anchor, NotedOn } from "../../types";

// What the recorder may say of what you did (ADR-138): names from the app's own code, and times; never words, code, paths or names

/**
 * The id a change, a node or a file has in the record: the same each day, so one review reads over several, and nothing without the
 * secret kept beside the file (modules/record/record.ts#recorded).
 */
export async function idOf(secret: string, ...what: string[]) {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sum = await crypto.subtle.sign(
    "HMAC",
    key,
    bytes(JSON.stringify(what))
  );
  return [...new Uint8Array(sum, 0, 12)]
    .map((b) => (b % 36).toString(36))
    .join("");
}

/** The kind of place a note is on. */
export const notedOn = (a?: Anchor): NotedOn =>
  a?.text ??
  (a?.node
    ? "node"
    : a?.file
      ? a.lines || a.symbol
        ? "lines"
        : "file"
      : a?.doc
        ? "doc"
        : a?.pr
          ? "pr"
          : a?.quote
            ? "words"
            : "none");

/** An element as its name is read from: its tag, the keys its tooltip names (shared/Tip.tsx#tip), its classes. */
export interface Named {
  tag: string;
  keys?: string;
  classes: readonly string[];
}

/** Classes that say how a control looks or stands, not which it is. */
const GENERAL = new Set(
  "btn small ghost primary square vivid sm iconbtn roomy linkish chip cm input on off open shut sel done todo part press grow num mono faint muted plus minus add del wrap agt has both kb".split(
    " "
  )
);
const own = ({ classes }: Named) =>
  classes.find((c) => /^[a-z][\w-]{1,30}$/.test(c) && !GENERAL.has(c));

/** A control's name, from it and the elements around it, its own first: the first action of its keys, else its class, else the part it's in and what it is. */
export function nameOf(chain: readonly Named[]) {
  const [it, ...around] = chain;
  const key = it?.keys?.split(",")[0];
  if (!it || key) {
    return key;
  }
  const name = own(it);
  if (name) {
    return name;
  }
  const what = it.classes.find((c) => GENERAL.has(c)) ?? it.tag;
  const part = around.map(own).find(Boolean);
  return part ? `${part}>${what}` : what;
}

/** How long nothing may come from you before you're away, in ms. */
export const IDLE = 60_000;

/** The time spent on a page, by the signs of you: a stretch between two of them longer than IDLE isn't counted. */
export class Spent {
  private sum = 0;
  private last: number;
  constructor(now: number) {
    this.last = now;
  }
  saw(now: number) {
    const gap = now - this.last;
    this.sum += gap <= IDLE ? gap : 0;
    this.last = now;
  }
  /** Counted from now: the window was hidden. */
  back(now: number) {
    this.last = now;
  }
  /** The time since the last take. */
  take(now: number) {
    this.saw(now);
    const { sum } = this;
    this.sum = 0;
    return Math.round(sum);
  }
}

/**
 * What was thrown, by its kind and where in the built page: the first of its stack's places in it. None where nothing was: the browser
 * tells a page's own errors and its notices by one event, and a notice, as that a resize was told a frame late ("ResizeObserver loop
 * completed with undelivered notifications", after a check folds a card), brings no error.
 */
export function thrown(why: unknown) {
  if (why === undefined || why === null) {
    return undefined;
  }
  const { name, stack } =
    why instanceof Error ? why : { name: "Error", stack: undefined };
  // As the server serves them, beside the page, or from a folder of their own
  const place =
    /https?:\/\/[^/\s]+\/(?:[\w-]+\/)*([\w-]+(?:\.[\w-]+)*\.js:\d+:\d+)/.exec(
      stack ?? ""
    )?.[1];
  return {
    name: /^[A-Z][A-Za-z]{0,40}$/.test(name) ? name : "Error",
    ...(place && { place }),
  };
}

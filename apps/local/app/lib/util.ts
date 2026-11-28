/** A subsequence match of `q` in `s`, case-insensitive: a score (higher is better) and the matched places; null when it doesn't match. */
export function fuzzy(
  q: string,
  s: string
): { score: number; hits: number[] } | null {
  if (!q) {
    return { score: 0, hits: [] };
  }
  const a = q.toLowerCase();
  const b = s.toLowerCase();
  const whole = b.indexOf(a);
  if (whole !== -1) {
    return {
      score:
        1000 -
        whole * 2 -
        (b.length - a.length) * 0.1 +
        (whole === 0 || /[\s/._-]/.test(b[whole - 1]!) ? 200 : 0),
      hits: [...a].map((_, i) => whole + i),
    };
  }
  const hits: number[] = [];
  let score = 0;
  let j = 0;
  for (let i = 0; i < b.length && j < a.length; i++) {
    if (b[i] !== a[j]) {
      continue;
    }
    const start = i === 0 || /[\s/._-]/.test(b[i - 1]!);
    score += start ? 12 : hits.length && hits.at(-1) === i - 1 ? 8 : 1;
    hits.push(i);
    j++;
  }
  return j === a.length ? { score: score - b.length * 0.05, hits } : null;
}

/** "just now", "5m ago", "3h ago", "2d ago", then a date. */
export function ago(iso?: string) {
  if (!iso) {
    return "";
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) {
    return "";
  }
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) {
    return "just now";
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)}m ago`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3600)}h ago`;
  }
  if (s < 86_400 * 14) {
    return `${Math.floor(s / 86_400)}d ago`;
  }
  return new Date(t).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: s > 86_400 * 300 ? "numeric" : undefined,
  });
}

/** A path split for display: its folder (with the slash) and its name. */
export const splitPath = (p: string) => {
  const i = p.lastIndexOf("/");
  return {
    dir: i === -1 ? "" : p.slice(0, i + 1),
    name: i === -1 ? p : p.slice(i + 1),
  };
};

/** A value kept in this browser, read and written safely: private windows and blocked storage just forget. */
export const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};

/** A colour for a name, stable across renders, from a small palette of hues. */
export function hue(name: string) {
  let h = 0;
  for (const c of name) {
    h = (h * 31 + c.charCodeAt(0)) >>> 0;
  }
  // One lightness for every hue, so its white initial reads at 4.5:1 or more on any of them
  return `oklch(53% 0.14 ${h % 360})`;
}

/** Copies text; resolves whether the clipboard took it. */
/**
 * How much the app is zoomed (the Size setting, CSS zoom on the page): pointer positions and bounding boxes are in screen pixels,
 * while a length the app sets is in its own, so a place taken from the pointer is divided by it.
 */
export const zoomOf = () =>
  Number(getComputedStyle(document.documentElement).zoom) || 1;

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export const plural = (n: number, word: string, many = `${word}s`) =>
  `${n} ${n === 1 ? word : many}`;

/** The code sizes the settings offer, whole pixels as the type scale's are. */
export const CODE_SIZES = [12, 13, 14, 15];
/** A code size kept from before, on the scale: a half pixel reads as the whole one above it, a size out of range as its nearer end. */
export const codeSize = (px: number) =>
  Math.min(Math.max(Math.round(px), CODE_SIZES[0]!), CODE_SIZES.at(-1)!);

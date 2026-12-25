/** How long, in hours and minutes, no seconds: 24m, 1h 05m. */
export function long(ms: number) {
  const min = Math.floor(ms / 60_000);
  return min < 60
    ? `${min}m`
    : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

/** A day as the server names it, 2026-12-25, and as a date here. */
export const dayAt = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
export const dateOf = (day: string) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

const FORMS = {
  weekday: { weekday: "short" },
  short: { day: "numeric", month: "short" },
  long: { day: "numeric", month: "long" },
  whole: { day: "numeric", month: "long", year: "numeric" },
} as const;
/** Each made as it's first asked for: that takes a millisecond, and every command of the CLI reads this file as it starts. */
const made = new Map<keyof typeof FORMS, Intl.DateTimeFormat>();
/** A day in words. */
export const said = (day: string, as: keyof typeof FORMS) => {
  const form = made.get(as) ?? new Intl.DateTimeFormat("en", FORMS[as]);
  made.set(as, form);
  return form.format(dateOf(day));
};

/** The seven days of the week a day is in, `back` weeks before it, from its Monday. */
export function weekOf(now: Date, back = 0) {
  const monday = now.getDate() - ((now.getDay() + 6) % 7) - back * 7;
  return Array.from({ length: 7 }, (_, i) =>
    dayAt(new Date(now.getFullYear(), now.getMonth(), monday + i))
  );
}

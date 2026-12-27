import { signal } from "@preact/signals";

/** Whether a media query holds, kept as it changes; never where there's no window to ask. */
export function media(query: string) {
  const m = typeof matchMedia === "function" ? matchMedia(query) : undefined;
  const is = signal(!!m?.matches);
  m?.addEventListener?.("change", (e) => (is.value = e.matches));
  return is;
}

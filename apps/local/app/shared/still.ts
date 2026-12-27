import { computed, signal } from "@preact/signals";

import { media } from "./media";

/** Reduce motion as the settings have it, which the store tells (store.ts). */
export const asked = signal(false);
/** Whether the system asks every app for less motion. */
export const systemStill = media("(prefers-reduced-motion: reduce)");
const on = computed(() => asked.value || systemStill.value);

/**
 * Whether nothing in the app moves, by its own setting or the system's (ADR-170). The one place that's known: the store puts it on the
 * root as `still`, which the styles read (still.css), and what moves by code asks here, as it starts; a move is a cut then.
 */
export const still = () => on.value;

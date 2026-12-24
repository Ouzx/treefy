let ctx: AudioContext | undefined;
let sleep: ReturnType<typeof setTimeout> | undefined;

/** How long the sound's way out stays awake after the last press. */
const AWAKE = 60_000;

/**
 * Wakes the sound's way out as a press starts, so the chime its click brings rings on the click. Left silent, the browser hands the
 * audio to a stand-in and the system puts the device to sleep, and the first sound after waits for them both to wake. So while you work
 * it plays a level far under hearing, and a minute after the last press it lets the device sleep; the next press wakes it again.
 */
export function wake() {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const keep = ctx.createConstantSource();
      keep.offset.value = 1e-5;
      keep.connect(ctx.destination);
      keep.start();
    } else if (ctx.state === "suspended") {
      void ctx.resume();
    }
    clearTimeout(sleep);
    sleep = setTimeout(() => void ctx?.suspend(), AWAKE);
  } catch {}
}

// A struck sound's partials, as [multiple of the note, loudness, how long it rings]: glass rings long and inharmonic; wood, like a
// marimba bar, has a fourth-octave partial that dies fast, so it knocks
const GLASS = [
  [1, 1, 1],
  [2.756, 0.16, 0.42],
  [5.404, 0.05, 0.22],
] as const;
const WOOD = [
  [1, 1, 0.55],
  [3.932, 0.3, 0.16],
  [9.538, 0.06, 0.05],
] as const;

/** Per kind: the partials, the notes in Hz, the gap between notes and how long each rings, in seconds. */
const SOUNDS = {
  code: { partials: GLASS, notes: [1318.51, 1975.53], gap: 0.075, dur: 1.1 },
  tree: { partials: WOOD, notes: [587.33, 880], gap: 0.09, dur: 1.1 },
  flow: {
    partials: GLASS,
    notes: [1046.5, 1318.51, 1567.98, 2093],
    gap: 0.085,
    dur: 1.1,
  },
  all: {
    partials: GLASS,
    notes: [783.99, 1046.5, 1318.51, 1567.98, 2093, 2637.02],
    gap: 0.085,
    dur: 1.8,
  },
  // Unchecked: a check's bell turned round, falling and soft, as a thing put back; everything unchecked goes on down
  undo: { partials: WOOD, notes: [880, 587.33], gap: 0.09, dur: 0.7 },
  undoAll: {
    partials: WOOD,
    notes: [1174.66, 880, 698.46, 587.33, 440],
    gap: 0.075,
    dur: 1,
  },
  // Your turn: a doorbell's two notes, falling
  turn: { partials: GLASS, notes: [1318.51, 1046.5], gap: 0.16, dur: 1.4 },
};

/**
 * A chime, made on the spot: a code change checked rings a glass bell, a node or a flow knocks on wood, a flow reviewed is a rising
 * chord, the whole change a longer one; unchecked, wood knocks downward, all of it further down. Browsers start audio only after a press, which a check always is; anything that fails stays quiet.
 */
export function chime(kind: keyof typeof SOUNDS, volume = 0.6) {
  try {
    wake();
    const a = ctx!;
    const t0 = a.currentTime + 0.02;
    const out = a.createGain();
    out.gain.value = Math.max(0, Math.min(1, volume)) * 0.22;
    out.connect(a.destination);
    const { partials, notes, gap, dur } = SOUNDS[kind];
    const strike = (f: number, at: number, g: number) => {
      for (const [mult, amp, len] of partials) {
        const o = a.createOscillator();
        const e = a.createGain();
        o.type = "sine";
        o.frequency.value = f * mult;
        e.gain.setValueAtTime(0.0001, t0 + at);
        e.gain.exponentialRampToValueAtTime(g * amp, t0 + at + 0.006);
        e.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur * len);
        o.connect(e).connect(out);
        o.start(t0 + at);
        o.stop(t0 + at + dur * len + 0.05);
      }
    };
    notes.forEach((f, i) =>
      strike(f, i * gap, partials === WOOD ? (i ? 0.8 : 0.95) : i ? 0.55 : 0.7)
    );
  } catch {}
}

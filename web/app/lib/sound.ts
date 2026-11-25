let ctx: AudioContext | undefined

/**
 * A soft bell, made on the spot: a check is two notes, a flow reviewed is a rising chord, the whole change is a longer one.
 * Browsers start audio only after a press, which a check always is; anything that fails stays quiet.
 */
export function chime(kind: 'check' | 'flow' | 'all', volume = 0.6) {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const a = ctx
    const t0 = a.currentTime + 0.02
    const out = a.createGain()
    out.gain.value = Math.max(0, Math.min(1, volume)) * 0.22
    out.connect(a.destination)
    // A bell's first partials: the note, and two quieter, shorter, inharmonic ones that make it ring like glass
    const bell = (f: number, at: number, dur: number, g: number) => {
      for (const [mult, amp, len] of [
        [1, 1, 1],
        [2.756, 0.16, 0.42],
        [5.404, 0.05, 0.22],
      ] as const) {
        const o = a.createOscillator()
        const e = a.createGain()
        o.type = 'sine'
        o.frequency.value = f * mult
        e.gain.setValueAtTime(0.0001, t0 + at)
        e.gain.exponentialRampToValueAtTime(g * amp, t0 + at + 0.008)
        e.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur * len)
        o.connect(e).connect(out)
        o.start(t0 + at)
        o.stop(t0 + at + dur * len + 0.05)
      }
    }
    const notes = kind === 'check' ? [1318.51, 1975.53] : kind === 'flow' ? [1046.5, 1318.51, 1567.98, 2093] : [783.99, 1046.5, 1318.51, 1567.98, 2093, 2637.02]
    notes.forEach((f, i) => bell(f, i * (kind === 'check' ? 0.075 : 0.085), kind === 'all' ? 1.8 : 1.1, i ? 0.55 : 0.7))
  } catch {}
}

//! The review's sounds, made on the spot as the web app makes them (apps/local/app/lib/sound.ts): each a few sine partials struck and
//! left to ring, their envelopes WebAudio's exponential ramps, played through the system's default output (cpal) on a thread of their
//! own, so a check never waits on the audio device. Anything that fails stays quiet.

use std::f32::consts::TAU;

/// What rings: a code change checked, a node or a flow knocked on wood, a flow reviewed, the whole change, your turn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Code,
    Tree,
    Flow,
    All,
    Turn,
}

// A struck sound's partials, as [multiple of the note, loudness, how long it rings]: glass rings long and inharmonic; wood, like a
// marimba bar, has a fourth-octave partial that dies fast, so it knocks
const GLASS: [[f32; 3]; 3] = [[1., 1., 1.], [2.756, 0.16, 0.42], [5.404, 0.05, 0.22]];
const WOOD: [[f32; 3]; 3] = [[1., 1., 0.55], [3.932, 0.3, 0.16], [9.538, 0.06, 0.05]];

/// Per kind: the partials, the notes in Hz, the gap between notes and how long each rings, in seconds.
struct Sound {
    partials: &'static [[f32; 3]; 3],
    notes: &'static [f32],
    gap: f32,
    dur: f32,
}

fn sound(kind: Kind) -> Sound {
    match kind {
        Kind::Code => Sound {
            partials: &GLASS,
            notes: &[1318.51, 1975.53],
            gap: 0.075,
            dur: 1.1,
        },
        Kind::Tree => Sound {
            partials: &WOOD,
            notes: &[587.33, 880.],
            gap: 0.09,
            dur: 1.1,
        },
        Kind::Flow => Sound {
            partials: &GLASS,
            notes: &[1046.5, 1318.51, 1567.98, 2093.],
            gap: 0.085,
            dur: 1.1,
        },
        Kind::All => Sound {
            partials: &GLASS,
            notes: &[783.99, 1046.5, 1318.51, 1567.98, 2093., 2637.02],
            gap: 0.085,
            dur: 1.8,
        },
        // Your turn: a doorbell's two notes, falling
        Kind::Turn => Sound {
            partials: &GLASS,
            notes: &[1318.51, 1046.5],
            gap: 0.16,
            dur: 1.4,
        },
    }
}

/// WebAudio's exponential ramp from `a` at `t0` to `b` at `t1`, at `t`.
fn ramp(a: f32, b: f32, t0: f32, t1: f32, t: f32) -> f32 {
    a * (b / a).powf(((t - t0) / (t1 - t0)).clamp(0., 1.))
}

/// The chime's samples at a rate, mono: each note struck a gap after the last, each partial rising from silence in 6 ms to its
/// loudness and dying away over its share of the ring, all through one gain of the volume (0 to 1) times 0.22.
pub fn samples(kind: Kind, volume: f32, rate: u32) -> Vec<f32> {
    let s = sound(kind);
    let rate_f = rate as f32;
    let out_gain = volume.clamp(0., 1.) * 0.22;
    // WebAudio starts it 20 ms out, so the first note isn't cut
    let t0 = 0.02;
    let end = t0 + (s.notes.len() - 1) as f32 * s.gap + s.dur + 0.05;
    let mut buf = vec![0f32; (end * rate_f).ceil() as usize];
    for (i, &f) in s.notes.iter().enumerate() {
        let at = t0 + i as f32 * s.gap;
        let g = match (kind, i) {
            (Kind::Tree, 0) => 0.95,
            (Kind::Tree, _) => 0.8,
            (_, 0) => 0.7,
            _ => 0.55,
        };
        for &[mult, amp, len] in s.partials {
            let (peak, stop) = (at + 0.006, at + s.dur * len);
            let first = (at * rate_f) as usize;
            let last = (((stop + 0.05) * rate_f) as usize).min(buf.len());
            let w = TAU * f * mult / rate_f;
            for (n, x) in buf.iter_mut().enumerate().take(last).skip(first) {
                let t = n as f32 / rate_f;
                let env = if t < peak {
                    ramp(0.0001, g * amp, at, peak, t)
                } else if t < stop {
                    ramp(g * amp, 0.0001, peak, stop, t)
                } else {
                    0.0001
                };
                *x += env * ((n - first) as f32 * w).sin() * out_gain;
            }
        }
    }
    buf
}

/// Rings a chime on the default output, on a thread of its own; quiet when there's no device, or any step fails.
pub fn chime(kind: Kind, volume: f32) {
    std::thread::spawn(move || {
        if let Err(e) = play(kind, volume) {
            log::debug!("no chime: {e}");
        }
    });
}

fn play(kind: Kind, volume: f32) -> Result<(), String> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    let device = cpal::default_host().default_output_device().ok_or("no output device")?;
    let config = device.default_output_config().map_err(|e| e.to_string())?;
    let (rate, channels) = (config.sample_rate(), config.channels() as usize);
    let buf = samples(kind, volume, rate);
    let secs = buf.len() as f32 / rate as f32;
    let mut at = 0;
    let mut fill = move |out: &mut [f32]| {
        for frame in out.chunks_mut(channels) {
            let v = buf.get(at).copied().unwrap_or(0.);
            at += 1;
            frame.fill(v);
        }
    };
    let stream = match config.sample_format() {
        cpal::SampleFormat::F32 => device.build_output_stream(config.into(), move |d: &mut [f32], _| fill(d), |_| {}, None),
        cpal::SampleFormat::I16 => {
            let mut tmp = vec![];
            device.build_output_stream(
                config.into(),
                move |d: &mut [i16], _| {
                    tmp.resize(d.len(), 0.);
                    fill(&mut tmp);
                    for (o, v) in d.iter_mut().zip(&tmp) {
                        *o = (v.clamp(-1., 1.) * i16::MAX as f32) as i16;
                    }
                },
                |_| {},
                None,
            )
        }
        f => return Err(format!("sample format {f}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    std::thread::sleep(std::time::Duration::from_secs_f32(secs + 0.1));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_check_rings_two_glass_notes_that_die_away() {
        let s = samples(Kind::Code, 0.6, 48_000);
        // 20 ms out, a note a gap after the first, each ringing 1.1 s, and 50 ms more
        assert_eq!(s.len(), ((0.02 + 0.075 + 1.1 + 0.05) * 48_000f32).ceil() as usize);
        let peak = |a: f32, b: f32| {
            s[(a * 48_000.) as usize..(b * 48_000.) as usize]
                .iter()
                .fold(0f32, |m, x| m.max(x.abs()))
        };
        let early = peak(0.02, 0.2);
        // Under the volume's gain, loud at the strike and near silence at the end
        assert!(early > 0.05 && early <= 0.6 * 0.22 * (0.7 + 0.55) * 1.3, "{early}");
        assert!(peak(1.15, 1.2) < early / 50., "{}", peak(1.15, 1.2));
        // Silent before it starts
        assert!(peak(0., 0.019) < 1e-3);
    }

    #[test]
    fn the_whole_change_is_a_longer_rising_chord_and_volume_zero_is_silence() {
        assert!(samples(Kind::All, 0.6, 48_000).len() > samples(Kind::Flow, 0.6, 48_000).len());
        assert!(samples(Kind::Tree, 0., 48_000).iter().all(|x| *x == 0.));
    }
}

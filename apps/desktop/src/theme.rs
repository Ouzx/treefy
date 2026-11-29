//! The web app's tokens (apps/local/app/styles.css :root), light and the soft dark: one type scale in whole pixels, a 4px grid, one blue,
//! the diff's greens and reds, the review session's violet and blue, the atlas's seven line colours; Geist and Geist Mono (vendored from
//! the geist package, OFL-1.1, assets/fonts/OFL.txt); and one set of motion. Every size goes through `u`, so the app's size setting
//! (90–140%) scales all of it, as the web app's CSS zoom does.

use crate::settings::Settings;
use gpui::{App, Global, Hsla, Pixels, SpringConfig, Window, WindowAppearance, px, rgb, rgba};
use std::borrow::Cow;
use std::sync::atomic::{AtomicU32, Ordering};

pub const SANS: &str = "Geist";
pub const MONO: &str = "Geist Mono";

// Type: whole pixels, a step apart, nothing under 11px; body 14px
pub const XS: f32 = 11.;
pub const SM: f32 = 12.;
pub const MD: f32 = 13.;
pub const BASE: f32 = 14.;
pub const LG: f32 = 16.;
pub const XL: f32 = 20.;
pub const XXL: f32 = 26.;
pub const XXXL: f32 = 34.;

// Radii
pub const RADIUS_XS: f32 = 4.;
pub const RADIUS_S: f32 = 6.;
pub const RADIUS: f32 = 8.;
pub const RADIUS_L: f32 = 12.;
pub const RADIUS_XL: f32 = 16.;

/// The spring the web's motion samples (damping ratio 0.62, one 8% overshoot), settling in about 350ms: states and surfaces.
pub const SPRING: SpringConfig = SpringConfig::new(340., 22.9, 1.);
/// Hovers and presses: the same ratio, faster (150ms).
pub const SNAP: SpringConfig = SpringConfig::new(900., 37.2, 1.);
/// Without overshoot, for what slides (pills, folds): critically damped.
pub const GLIDE: SpringConfig = SpringConfig::new(400., 40., 1.);

static ZOOM: AtomicU32 = AtomicU32::new(0x3f80_0000); // 1.0

/// A length in the web app's CSS pixels at the app's size: every size the views use goes through here.
pub fn u(x: f32) -> Pixels {
    px(x * zoom())
}

pub fn zoom() -> f32 {
    f32::from_bits(ZOOM.load(Ordering::Relaxed))
}

/// The settings, as one global every view reads; `set` changes and keeps them.
pub struct Prefs(pub Settings);
impl Global for Prefs {}

pub fn prefs(cx: &App) -> &Settings {
    &cx.global::<Prefs>().0
}

/// Changes the settings, keeps them, applies the size, and redraws every window.
pub fn set(cx: &mut App, f: impl FnOnce(&mut Settings)) {
    let s = &mut cx.global_mut::<Prefs>().0;
    f(s);
    s.save();
    ZOOM.store(s.size.to_bits(), Ordering::Relaxed);
    cx.refresh_windows();
}

pub fn init(cx: &mut App, s: Settings) {
    ZOOM.store(s.size.to_bits(), Ordering::Relaxed);
    cx.set_global(Prefs(s));
    let fonts: Vec<Cow<'static, [u8]>> = vec![
        Cow::Borrowed(include_bytes!("../assets/fonts/Geist-Regular.ttf")),
        Cow::Borrowed(include_bytes!("../assets/fonts/Geist-Medium.ttf")),
        Cow::Borrowed(include_bytes!("../assets/fonts/Geist-SemiBold.ttf")),
        Cow::Borrowed(include_bytes!("../assets/fonts/Geist-Bold.ttf")),
        Cow::Borrowed(include_bytes!("../assets/fonts/GeistMono-Regular.ttf")),
        Cow::Borrowed(include_bytes!("../assets/fonts/GeistMono-Medium.ttf")),
        Cow::Borrowed(include_bytes!("../assets/fonts/GeistMono-SemiBold.ttf")),
    ];
    if let Err(e) = cx.text_system().add_fonts(fonts) {
        log::warn!("Geist not loaded: {e}");
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Theme {
    pub dark: bool,
    pub bg: Hsla,
    pub bg2: Hsla,
    pub surface: Hsla,
    pub hover: Hsla,
    pub active: Hsla,
    pub border: Hsla,
    pub border2: Hsla,
    pub fg: Hsla,
    pub fg2: Hsla,
    pub fg3: Hsla,
    pub grid: Hsla,
    pub accent: Hsla,
    pub accent_fill: Hsla,
    pub accent_soft: Hsla,
    pub accent_soft2: Hsla,
    pub green: Hsla,
    pub green_fill: Hsla,
    pub green_soft: Hsla,
    pub red: Hsla,
    pub red_fill: Hsla,
    pub red_soft: Hsla,
    pub amber: Hsla,
    pub amber_fill: Hsla,
    pub amber_soft: Hsla,
    pub purple: Hsla,
    pub purple_soft: Hsla,
    pub teal: Hsla,
    pub teal_fill: Hsla,
    pub teal_soft: Hsla,
    pub add_bg: Hsla,
    pub add_strong: Hsla,
    pub del_bg: Hsla,
    pub del_strong: Hsla,
    pub add_word: Hsla,
    pub del_word: Hsla,
    pub scrim: Hsla,
    /// The shadows' colours: a hairline's, a raised card's, an overlay's
    pub shadow1: Hsla,
    pub shadow2: Hsla,
    pub shadow3: Hsla,
    /// The review session's violet and blue, the two ends of its gradient
    pub session_a: Hsla,
    pub session_b: Hsla,
    /// The atlas's seven line colours, in an order whose neighbours stay apart, none red
    pub lines: [Hsla; 7],
}

fn c(hex: u32) -> Hsla {
    rgb(hex).into()
}
fn a(hex: u32) -> Hsla {
    rgba(hex).into()
}

pub fn light() -> Theme {
    Theme {
        dark: false,
        bg: c(0xffffff),
        bg2: c(0xf6f6f8),
        surface: c(0xffffff),
        hover: c(0xf0f0f3),
        active: c(0xe6e6eb),
        border: c(0xd8d8df),
        border2: c(0xb3b3bd),
        fg: c(0x16161a),
        fg2: c(0x4b4b55),
        fg3: c(0x686873),
        grid: a(0x0000000d),
        accent: c(0x005fcc),
        accent_fill: c(0x0068e0),
        accent_soft: a(0x0068e014),
        accent_soft2: a(0x0068e029),
        green: c(0x16722f),
        green_fill: c(0x1a7f37),
        green_soft: a(0x1a7f371a),
        red: c(0xc21f2a),
        red_fill: c(0xcf222e),
        red_soft: a(0xcf222e17),
        amber: c(0x875000),
        amber_fill: c(0xf5a623),
        amber_soft: a(0xf5a62324),
        purple: c(0x7a2fc2),
        purple_soft: a(0x7a2fc217),
        teal: c(0x076e65),
        teal_fill: c(0x0f766e),
        teal_soft: a(0x0a7c7217),
        add_bg: c(0xe9f8ee),
        add_strong: c(0xc3edcf),
        del_bg: c(0xfdeeee),
        del_strong: c(0xf9d2d2),
        add_word: a(0x1a7f3738),
        del_word: a(0xcf222e2e),
        scrim: a(0xf6f6f899),
        shadow1: a(0x1010180d),
        shadow2: a(0x10101812),
        shadow3: a(0x10101829),
        session_a: c(0x7c3aed),
        session_b: c(0x2563eb),
        lines: [
            c(0x2a78d6),
            c(0xeb6834),
            c(0x1baf7a),
            c(0x6250d6),
            c(0xeda100),
            c(0xe87ba4),
            c(0x008300),
        ],
    }
}

pub fn dark() -> Theme {
    Theme {
        dark: true,
        bg: c(0x111114),
        bg2: c(0x17171b),
        surface: c(0x1d1d22),
        hover: c(0x27272e),
        active: c(0x31313a),
        border: c(0x383843),
        border2: c(0x565663),
        fg: c(0xf4f4f6),
        fg2: c(0xc6c6d0),
        fg3: c(0x9c9caa),
        grid: a(0xffffff0f),
        accent: c(0x72b7ff),
        accent_fill: c(0x1f6feb),
        accent_soft: a(0x72b7ff24),
        accent_soft2: a(0x72b7ff42),
        green: c(0x4cd07f),
        green_fill: c(0x238636),
        green_soft: a(0x4cd07f26),
        red: c(0xff7b72),
        red_fill: c(0xda3633),
        red_soft: a(0xff7b7226),
        amber: c(0xf5b94a),
        amber_fill: c(0xf0a830),
        amber_soft: a(0xf5b94a29),
        purple: c(0xc9a3ff),
        purple_soft: a(0xc9a3ff26),
        teal: c(0x4fd6c3),
        teal_fill: c(0x0f766e),
        teal_soft: a(0x4fd6c324),
        add_bg: a(0x3fb95024),
        add_strong: a(0x3fb9503d),
        del_bg: a(0xf8514921),
        del_strong: a(0xf851493d),
        add_word: a(0x3fb9505c),
        del_word: a(0xf8514957),
        scrim: a(0x0000008c),
        shadow1: a(0x0000004d),
        shadow2: a(0x00000059),
        shadow3: a(0x00000099),
        session_a: c(0x7c3aed),
        session_b: c(0x2563eb),
        lines: [
            c(0x3987e5),
            c(0xd95926),
            c(0x199e70),
            c(0x9085e9),
            c(0xc98500),
            c(0xd55181),
            c(0x0ca30c),
        ],
    }
}

/// The theme a window shows: the one picked in the settings, else the system's.
pub fn current(window: &Window, cx: &App) -> Theme {
    match prefs(cx).theme.as_str() {
        "light" => light(),
        "dark" => dark(),
        _ => match window.appearance() {
            WindowAppearance::Dark | WindowAppearance::VibrantDark => dark(),
            _ => light(),
        },
    }
}

/// A colour with its alpha scaled, for what recedes.
pub fn fade(color: Hsla, by: f32) -> Hsla {
    Hsla { a: color.a * by, ..color }
}

/// Two colours mixed, as CSS color-mix in srgb: `by` of `x`, the rest `y`.
pub fn mix(x: Hsla, y: Hsla, by: f32) -> Hsla {
    let (p, q) = (gpui::Rgba::from(x), gpui::Rgba::from(y));
    gpui::Rgba {
        r: p.r * by + q.r * (1. - by),
        g: p.g * by + q.g * (1. - by),
        b: p.b * by + q.b * (1. - by),
        a: p.a * by + q.a * (1. - by),
    }
    .into()
}

/// An avatar's colour: one lightness for every hue, so its initial reads (apps/local/app/lib/util.ts#hue).
pub fn hue(name: &str) -> Hsla {
    let h = name.encode_utf16().fold(0u32, |h, c| h.wrapping_mul(31).wrapping_add(c as u32)) % 360;
    oklch(0.53, 0.14, h as f32)
}

/// A CSS oklch() colour in sRGB.
pub fn oklch(l: f32, chroma: f32, hue: f32) -> Hsla {
    let (a_, b_) = (chroma * hue.to_radians().cos(), chroma * hue.to_radians().sin());
    let l_ = (l + 0.396_337_78 * a_ + 0.215_803_76 * b_).powi(3);
    let m_ = (l - 0.105_561_346 * a_ - 0.063_854_17 * b_).powi(3);
    let s_ = (l - 0.089_484_18 * a_ - 1.291_485_5 * b_).powi(3);
    let lin = [
        4.076_741_7 * l_ - 3.307_711_6 * m_ + 0.230_969_94 * s_,
        -1.268_438 * l_ + 2.609_757_4 * m_ - 0.341_319_38 * s_,
        -0.004_196_086_3 * l_ - 0.703_418_6 * m_ + 1.707_614_7 * s_,
    ];
    let g = |x: f32| {
        let x = x.clamp(0., 1.);
        if x <= 0.003_130_8 {
            12.92 * x
        } else {
            1.055 * x.powf(1. / 2.4) - 0.055
        }
    };
    gpui::Rgba {
        r: g(lin[0]),
        g: g(lin[1]),
        b: g(lin[2]),
        a: 1.,
    }
    .into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixes_as_css_does_and_fades_only_the_alpha() {
        let m = gpui::Rgba::from(mix(c(0xff0000), c(0x0000ff), 0.25));
        assert!((m.r - 0.25).abs() < 0.01 && (m.b - 0.75).abs() < 0.01);
        assert_eq!(fade(c(0x123456), 0.5).a, 0.5);
    }
}

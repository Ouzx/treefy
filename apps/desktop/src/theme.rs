//! The web app's tokens (web/app/styles.css :root), light and the soft dark: one type scale, a 4px grid, one blue, one set of motion.

use gpui::{Hsla, SpringConfig, rgb, rgba};

// Geist is the web app's face, from Google Fonts; until it ships with the app, the system's faces its stacks fall back to here
pub const SANS: &str = "Noto Sans";
pub const MONO: &str = "Noto Sans Mono";

// Type: whole pixels, a step apart; body 14px, code 13px at a line height of 1.6
pub const XS: f32 = 11.;
pub const SM: f32 = 12.;
pub const MD: f32 = 13.;
pub const BASE: f32 = 14.;
pub const LG: f32 = 16.;
pub const CODE: f32 = 13.;
pub const ROW: f32 = 21.;

// Motion: the web's damped spring (ratio 0.62, one 8% overshoot), settling in about 350ms for a state or a surface
pub const SPRING: SpringConfig = SpringConfig::new(340., 22.9, 1.);
/// Hovers and presses: the same ratio, faster
pub const SNAP: SpringConfig = SpringConfig::new(900., 37.2, 1.);

#[derive(Clone, Copy)]
pub struct Theme {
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
    pub accent: Hsla,
    pub accent_soft: Hsla,
    pub green: Hsla,
    pub green_fill: Hsla,
    pub green_soft: Hsla,
    pub red: Hsla,
    pub amber: Hsla,
    pub amber_soft: Hsla,
    pub purple: Hsla,
    pub add_bg: Hsla,
    pub add_strong: Hsla,
    pub del_bg: Hsla,
    pub del_strong: Hsla,
    pub shadow: Hsla,
    /// Code colours, GitHub's light and dark default themes as Shiki draws them, by highlight::NAMES
    pub syntax: [Hsla; 10],
    /// The atlas's seven line colours
    pub hues: [Hsla; 7],
}

fn c(hex: u32) -> Hsla {
    rgb(hex).into()
}
fn a(hex: u32) -> Hsla {
    rgba(hex).into()
}

pub fn light() -> Theme {
    Theme {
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
        accent: c(0x005fcc),
        accent_soft: a(0x0068e014),
        green: c(0x16722f),
        green_fill: c(0x1a7f37),
        green_soft: a(0x1a7f371a),
        red: c(0xc21f2a),
        amber: c(0x875000),
        amber_soft: a(0xf5a62324),
        purple: c(0x7a2fc2),
        add_bg: c(0xe9f8ee),
        add_strong: c(0xc3edcf),
        del_bg: c(0xfdeeee),
        del_strong: c(0xf9d2d2),
        shadow: a(0x10101829),
        // comment, keyword, string, number, constant, function, type, property, builtin, punctuation
        syntax: [
            c(0x59636e),
            c(0xcf222e),
            c(0x0a3069),
            c(0x0550ae),
            c(0x0550ae),
            c(0x6639ba),
            c(0x953800),
            c(0x0550ae),
            c(0x0550ae),
            c(0x1f2328),
        ],
        hues: [
            c(0x0068e0),
            c(0x8a3ffc),
            c(0x0f766e),
            c(0xb45309),
            c(0xc0267f),
            c(0x2f6f2f),
            c(0x5b5bd6),
        ],
    }
}

pub fn dark() -> Theme {
    Theme {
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
        accent: c(0x72b7ff),
        accent_soft: a(0x72b7ff24),
        green: c(0x4cd07f),
        green_fill: c(0x238636),
        green_soft: a(0x4cd07f26),
        red: c(0xff7b72),
        amber: c(0xf5b94a),
        amber_soft: a(0xf5b94a29),
        purple: c(0xc9a3ff),
        add_bg: a(0x3fb95024),
        add_strong: a(0x3fb9503d),
        del_bg: a(0xf8514921),
        del_strong: a(0xf851493d),
        shadow: a(0x00000099),
        syntax: [
            c(0x9198a1),
            c(0xff7b72),
            c(0xa5d6ff),
            c(0x79c0ff),
            c(0x79c0ff),
            c(0xd2a8ff),
            c(0xffa657),
            c(0x79c0ff),
            c(0x79c0ff),
            c(0xf0f6fc),
        ],
        hues: [
            c(0x72b7ff),
            c(0xc9a3ff),
            c(0x4fd6c3),
            c(0xf5b94a),
            c(0xff8fc7),
            c(0x8fd18f),
            c(0xa5a5ff),
        ],
    }
}

/// A colour with its alpha scaled, for what recedes.
pub fn fade(color: Hsla, by: f32) -> Hsla {
    Hsla { a: color.a * by, ..color }
}

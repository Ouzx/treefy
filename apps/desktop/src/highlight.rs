//! Code colours as the web app draws them (apps/local/app/lib/highlight.ts): the same languages by the same extensions, TextMate
//! grammars (bat's set, through two-face, where Shiki uses VS Code's), and Shiki's own GitHub themes, light and dark default, read from
//! the JSON assets.ts writes. Always run on the background executor: a block is coloured whole, a line at a time, so a grammar's state
//! runs on from the line before, as Shiki's does.

use gpui::{FontStyle, FontWeight, HighlightStyle, Hsla, Rgba};
use std::ops::Range;
use std::str::FromStr;
use std::sync::OnceLock;
use syntect::highlighting::{
    Color, FontStyle as Fs, HighlightIterator, HighlightState, Highlighter, ScopeSelectors, Style, StyleModifier, Theme, ThemeItem,
    ThemeSettings,
};
use syntect::parsing::{ParseState, ScopeStack, SyntaxReference, SyntaxSet};

/// A line's coloured spans: byte ranges in the line and their style.
pub type Spans = Vec<(Range<usize>, HighlightStyle)>;

/// A line this long or longer stays plain: minified code or data, which would hold up its block (as the web app's LONGEST).
const LONGEST: usize = 2000;

/// The language a path's extension names, as the web app's EXT, in an extension the grammar set knows.
pub fn lang_of(path: &str) -> Option<&'static str> {
    let ext = path.rsplit_once('.')?.1.to_lowercase();
    Some(match ext.as_str() {
        "ts" | "mts" | "cts" => "ts",
        "tsx" => "tsx",
        "js" | "mjs" | "cjs" | "jsx" => "js",
        "json" => "json",
        "md" => "md",
        "sh" | "bash" | "zsh" => "sh",
        "css" => "css",
        "html" => "html",
        "xml" | "svg" => "xml",
        "yml" | "yaml" => "yaml",
        "toml" => "toml",
        "rs" => "rs",
        "py" => "py",
        "go" => "go",
        "cs" => "cs",
        _ => return None,
    })
}

fn syntaxes() -> &'static SyntaxSet {
    static S: OnceLock<SyntaxSet> = OnceLock::new();
    S.get_or_init(two_face::syntax::extra_newlines)
}

fn hex(s: &str) -> Option<Color> {
    let s = s.strip_prefix('#')?;
    let v = u32::from_str_radix(s, 16).ok()?;
    Some(match s.len() {
        6 => Color {
            r: (v >> 16) as u8,
            g: (v >> 8) as u8,
            b: v as u8,
            a: 255,
        },
        8 => Color {
            r: (v >> 24) as u8,
            g: (v >> 16) as u8,
            b: (v >> 8) as u8,
            a: v as u8,
        },
        _ => return None,
    })
}

/// A VS Code theme (as Shiki ships them) as syntect's: each tokenColors rule's scopes and foreground and font style.
fn theme_of(json: &str) -> Theme {
    let v: serde_json::Value = serde_json::from_str(json).expect("a theme's JSON");
    let fg = v["colors"]["editor.foreground"].as_str().and_then(hex);
    let mut scopes = vec![];
    for rule in v["tokenColors"].as_array().into_iter().flatten() {
        let sel = match &rule["scope"] {
            serde_json::Value::String(s) => s.clone(),
            serde_json::Value::Array(a) => a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "),
            _ => continue,
        };
        let Ok(scope) = ScopeSelectors::from_str(&sel) else { continue };
        let s = &rule["settings"];
        let style = s["fontStyle"].as_str().unwrap_or("");
        let mut font = Fs::empty();
        font.set(Fs::BOLD, style.contains("bold"));
        font.set(Fs::ITALIC, style.contains("italic"));
        font.set(Fs::UNDERLINE, style.contains("underline"));
        let font_style = (!style.is_empty()).then_some(font);
        scopes.push(ThemeItem {
            scope,
            style: StyleModifier {
                foreground: s["foreground"].as_str().and_then(hex),
                background: None,
                font_style,
            },
        });
    }
    Theme {
        name: v["name"].as_str().map(str::to_string),
        author: None,
        settings: ThemeSettings {
            foreground: fg,
            ..Default::default()
        },
        scopes,
    }
}

fn theme(dark: bool) -> &'static Theme {
    static L: OnceLock<Theme> = OnceLock::new();
    static D: OnceLock<Theme> = OnceLock::new();
    if dark {
        D.get_or_init(|| theme_of(include_str!("../assets/themes/github-dark-default.json")))
    } else {
        L.get_or_init(|| theme_of(include_str!("../assets/themes/github-light-default.json")))
    }
}

fn syntax(lang: &str) -> Option<&'static SyntaxReference> {
    syntaxes().find_syntax_by_extension(lang)
}

fn style(s: Style) -> HighlightStyle {
    let c = s.foreground;
    HighlightStyle {
        color: Some(Hsla::from(Rgba {
            r: c.r as f32 / 255.,
            g: c.g as f32 / 255.,
            b: c.b as f32 / 255.,
            a: c.a as f32 / 255.,
        })),
        font_weight: s.font_style.contains(Fs::BOLD).then_some(FontWeight::BOLD),
        font_style: s.font_style.contains(Fs::ITALIC).then_some(FontStyle::Italic),
        ..Default::default()
    }
}

/// Colours a block of code by the language its path names, a line at a time, each line's grammar state going on from the last: each
/// line's spans, or None where no language fits.
pub fn lines<'a>(path: &str, lines: impl IntoIterator<Item = &'a str>, dark: bool) -> Option<Vec<Spans>> {
    let syntax = syntax(lang_of(path)?)?;
    let highlighter = Highlighter::new(theme(dark));
    let mut parse = ParseState::new(syntax);
    let mut state = HighlightState::new(&highlighter, ScopeStack::new());
    let mut out = vec![];
    for line in lines {
        if line.len() >= LONGEST {
            out.push(vec![]);
            continue;
        }
        // The grammars read a line with its newline
        let text = format!("{line}\n");
        let Ok(ops) = parse.parse_line(&text, syntaxes()) else {
            out.push(vec![]);
            continue;
        };
        let mut at = 0;
        let mut spans = Spans::new();
        for (s, piece) in HighlightIterator::new(&mut state, &ops, &text, &highlighter) {
            let end = (at + piece.len()).min(line.len());
            if end > at {
                spans.push((at..end, style(s)));
            }
            at += piece.len();
        }
        out.push(spans);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours_the_languages_the_web_app_colours_and_no_other() {
        for p in [
            "a.ts", "a.tsx", "a.js", "a.json", "a.md", "a.sh", "a.css", "a.html", "a.xml", "a.yml", "a.toml", "a.rs", "a.py", "a.go",
            "a.cs",
        ] {
            assert!(syntax(lang_of(p).unwrap()).is_some(), "{p} has a grammar");
        }
        assert!(lines("a.txt", ["x"], false).is_none());
    }

    #[test]
    fn a_keyword_takes_githubs_colour_and_state_runs_on_between_lines() {
        let l = lines("a.ts", ["const a = `x", "y`"], false).unwrap();
        let keyword = l[0].iter().find(|(r, _)| *r == (0..5)).unwrap().1.color.unwrap();
        let k = Rgba::from(keyword);
        assert_eq!(((k.r * 255.).round(), (k.g * 255.).round(), (k.b * 255.).round()), (207., 34., 46.));
        // The template string goes on to the second line
        let string = l[0].last().unwrap().1.color;
        assert_eq!(l[1][0].1.color, string);
    }
}

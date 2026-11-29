//! A section's Markdown, drawn as the web app's prose (apps/local/app/lib/md.ts, styles.css's .prose): paragraphs, headings, lists,
//! quotes, fenced code, tables as rows, inline code (a code reference in blue), bold, italic, links and wikilinks. Raw HTML shows as
//! text; a link opens only to the web, mail or the page.

use crate::theme::{self, MD, RADIUS, RADIUS_XS, Theme, u};
use gpui::{
    AnyElement, ElementId, FontStyle, FontWeight, HighlightStyle, IntoElement, ParentElement, SharedString, Styled, StyledText, div,
};
use std::ops::Range;

/// Inline Markdown as one text and its styled ranges, with the ranges of code for the mono face.
fn inline(src: &str, t: &Theme) -> (String, Vec<(Range<usize>, HighlightStyle)>, Vec<Range<usize>>) {
    let (mut out, mut hl, mut mono) = (String::new(), vec![], vec![]);
    let b = src.as_bytes();
    let (mut i, mut bold, mut em) = (0, false, false);
    let style = |bold: bool, em: bool| HighlightStyle {
        font_weight: bold.then_some(FontWeight::SEMIBOLD),
        font_style: em.then_some(FontStyle::Italic),
        ..Default::default()
    };
    while i < b.len() {
        let rest = &src[i..];
        if rest.starts_with('`')
            && let Some(j) = rest[1..].find('`')
        {
            let code = &rest[1..1 + j];
            let r = out.len()..out.len() + code.len();
            out.push_str(code);
            let is_ref = code.contains('/') || code.contains('#') || code.contains(':');
            hl.push((
                r.clone(),
                HighlightStyle {
                    background_color: Some(t.hover),
                    color: Some(if is_ref && code.contains('.') { t.accent } else { t.fg }),
                    ..Default::default()
                },
            ));
            mono.push(r);
            i += j + 2;
            continue;
        }
        if rest.starts_with("**") || rest.starts_with("__") {
            bold = !bold;
            i += 2;
            continue;
        }
        if (rest.starts_with('*') || rest.starts_with('_')) && !rest.starts_with("* ") {
            em = !em;
            i += 1;
            continue;
        }
        if rest.starts_with("[[")
            && let Some(j) = rest.find("]]")
        {
            let inner = &rest[2..j];
            let words = match inner.split_once('|') {
                Some((_, d)) => d.trim().to_string(),
                None => match inner.split_once('#') {
                    Some((d, n)) => format!("{} › {}", d.trim(), n.trim()),
                    None => inner.trim().to_string(),
                },
            };
            let r = out.len()..out.len() + words.len();
            out.push_str(&words);
            hl.push((
                r,
                HighlightStyle {
                    color: Some(t.purple),
                    underline: Some(gpui::UnderlineStyle {
                        thickness: gpui::px(1.),
                        color: Some(theme::fade(t.purple, 0.5)),
                        wavy: false,
                    }),
                    ..Default::default()
                },
            ));
            i += j + 2;
            continue;
        }
        if rest.starts_with('[')
            && let Some(j) = rest.find("](")
            && let Some(k) = rest[j..].find(')')
        {
            let text = &rest[1..j];
            let href = rest[j + 2..j + k].trim();
            let safe = ["http:", "https:", "mailto:", "#"]
                .iter()
                .any(|p| href.to_ascii_lowercase().starts_with(p));
            let r = out.len()..out.len() + text.len();
            out.push_str(text);
            if safe {
                hl.push((
                    r,
                    HighlightStyle {
                        color: Some(t.accent),
                        underline: Some(gpui::UnderlineStyle {
                            thickness: gpui::px(1.),
                            color: Some(theme::fade(t.accent, 0.35)),
                            wavy: false,
                        }),
                        ..Default::default()
                    },
                ));
            }
            i += j + k + 1;
            continue;
        }
        let ch = rest.chars().next().unwrap_or(' ');
        let r = out.len()..out.len() + ch.len_utf8();
        out.push(ch);
        if bold || em {
            hl.push((r, style(bold, em)));
        }
        i += ch.len_utf8();
    }
    (out, hl, mono)
}

fn text(id: String, src: &str, t: &Theme) -> AnyElement {
    let (s, hl, mono) = inline(src, t);
    let _ = id;
    StyledText::new(s)
        .with_highlights(hl)
        .with_font_family_overrides(mono.into_iter().map(|r| (r, SharedString::from(theme::MONO))))
        .into_any_element()
}

/// Markdown as blocks of prose.
pub fn prose(id: &ElementId, src: &str, t: &Theme) -> AnyElement {
    let lines: Vec<&str> = src.lines().collect();
    let mut out = div().flex().flex_col().text_color(t.fg2);
    let mut i = 0;
    let mut k = 0;
    let mut para: Vec<&str> = vec![];
    let flush = |para: &mut Vec<&str>, out: gpui::Div, k: &mut usize| -> gpui::Div {
        if para.is_empty() {
            return out;
        }
        let joined = para.join(" ");
        para.clear();
        *k += 1;
        out.child(div().mb(u(12.)).child(text(format!("{id:?}·p{k}"), &joined, t)))
    };
    while i < lines.len() {
        let l = lines[i];
        let s = l.trim_start();
        if s.starts_with("```") || s.starts_with("~~~") {
            out = flush(&mut para, out, &mut k);
            let fence = &s[..3];
            let mut code = vec![];
            i += 1;
            while i < lines.len() && !lines[i].trim_start().starts_with(fence) {
                code.push(lines[i]);
                i += 1;
            }
            i += 1;
            out = out.child(
                div()
                    .mb(u(12.))
                    .px(u(16.))
                    .py(u(12.))
                    .bg(t.bg2)
                    .border_1()
                    .border_color(t.border)
                    .rounded(u(RADIUS))
                    .font_family(theme::MONO)
                    .text_size(u(MD))
                    .text_color(t.fg)
                    .children(code.into_iter().map(|c| {
                        div()
                            .whitespace_nowrap()
                            .child(if c.is_empty() { " ".to_string() } else { c.to_string() })
                    })),
            );
            continue;
        }
        if s.is_empty() {
            out = flush(&mut para, out, &mut k);
            i += 1;
            continue;
        }
        if let Some(h) = s.strip_prefix('#') {
            out = flush(&mut para, out, &mut k);
            let level = 1 + h.chars().take_while(|c| *c == '#').count();
            let words = h.trim_start_matches('#').trim();
            k += 1;
            out = out.child(
                div()
                    .mt(u(16.))
                    .mb(u(8.))
                    .text_color(t.fg)
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_size(u(if level <= 2 { theme::LG } else { theme::BASE }))
                    .child(text(format!("{id:?}·h{k}"), words, t)),
            );
            i += 1;
            continue;
        }
        if let Some(q) = s.strip_prefix('>') {
            out = flush(&mut para, out, &mut k);
            k += 1;
            out = out.child(
                div()
                    .mb(u(12.))
                    .px(u(16.))
                    .py(gpui::px(2.))
                    .border_l_2()
                    .border_color(t.border2)
                    .child(text(format!("{id:?}·q{k}"), q.trim(), t)),
            );
            i += 1;
            continue;
        }
        let bullet = s
            .strip_prefix("- ")
            .or_else(|| s.strip_prefix("* "))
            .or_else(|| s.strip_prefix("+ "));
        let numbered = s
            .split_once(". ")
            .filter(|(n, _)| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()));
        if bullet.is_some() || numbered.is_some() {
            out = flush(&mut para, out, &mut k);
            k += 1;
            let mark = match numbered {
                Some((n, _)) => format!("{n}."),
                None => "•".into(),
            };
            let words = bullet.or(numbered.map(|x| x.1)).unwrap_or("");
            out = out.child(
                div()
                    .flex()
                    .gap(u(8.))
                    .pl(u(8.))
                    .mb(u(4.))
                    .child(div().flex_none().w(u(16.)).text_color(t.fg3).child(mark))
                    .child(div().flex_1().child(text(format!("{id:?}·l{k}"), words, t))),
            );
            i += 1;
            continue;
        }
        if s.starts_with('|') {
            out = flush(&mut para, out, &mut k);
            let mut rows = div()
                .mb(u(16.))
                .flex()
                .flex_col()
                .border_1()
                .border_color(t.border)
                .rounded(u(RADIUS_XS));
            while i < lines.len() && lines[i].trim_start().starts_with('|') {
                let cells: Vec<&str> = lines[i].trim().trim_matches('|').split('|').map(str::trim).collect();
                if !cells.iter().all(|c| c.chars().all(|x| x == '-' || x == ':' || x == ' ')) {
                    k += 1;
                    let kk = k;
                    rows = rows.child(
                        div().flex().border_b_1().border_color(t.border).children(
                            cells
                                .iter()
                                .enumerate()
                                .map(|(j, c)| div().flex_1().px(u(12.)).py(u(8.)).child(text(format!("{id:?}·t{kk}·{j}"), c, t))),
                        ),
                    );
                }
                i += 1;
            }
            out = out.child(rows);
            continue;
        }
        para.push(s);
        i += 1;
    }
    out = flush(&mut para, out, &mut k);
    out.into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_inline_marks_as_their_words() {
        let t = crate::theme::light();
        let (s, hl, mono) = inline("a **b** `c/d.ts` [e](https://x) [[docs/f#g]] [h](javascript:x)", &t);
        assert_eq!(s, "a b c/d.ts e docs/f › g h");
        assert_eq!(mono, [4..10]);
        // The unsafe link is plain words
        assert!(hl.iter().all(|(r, _)| r.end <= s.len() - 2));
    }
}

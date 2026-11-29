//! A section's Markdown, drawn as the web app's prose (apps/local/app/lib/md.ts, styles.css's .prose): paragraphs, headings, lists,
//! quotes, fenced code, tables as rows, inline code (a code reference in blue), bold, italic, links and wikilinks. Raw HTML shows as
//! text; a link opens only to the web or mail; a wikilink opens its doc and a code reference its file, in the window's own app.

use crate::theme::{self, MD, RADIUS, RADIUS_XS, Theme, u};
use gpui::{
    prelude::FluentBuilder,
    AnyElement, ElementId, FontStyle, FontWeight, HighlightStyle, IntoElement, ParentElement, SharedString, Styled, StyledText, div,
};
use crate::types::Anchor;
use std::cell::Cell;
use std::ops::Range;

/// What a press on a word of prose opens: a page on the web, a tree doc (and a node in it), or a place in the code.
#[derive(Clone, Debug, PartialEq)]
enum Link {
    Web(String),
    Doc(String, Option<String>),
    Code(String, Option<u32>, Option<String>),
}

/// A code span as a code reference: a path with a slash, or a file name before a line or symbol; then its line or symbol (md.ts#REF).
fn code_ref(code: &str) -> Option<(String, Option<u32>, Option<String>)> {
    static R: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let re = R.get_or_init(|| {
        regex::Regex::new(
            r"^([\w./~-]*/[\w./~-]*\.[A-Za-z]\w*|[\w./~-]+\.[A-Za-z]\w*)(?::(\d+)(?:-\d+)?|#([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*))?$",
        )
        .expect("a fixed pattern")
    });
    let m = re.captures(code)?;
    let path = m.get(1)?.as_str().to_string();
    // A bare file name is a reference only with its line or symbol (the web's lookahead)
    if !path.contains('/') && m.get(2).is_none() && m.get(3).is_none() {
        return None;
    }
    Some((path, m.get(2).and_then(|l| l.as_str().parse().ok()), m.get(3).map(|s| s.as_str().to_string())))
}

/// Opens what a word of prose links to, in the app of the window it was pressed in.
fn open(l: &Link, window: &mut gpui::Window, cx: &mut gpui::App) {
    use crate::store::{Route, View};
    let route = match l {
        Link::Web(href) => return cx.open_url(href),
        Link::Doc(doc, node) => {
            let Some(Some(root)) = window.root::<crate::shell::Root>() else { return };
            let ws = root.read(cx).ws.clone();
            let Some(to) = ws.read(cx).project.as_ref().and_then(|p| super::flowpane::resolve_doc(&p.catalog, doc)) else {
                let d = doc.clone();
                return ws.update(cx, |w, cx| w.toast(format!("No tree doc named {d}"), cx));
            };
            // A node by its name, as the doc's own tree names it: the reader lights it once read
            let _ = node;
            Route {
                view: View::Docs,
                doc: Some(to),
                ..Default::default()
            }
        }
        Link::Code(path, line, symbol) => Route {
            view: View::Files,
            file: Some(path.clone()),
            line: *line,
            symbol: symbol.clone(),
            ..Default::default()
        },
    };
    let Some(Some(root)) = window.root::<crate::shell::Root>() else { return };
    let ws = root.read(cx).ws.clone();
    ws.update(cx, |w, cx| {
        let entry = w.route.entry.clone();
        w.go(Route { entry, ..route }, cx)
    });
}

/// Inline Markdown as one text and its styled ranges, with the ranges of code for the mono face.
fn inline(src: &str, t: &Theme) -> (String, Vec<(Range<usize>, HighlightStyle)>, Vec<Range<usize>>, Vec<(Range<usize>, Link)>) {
    let (mut out, mut hl, mut mono, mut links) = (String::new(), vec![], vec![], vec![]);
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
            if let Some((path, line, symbol)) = code_ref(code) {
                links.push((r.clone(), Link::Code(path, line, symbol)));
            }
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
            let (target, _) = inner.split_once('|').unwrap_or((inner, ""));
            let (doc, node) = match target.split_once('#') {
                Some((d, n)) => (d.trim().to_string(), Some(n.trim().to_string())),
                None => (target.trim().to_string(), None),
            };
            let words = match inner.split_once('|') {
                Some((_, d)) => d.trim().to_string(),
                None => match inner.split_once('#') {
                    Some((d, n)) => format!("{} › {}", d.trim(), n.trim()),
                    None => inner.trim().to_string(),
                },
            };
            let r = out.len()..out.len() + words.len();
            out.push_str(&words);
            links.push((r.clone(), Link::Doc(doc, node)));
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
            if safe && !href.starts_with('#') {
                links.push((r.clone(), Link::Web(href.to_string())));
            }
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
    (out, hl, mono, links)
}

/// A block's words, pickable and copyable as a row of the prose's block, its links pressable.
fn text(group: &SharedString, rows: &Cell<usize>, src: &str, t: &Theme, at: &Option<Anchor>) -> AnyElement {
    let (s, hl, mono, links) = inline(src, t);
    let plain = SharedString::from(s);
    let styled = StyledText::new(plain.clone())
        .with_highlights(hl)
        .with_font_family_overrides(mono.into_iter().map(|r| (r, SharedString::from(theme::MONO))));
    let row = rows.get();
    rows.set(row + 1);
    let el = crate::select::selectable(group.clone(), row, plain, styled).at(at.clone());
    if links.is_empty() {
        return el.into_any_element();
    }
    let ranges: Vec<Range<usize>> = links.iter().map(|l| l.0.clone()).collect();
    let links: Vec<Link> = links.into_iter().map(|l| l.1).collect();
    el.links(ranges, move |ix, window, cx| {
        if let Some(l) = links.get(ix) {
            open(l, window, cx)
        }
    })
    .into_any_element()
}

/// Markdown as blocks of prose.
pub fn prose(id: &ElementId, src: &str, t: &Theme) -> AnyElement {
    prose_at(id, src, t, None)
}

/// Markdown as blocks of prose, its words picked from a place (a doc's node) the session can quote.
pub fn prose_at(id: &ElementId, src: &str, t: &Theme, at: Option<Anchor>) -> AnyElement {
    let group = SharedString::from(format!("{id:?}"));
    let seq = Cell::new(0);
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
        out.child(div().mb(u(12.)).child(text(&group, &seq, &joined, t, &at)))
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
                    .child(text(&group, &seq, words, t, &at)),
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
                    .child(text(&group, &seq, q.trim(), t, &at)),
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
                    .child(div().flex_1().child(text(&group, &seq, words, t, &at))),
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
            let mut head = true;
            while i < lines.len() && lines[i].trim_start().starts_with('|') {
                let cells: Vec<&str> = lines[i].trim().trim_matches('|').split('|').map(str::trim).collect();
                if !cells.iter().all(|c| c.chars().all(|x| x == '-' || x == ':' || x == ' ')) {
                    k += 1;
                    let n = cells.len();
                    // Each cell may shrink below its words, so a wide table wraps in the pane; the head row bold, as a th
                    rows = rows.child(
                        div()
                            .flex()
                            .border_b_1()
                            .border_color(t.border)
                            .when(head, |d| d.font_weight(FontWeight::SEMIBOLD).text_color(t.fg))
                            .children(cells.iter().enumerate().map(|(j, c)| {
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .px(u(12.))
                                    .py(u(8.))
                                    .when(j + 1 < n, |d| d.border_r_1().border_color(t.border))
                                    .child(text(&group, &seq, c, t, &at))
                            })),
                    );
                    head = false;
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
        let (s, hl, mono, links) = inline("a **b** `c/d.ts` [e](https://x) [[docs/f#g]] [h](javascript:x)", &t);
        assert_eq!(s, "a b c/d.ts e docs/f › g h");
        assert_eq!(mono, [4..10]);
        // The unsafe link is plain words, and opens nothing
        assert!(hl.iter().all(|(r, _)| r.end <= s.len() - 2));
        assert_eq!(
            links.into_iter().map(|l| l.1).collect::<Vec<_>>(),
            [
                Link::Code("c/d.ts".into(), None, None),
                Link::Web("https://x".into()),
                Link::Doc("docs/f".into(), Some("g".into()))
            ]
        );
    }

    #[test]
    fn a_code_span_is_a_reference_as_the_web_reads_one() {
        assert_eq!(code_ref("src/a.ts:12"), Some(("src/a.ts".into(), Some(12), None)));
        assert_eq!(code_ref("a.rs#Store.load"), Some(("a.rs".into(), None, Some("Store.load".into()))));
        assert_eq!(code_ref("src/a.ts:3-9"), Some(("src/a.ts".into(), Some(3), None)));
        // A bare file name, or words, are only code
        assert_eq!(code_ref("a.ts"), None);
        assert_eq!(code_ref("npm run x"), None);
    }
}

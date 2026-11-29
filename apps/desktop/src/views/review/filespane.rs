//! The changed files, as the web app lists them beside the changes (apps/local/app/ui/Review.tsx#FilesPane, FileTree.tsx,
//! lib/files.ts#fileTree): folders that fold as in the Files view, a chain of lone folders as one, folders first, Charmed's icons; each
//! file's lines added and removed, its git status, how much of it is reviewed, and a dot when some of it no node explains. A file
//! pressed lists its changes.

use super::derive::{State, changes_of, state_of};
use super::{Ctx, ReviewView};
use crate::theme::{self, BASE, SM, Theme, XS, u};
use crate::ui::{self, Kind, btn, icon};
use crate::views::tree::locale_cmp;
use gpui::{
    AnimationExt, AnyElement, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement, SpringAnimation,
    StatefulInteractiveElement, Styled, div, prelude::FluentBuilder, px,
};
use std::collections::HashSet;

/// Paths as folders and files (files.ts#Dir).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Dir {
    pub name: String,
    pub path: String,
    pub dirs: Vec<Dir>,
    pub files: Vec<String>,
}

/// Names in the order VS Code lists them: numbers by value, case aside (localeCompare with numeric and base sensitivity).
fn by_name(a: &str, b: &str) -> std::cmp::Ordering {
    let (mut x, mut y) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (x.peek().copied(), y.peek().copied()) {
            (None, None) => return std::cmp::Ordering::Equal,
            (None, _) => return std::cmp::Ordering::Less,
            (_, None) => return std::cmp::Ordering::Greater,
            (Some(c), Some(d)) if c.is_ascii_digit() && d.is_ascii_digit() => {
                let n = |it: &mut std::iter::Peekable<std::str::Chars>| {
                    let mut s = String::new();
                    while let Some(c) = it.peek().copied().filter(char::is_ascii_digit) {
                        s.push(c);
                        it.next();
                    }
                    s.trim_start_matches('0').to_string()
                };
                let (p, q) = (n(&mut x), n(&mut y));
                let o = p.len().cmp(&q.len()).then(p.cmp(&q));
                if o != std::cmp::Ordering::Equal {
                    return o;
                }
            }
            (Some(c), Some(d)) => {
                let o = locale_cmp(&c.to_lowercase().to_string(), &d.to_lowercase().to_string());
                if o != std::cmp::Ordering::Equal {
                    return o;
                }
                x.next();
                y.next();
            }
        }
    }
}

fn base(p: &str) -> &str {
    p.rsplit('/').next().unwrap_or(p)
}

/// Paths as folders and files, as VS Code lists them: folders first, then files, each by name; a folder whose only child is a folder
/// shows as one, `a/b` (files.ts#fileTree).
pub fn file_tree(paths: &[String]) -> Dir {
    let mut root = Dir::default();
    for p in paths {
        let parts: Vec<&str> = p.split('/').collect();
        let mut at = &mut root;
        for part in &parts[..parts.len() - 1] {
            let path = if at.path.is_empty() {
                part.to_string()
            } else {
                format!("{}/{part}", at.path)
            };
            let i = match at.dirs.iter().position(|d| d.path == path) {
                Some(i) => i,
                None => {
                    at.dirs.push(Dir {
                        name: part.to_string(),
                        path,
                        ..Default::default()
                    });
                    at.dirs.len() - 1
                }
            };
            at = &mut at.dirs[i];
        }
        at.files.push(p.clone());
    }
    fn tidy(d: Dir, top: bool) -> Dir {
        let mut x = d;
        while !top && x.files.is_empty() && x.dirs.len() == 1 {
            let only = x.dirs.remove(0);
            x = Dir {
                name: format!("{}/{}", x.name, only.name),
                ..only
            };
        }
        let mut dirs: Vec<Dir> = x.dirs.into_iter().map(|d| tidy(d, false)).collect();
        dirs.sort_by(|a, b| by_name(&a.name, &b.name));
        let mut files = x.files;
        files.sort_by(|a, b| by_name(base(a), base(b)));
        Dir { dirs, files, ..x }
    }
    tidy(root, true)
}

/// A row the tree shows: a folder, open or not, or a file.
#[derive(Clone, Debug, PartialEq)]
pub struct Row {
    pub dir: bool,
    pub path: String,
    pub name: String,
    pub depth: usize,
    pub open: bool,
}

/// The rows a tree shows: each folder, then what it holds while it is open; then the files (FileTree.tsx#rowsOf).
pub fn rows_of(d: &Dir, open: &dyn Fn(&str) -> bool, depth: usize) -> Vec<Row> {
    let mut out = vec![];
    for x in &d.dirs {
        let o = open(&x.path);
        out.push(Row {
            dir: true,
            path: x.path.clone(),
            name: x.name.clone(),
            depth,
            open: o,
        });
        if o {
            out.extend(rows_of(x, open, depth + 1));
        }
    }
    out.extend(d.files.iter().map(|f| Row {
        dir: false,
        path: f.clone(),
        name: base(f).to_string(),
        depth,
        open: false,
    }));
    out
}

impl ReviewView {
    pub(super) fn files_pane(&mut self, c: &Ctx, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let d = c.d.clone();
        let current = self.picked.clone().or_else(|| self.ws.read(cx).route.file.clone());
        let loose: HashSet<String> = d
            .review
            .flags
            .iter()
            .filter(|f| f.kind == "unexplained")
            .filter_map(|f| f.file.clone())
            .collect();
        let state_in = |i: usize| -> Option<State> {
            let keys: Vec<String> = changes_of(i, &d.review.files[i])
                .into_iter()
                .filter_map(|x| d.u.mark(x).cloned())
                .collect();
            state_of(Some(&keys), &c.marks)
        };
        let paths: Vec<String> = d.review.files.iter().map(|f| f.path.clone()).collect();
        let tree = file_tree(&paths);
        // The file shown stays in sight: the folders it is in open
        if let Some(cur) = &current {
            let parts: Vec<&str> = cur.split('/').collect();
            for i in 1..parts.len() {
                self.files_open.remove(&format!("closed:{}", parts[..i].join("/")));
            }
        }
        let closed = self.files_open.clone();
        let rows = rows_of(&tree, &|p| !closed.contains(&format!("closed:{p}")), 0);
        let me = cx.entity();
        let space = theme::prefs(cx).space;
        let ind = 16. * theme::prefs(cx).indent;
        let grew = self.files_grew.clone();
        let mut k = 0usize;
        let list =
            rows.into_iter().map(|r| {
                let grow = grew.as_ref().filter(|(g, _)| r.path.starts_with(&format!("{g}/"))).map(|_| {
                    k += 1;
                    k - 1
                });
                let rid = ElementId::Name(format!("xr·{}", r.path).into());
                let guides =
                    div().absolute().top_0().bottom_0().left(u(15.)).flex().children(
                        (0..r.depth).map(|_| div().w(u(ind)).h_full().child(div().w(px(1.)).h_full().bg(t.border2).opacity(0.7))),
                    );
                let row = if r.dir {
                    let m = me.clone();
                    let p = r.path.clone();
                    let open = r.open;
                    div()
                        .id(rid.clone())
                        .relative()
                        .w_full()
                        .h(u(28. * space))
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .pl(u(8. + r.depth as f32 * ind))
                        .pr(u(12.))
                        .text_color(t.fg)
                        .cursor_pointer()
                        .hover(|s| s.bg(t.hover))
                        .tooltip({
                            let tip: gpui::SharedString = r.path.clone().into();
                            move |_, cx| ui::tooltip(tip.clone(), cx)
                        })
                        .on_click(move |_, _, cx| {
                            m.update(cx, |this, cx| {
                                let key = format!("closed:{p}");
                                if !this.files_open.remove(&key) {
                                    this.files_open.insert(key);
                                    this.files_grew = None;
                                } else {
                                    this.folds += 1;
                                    this.files_grew = Some((p.clone(), this.folds));
                                }
                                cx.notify()
                            })
                        })
                        .child(guides)
                        .child(chevron(ElementId::Name(format!("xchev·{}", r.path).into()), open, 14., t.fg3))
                        .child(ui::file_icon(&r.path, true, open, 16., t))
                        .child(div().min_w_0().truncate().child(r.name.clone()))
                        .into_any_element()
                } else {
                    let i = d.u.index.get(&r.path).copied().unwrap_or(0);
                    let f = &d.review.files[i];
                    let st = state_in(i);
                    let lines = f.hunks.iter().flat_map(|h| &h.lines);
                    let add = lines.clone().filter(|l| l.starts_with('+')).count();
                    let del = lines.filter(|l| l.starts_with('-')).count();
                    let on = current.as_deref() == Some(r.path.as_str());
                    let m = me.clone();
                    let p = r.path.clone();
                    let (letter, color) = match (f.from.is_some(), f.status.as_str()) {
                        (true, _) => ("R", t.amber),
                        (_, "added") => ("A", t.green),
                        (_, "deleted") => ("D", t.red),
                        _ => ("M", t.amber),
                    };
                    let status_tip: gpui::SharedString = f
                        .from
                        .as_ref()
                        .map(|x| format!("renamed from {x}"))
                        .unwrap_or_else(|| f.status.clone())
                        .into();
                    let st_tip: gpui::SharedString = match st {
                        Some(State::Done) => "Reviewed",
                        Some(State::Part) => "Partly reviewed",
                        _ => "Not reviewed",
                    }
                    .into();
                    div()
                        .id(rid.clone())
                        .relative()
                        .w_full()
                        .h(u(28. * space))
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .pl(u(30. + r.depth as f32 * ind))
                        .pr(u(12.))
                        .text_color(if on { t.fg } else { t.fg2 })
                        .when(on, |e| e.bg(t.accent_soft))
                        .when(!on, |e| e.hover(|s| s.bg(t.hover).text_color(t.fg)))
                        .cursor_pointer()
                        .tooltip({
                            let tip: gpui::SharedString = r.path.clone().into();
                            move |_, cx| ui::tooltip(tip.clone(), cx)
                        })
                        .on_click(move |_, _, cx| m.update(cx, |this, cx| this.pick_file(p.clone(), cx)))
                        .child(guides)
                        .child(ui::file_icon(&r.path, false, false, 16., t))
                        .child(
                            div()
                                .min_w_0()
                                .truncate()
                                .when(st == Some(State::Done), |e| e.text_color(t.fg3))
                                .child(r.name.clone()),
                        )
                        .child(
                            div()
                                .ml_auto()
                                .pl(u(8.))
                                .flex()
                                .flex_none()
                                .items_center()
                                .gap(u(8.))
                                .text_size(u(SM))
                                .text_color(t.fg3)
                                .when(loose.contains(&r.path), |e| {
                                    e.child(
                                        div()
                                            .id(ElementId::Name(format!("xloose·{}", r.path).into()))
                                            .size(u(8.))
                                            .rounded_full()
                                            .bg(t.amber_fill)
                                            .tooltip(|_, cx| ui::tooltip("Some of it no node explains".into(), cx)),
                                    )
                                })
                                .child(
                                    div()
                                        .flex()
                                        .gap(u(4.))
                                        .child(div().text_color(t.green).child(format!("+{add}")))
                                        .child(div().text_color(t.red).child(format!("−{del}"))),
                                )
                                .child(
                                    div()
                                        .id(ElementId::Name(format!("gst·{}", r.path).into()))
                                        .w(u(12.))
                                        .flex()
                                        .justify_center()
                                        .font_family(theme::MONO)
                                        .text_size(u(XS))
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .text_color(color)
                                        .tooltip(move |_, cx| ui::tooltip(status_tip.clone(), cx))
                                        .child(letter),
                                )
                                .child(
                                    div()
                                        .id(ElementId::Name(format!("fst·{}", r.path).into()))
                                        .size(u(12.))
                                        .rounded_full()
                                        .border(px(1.5))
                                        .border_color(if st.is_some_and(|s| s != State::Todo) {
                                            t.green_fill
                                        } else {
                                            t.border2
                                        })
                                        .when(st == Some(State::Done), |e| e.bg(t.green_fill))
                                        .when(st == Some(State::Part), |e| {
                                            e.relative()
                                                .overflow_hidden()
                                                .child(div().absolute().left_0().top_0().bottom_0().w(gpui::relative(0.5)).bg(t.green_fill))
                                        })
                                        .flex()
                                        .items_center()
                                        .justify_center()
                                        .tooltip(move |_, cx| ui::tooltip(st_tip.clone(), cx))
                                        .when(st == Some(State::Done), |e| e.child(icon("check", 10., gpui::white()))),
                                ),
                        )
                        .into_any_element()
                };
                match grow {
                    Some(k) => div()
                        .child(row)
                        .with_spring(
                            ElementId::Name(format!("xgrow·{}·{}", r.path, grew.as_ref().map_or(0, |g| g.1)).into()),
                            SpringAnimation::new(theme::GLIDE).to(1.0f32).from(-0.18 * k.min(10) as f32),
                            |el, p| el.opacity(p.clamp(0., 1.)),
                        )
                        .into_any_element(),
                    None => row,
                }
            });
        let m1 = me.clone();
        let (m2, m3) = (me.clone(), me.clone());
        let dirs: Vec<String> = {
            let mut out = vec![];
            fn walk(d: &Dir, out: &mut Vec<String>) {
                for x in &d.dirs {
                    out.push(x.path.clone());
                    walk(x, out);
                }
            }
            walk(&tree, &mut out);
            out
        };
        let dirs2 = dirs.clone();
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(
                div()
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(u(12.))
                    .min_h(u(56.))
                    .py(u(8.))
                    .pr(u(12.))
                    .pl(u(16.))
                    .border_b_1()
                    .border_color(t.border)
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .child(div().font_weight(FontWeight::SEMIBOLD).text_size(u(BASE)).child("Files"))
                            .child(
                                div()
                                    .text_size(u(SM))
                                    .text_color(t.fg3)
                                    .child(ui::plural(d.review.files.len(), "changed file")),
                            ),
                    )
                    .child(
                        btn("files-close", Kind::Icon)
                            .tip("Hide the files")
                            .child(icon("x", 15., t.fg2))
                            .click(move |_, _, cx| {
                                m1.update(cx, |this, cx| {
                                    this.show_files = false;
                                    cx.notify()
                                })
                            }),
                    ),
            )
            .child(
                div()
                    .id("files-scroll")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.files_scroll)
                    .pb(u(24.))
                    .text_size(u(BASE))
                    .when(!dirs.is_empty(), |e| {
                        e.child(
                            div()
                                .flex()
                                .justify_end()
                                .gap(px(2.))
                                .px(u(8.))
                                .pb(px(2.))
                                .child(
                                    btn("files-fold", Kind::Icon)
                                        .tip("Fold every folder")
                                        .with(|d| d.size(u(28.)))
                                        .child(icon("fold-all", 14., t.fg2))
                                        .click(move |_, _, cx| {
                                            m2.update(cx, |this, cx| {
                                                this.files_grew = None;
                                                this.files_open = dirs2.iter().map(|d| format!("closed:{d}")).collect();
                                                cx.notify()
                                            })
                                        }),
                                )
                                .child(
                                    btn("files-unfold", Kind::Icon)
                                        .tip("Unfold every folder")
                                        .with(|d| d.size(u(28.)))
                                        .child(icon("up-down", 14., t.fg2))
                                        .click(move |_, _, cx| {
                                            m3.update(cx, |this, cx| {
                                                this.files_grew = None;
                                                this.files_open.clear();
                                                cx.notify()
                                            })
                                        }),
                                ),
                        )
                    })
                    .children(list),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_first_by_name_a_lone_chain_as_one() {
        let paths: Vec<String> = ["src/b.ts", "src/a10.ts", "src/a9.ts", "README.md", "apps/x/y/z.ts", "Src2/q.ts"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let t = file_tree(&paths);
        assert_eq!(
            t.dirs.iter().map(|d| d.name.as_str()).collect::<Vec<_>>(),
            ["apps/x/y", "src", "Src2"]
        );
        assert_eq!(t.dirs[1].files, ["src/a9.ts", "src/a10.ts", "src/b.ts"]);
        assert_eq!(t.files, ["README.md"]);
        let rows = rows_of(&t, &|p| p != "src", 0);
        assert_eq!(
            rows.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(),
            ["apps/x/y", "z.ts", "src", "Src2", "q.ts", "README.md"]
        );
    }
}

/// A chevron that turns down as its folder opens, on a spring (.xchev).
pub fn chevron(id: ElementId, open: bool, size: f32, color: gpui::Hsla) -> impl IntoElement {
    gpui::svg()
        .path(crate::assets::icon("chevron-right"))
        .size(u(size))
        .flex_none()
        .text_color(color)
        .with_spring(id, SpringAnimation::new(theme::SPRING).to(open), |el, p| {
            el.with_transformation(gpui::Transformation::rotate(gpui::radians(p.0 * std::f32::consts::FRAC_PI_2)))
        })
}

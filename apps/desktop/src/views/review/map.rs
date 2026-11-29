//! The map, as the web app's (apps/local/app/ui/Review.tsx#MapView): each flow drawn as its tree, only the nodes the change touches and
//! the ones above them, against the changed files. A cell counts the changes a node explains in a file: filled when one links by
//! symbol, outlined when only by path, green once reviewed; the code no node explains has its own row. Its head row, its first column
//! and its foot stay in view as it scrolls, as the web's sticky cells do.

use super::derive::{State, changes_of, count, state_of};
use super::{LOOSE, ReviewView, empty, tint};
use crate::store::Mode;
use crate::theme::{self, MD, SM, Theme, XS, u};
use crate::ui::{self, icon};
use crate::views::changes::Change;
use crate::views::tree::{self, Decor};
use gpui::{
    AnyElement, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement, Styled, Window,
    div, prelude::FluentBuilder, px,
};
use std::collections::{HashMap, HashSet};

/// A row of the map: a flow's head, one of its nodes, or the code no node explains.
enum Row {
    Doc {
        path: String,
        title: String,
        keys: Vec<String>,
    },
    Node {
        doc: String,
        g: tree::Group,
        decor: Decor,
        rel: bool,
        unbacked: bool,
        name: String,
    },
    Loose,
}

impl ReviewView {
    pub(super) fn map_view(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(c) = self.ctx(cx) else { return div().into_any_element() };
        let d = c.d.clone();
        let rank: HashMap<&str, usize> = d.rows.iter().enumerate().map(|(i, r)| (r.path.as_str(), i)).collect();
        let mut shown: Vec<_> = d
            .views
            .iter()
            .filter(|v| !v.changed.is_empty() || !v.links.is_empty())
            .cloned()
            .collect();
        shown.sort_by_key(|v| rank.get(v.doc.path.as_str()).copied().unwrap_or(usize::MAX));
        let files = &d.review.files;
        let help = self.view_help(
            "map",
            "Which part of each flow explains which changed file. Rows are the nodes of the flows this change touches, with the nodes above them; columns are the changed files; a number counts the changes that node explains in that file.",
            &[
                "Read down a file's column: the flows its changes belong to. A file under many nodes is doing many things.",
                "Read along a node's row: the code that part of the flow touches.",
                "The last row is code no node explains: each wants a node, or an answer in Flags.",
                "Press a number to review those changes; it turns green as you check them.",
            ],
            t,
            cx,
        );
        if files.is_empty() || shown.is_empty() {
            return div()
                .size_full()
                .flex()
                .flex_col()
                .child(empty(
                    "grid",
                    "Nothing to map",
                    Some(
                        div()
                            .child(format!(
                                "The map puts each flow's nodes against the files they explain. This change has {} to map.",
                                if files.is_empty() { "no code" } else { "no flow nodes" }
                            ))
                            .into_any_element(),
                    ),
                    t,
                ))
                .into_any_element();
        }
        // Each cell: the hunks a node explains in a file, and whether one links by symbol
        let mut cells: HashMap<(String, String, String), (Vec<i64>, bool)> = HashMap::new();
        for l in &d.review.links {
            let c = cells.entry((l.doc.clone(), l.node.clone(), l.file.clone())).or_default();
            if !c.0.contains(&l.hunk) {
                c.0.push(l.hunk);
            }
            c.1 |= l.by == "symbol";
        }
        let linked: HashSet<Change> = d.review.links.iter().filter_map(|l| d.u.of(&l.file, l.hunk)).collect();
        let loose_by: Vec<Vec<Change>> = files
            .iter()
            .enumerate()
            .map(|(i, f)| changes_of(i, f).into_iter().filter(|x| !linked.contains(x)).collect())
            .collect();
        let marked = |cs: &[Change]| cs.iter().all(|x| d.u.mark(*x).is_some_and(|m| c.marks.contains(m)));
        let mut rows: Vec<Row> = vec![];
        for v in &shown {
            let rel: HashSet<String> =
                v.m.order
                    .iter()
                    .filter(|id| v.changed.contains(id) || v.links.iter().any(|l| &l.node == *id))
                    .cloned()
                    .collect();
            let keep = |id: &str| rel.iter().any(|x| x == id || x.starts_with(&format!("{id}.")));
            rows.push(Row::Doc {
                path: v.doc.path.clone(),
                title: v.doc.title.clone(),
                keys: d.u.doc.get(&v.doc.path).cloned().unwrap_or_default(),
            });
            for g in tree::groups(&v.m.tree, &HashSet::new(), Some(&keep)) {
                let st = state_of(d.u.node.get(&format!("{}#{}", v.doc.path, g.id)).map(|v| v.as_slice()), &c.marks);
                rows.push(Row::Node {
                    doc: v.doc.path.clone(),
                    decor: Decor {
                        state: (st == Some(State::Done)).then_some(State::Done),
                        changed: v.changed.contains(&g.id),
                        codes: usize::from(v.links.iter().any(|l| l.node == g.id)),
                        ..Decor::default()
                    },
                    rel: rel.contains(&g.id),
                    unbacked: v.flags.get(&g.id).is_some_and(|fs| fs.iter().any(|f| f.kind == "unbacked")),
                    name: v.m.name(&g.id).to_string(),
                    g,
                });
            }
        }
        if loose_by.iter().any(|l| !l.is_empty()) {
            rows.push(Row::Loose);
        }
        let space = theme::prefs(cx).space;
        let (left_w, col_w, head_h, foot_h) = (380., 100., 64., 36.);
        let node_h = 30. * space;
        let height = |r: &Row| match r {
            Row::Doc { .. } => 44.,
            Row::Node { .. } => node_h,
            Row::Loose => 36.,
        };
        let off = self.map_scroll.offset();
        let (ox, oy) = (f32::from(off.x) / theme::zoom(), f32::from(off.y) / theme::zoom());
        let me = cx.entity();
        let pick = move |doc: String, node: Option<String>, file: Option<String>, hunk: Option<usize>, cx: &mut gpui::App| {
            me.update(cx, |this, cx| {
                this.ws.update(cx, |w, cx| {
                    w.patch(
                        |r| {
                            r.mode = Mode::Split;
                            r.doc = Some(doc);
                            r.node = node;
                            r.file = file;
                            r.hunk = hunk;
                        },
                        cx,
                    )
                })
            })
        };
        let pill = |id: String, n: usize, kind: &str| {
            let (bg, fg, edge) = match kind {
                "symbol" => (t.accent_fill, gpui::white(), None),
                "path" => (t.accent_soft, t.accent, Some(theme::fade(t.accent, 0.45))),
                "done" => (t.green_fill, gpui::white(), None),
                _ => (t.amber_soft, t.amber, Some(theme::fade(t.amber_fill, 0.6))),
            };
            let over = theme::mix(bg, t.fg, 0.9);
            let b = tint(ElementId::Name(id.into()), bg, over, fg)
                .with(|d| {
                    d.min_w(u(28.))
                        .h(u(22.))
                        .px(u(8.))
                        .justify_center()
                        .rounded_full()
                        .text_size(u(SM))
                        .font_weight(FontWeight::SEMIBOLD)
                })
                .child(n.to_string());
            match edge {
                Some(e) => b.edge(e, e),
                None => b,
            }
        };
        // The body: the cells, scrolling both ways
        let mut body = div().flex().flex_col().w(u(col_w * files.len() as f32));
        for r in &rows {
            let h = height(r);
            let row = div().flex().h(u(h)).flex_none();
            body = body.child(match r {
                Row::Doc { .. } => row.border_t_1().border_color(t.border).bg(t.bg2).into_any_element(),
                Row::Node { doc, g, name, .. } => row
                    .children(files.iter().enumerate().map(|(i, f)| {
                        let cell = div()
                            .w(u(col_w))
                            .h_full()
                            .flex_none()
                            .flex()
                            .items_center()
                            .justify_center()
                            .border_l_1()
                            .border_color(theme::fade(t.border, 0.55));
                        match cells.get(&(doc.clone(), g.id.clone(), f.path.clone())) {
                            Some((hunks, symbol)) => {
                                let cs: Vec<Change> = hunks.iter().filter_map(|h| d.u.of(&f.path, *h)).collect();
                                let kind = if marked(&cs) {
                                    "done"
                                } else if *symbol {
                                    "symbol"
                                } else {
                                    "path"
                                };
                                let (doc, node, file, first) = (doc.clone(), g.id.clone(), f.path.clone(), hunks.first().copied());
                                let pick = pick.clone();
                                let tip = format!("{name} · {}", f.path);
                                cell.child(
                                    pill(format!("mp·{doc}#{node}·{i}"), hunks.len(), kind)
                                        .tip(tip)
                                        .click(move |_, _, cx| {
                                            pick(
                                                doc.clone(),
                                                Some(node.clone()),
                                                Some(file.clone()),
                                                first.and_then(|h| usize::try_from(h).ok()),
                                                cx,
                                            )
                                        }),
                                )
                            }
                            None => cell,
                        }
                    }))
                    .into_any_element(),
                Row::Loose => row
                    .border_t_1()
                    .border_color(t.border)
                    .children(files.iter().enumerate().map(|(i, f)| {
                        let l = &loose_by[i];
                        let cell = div()
                            .w(u(col_w))
                            .h_full()
                            .flex_none()
                            .flex()
                            .items_center()
                            .justify_center()
                            .border_l_1()
                            .border_color(theme::fade(t.border, 0.55));
                        if l.is_empty() {
                            return cell;
                        }
                        let kind = if marked(l) { "done" } else { "warn" };
                        let (file, first) = (f.path.clone(), l[0].hunk);
                        let pick = pick.clone();
                        cell.child(
                            pill(format!("mp·loose·{i}"), l.len(), kind)
                                .click(move |_, _, cx| pick(LOOSE.into(), None, Some(file.clone()), first, cx)),
                        )
                    }))
                    .into_any_element(),
            });
        }
        // The first column: each flow's head, its nodes as a tree, the loose code's row
        let mut left = div().flex().flex_col().w(u(left_w)).relative().top(u(oy));
        for r in &rows {
            let h = height(r);
            left = left.child(match r {
                Row::Doc { path, title, keys } => {
                    let (pick, p) = (pick.clone(), path.clone());
                    div()
                        .h(u(h))
                        .flex()
                        .items_end()
                        .gap(u(12.))
                        .px(u(16.))
                        .pb(u(8.))
                        .border_t_1()
                        .border_color(t.border)
                        .bg(t.bg2)
                        .text_size(u(SM))
                        .child(
                            div()
                                .id(ElementId::Name(format!("md·{path}").into()))
                                .text_size(u(MD))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(t.fg)
                                .cursor_pointer()
                                .hover(|s| s.underline())
                                .on_click(move |_, _, cx| pick(p.clone(), None, None, None, cx))
                                .child(title.clone()),
                        )
                        .child(div().font_family(theme::MONO).text_color(t.fg3).truncate().child(path.clone()))
                        .when(!keys.is_empty(), |e| {
                            e.child(
                                div()
                                    .flex_none()
                                    .text_color(t.fg3)
                                    .child(format!("{}/{} reviewed", count(keys, &c.marks), keys.len())),
                            )
                        })
                        .into_any_element()
                }
                Row::Node {
                    doc,
                    g,
                    decor,
                    rel,
                    unbacked,
                    ..
                } => {
                    let (pick, doc2, id) = (pick.clone(), doc.clone(), g.id.clone());
                    div()
                        .id(ElementId::Name(format!("mrow·{doc}#{}", g.id).into()))
                        .relative()
                        .h(u(h))
                        .bg(t.surface)
                        .cursor_pointer()
                        .hover(|s| s.bg(t.bg2))
                        .on_click(move |_, _, cx| pick(doc2.clone(), Some(id.clone()), None, None, cx))
                        .when(!rel, |e| e.opacity(0.75))
                        .child(tree::tree_line(
                            ElementId::Name(format!("ml·{doc}#{}", g.id).into()),
                            g,
                            decor,
                            Some(30.),
                            t,
                            cx,
                        ))
                        .when(*unbacked, |e| {
                            e.child(
                                div()
                                    .id(ElementId::Name(format!("mub·{doc}#{}", g.id).into()))
                                    .absolute()
                                    .right(u(10.))
                                    .top(u(12.))
                                    .size(u(8.))
                                    .rounded_full()
                                    .bg(t.amber_fill)
                                    .tooltip(|_, cx| ui::tooltip("Changed with no code behind it".into(), cx)),
                            )
                        })
                        .into_any_element()
                }
                Row::Loose => {
                    let pick = pick.clone();
                    div()
                        .id("mloose")
                        .h(u(h))
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .px(u(16.))
                        .border_t_1()
                        .border_color(t.border)
                        .bg(t.surface)
                        .text_color(t.amber)
                        .text_size(u(MD))
                        .font_weight(FontWeight::MEDIUM)
                        .cursor_pointer()
                        .on_click(move |_, _, cx| pick(LOOSE.into(), None, None, None, cx))
                        .child(icon("alert", 13., t.amber))
                        .child("Code no node explains")
                        .into_any_element()
                }
            });
        }
        // The head row: each file's folder above its name
        let head = div().flex().relative().left(u(ox)).children(files.iter().map(|f| {
            let (dir, name) = match f.path.rfind('/') {
                Some(i) => (f.path[..i].to_string(), f.path[i + 1..].to_string()),
                None => (String::new(), f.path.clone()),
            };
            let short: Vec<&str> = dir.split('/').collect();
            let d2 = short[short.len().saturating_sub(2)..].join("/");
            let tip: gpui::SharedString = f.path.clone().into();
            div()
                .id(ElementId::Name(format!("mh·{}", f.path).into()))
                .w(u(col_w))
                .h(u(head_h))
                .flex_none()
                .flex()
                .flex_col()
                .justify_end()
                .px(u(8.))
                .pb(u(12.))
                .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
                .child(
                    div()
                        .truncate()
                        .text_center()
                        .font_family(theme::MONO)
                        .text_size(u(XS))
                        .text_color(t.fg3)
                        .child(if d2.is_empty() { " ".to_string() } else { d2 }),
                )
                .child(
                    div()
                        .truncate()
                        .text_center()
                        .font_family(theme::MONO)
                        .text_size(u(SM))
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(t.fg)
                        .child(name),
                )
        }));
        // The foot: how much of each file is reviewed
        let foot = div().flex().relative().left(u(ox)).children(files.iter().enumerate().map(|(i, f)| {
            let keys: Vec<String> = changes_of(i, f).into_iter().filter_map(|x| d.u.mark(x).cloned()).collect();
            let k = count(&keys, &c.marks);
            let ok = k == keys.len();
            div()
                .w(u(col_w))
                .h(u(foot_h))
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .text_size(u(SM))
                .text_color(if ok { t.green } else { t.fg2 })
                .when(ok, |e| e.font_weight(FontWeight::SEMIBOLD))
                .child(format!("{k}/{}", keys.len()))
        }));
        let legend = div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(u(8.))
            .mb(u(16.))
            .text_size(u(SM))
            .text_color(t.fg2)
            .child(pill("lg-symbol".into(), 2, "symbol"))
            .child("by symbol")
            .child(pill("lg-path".into(), 1, "path"))
            .child("by path")
            .child(pill("lg-done".into(), 1, "done"))
            .child("reviewed")
            .child(pill("lg-warn".into(), 1, "warn"))
            .child("no node");
        let corner = div()
            .absolute()
            .top_0()
            .left_0()
            .w(u(left_w))
            .h(u(head_h))
            .flex()
            .items_end()
            .pl(u(16.))
            .pb(u(12.))
            .bg(t.bg2)
            .border_r_1()
            .border_b_1()
            .border_color(t.border)
            .text_size(u(MD))
            .text_color(t.fg3)
            .child(format!("{} · {}", ui::plural(shown.len(), "flow"), ui::plural(files.len(), "file")));
        let grid = div()
            .flex_1()
            .min_h_0()
            .relative()
            .border_1()
            .border_color(t.border)
            .rounded(u(theme::RADIUS_L))
            .bg(t.surface)
            .overflow_hidden()
            .child(
                div()
                    .id("map-body")
                    .absolute()
                    .top(u(head_h))
                    .left(u(left_w))
                    .right_0()
                    .bottom(u(foot_h))
                    .overflow_scroll()
                    .track_scroll(&self.map_scroll)
                    .child(body),
            )
            .child(
                div()
                    .absolute()
                    .top(u(head_h))
                    .left_0()
                    .w(u(left_w))
                    .bottom(u(foot_h))
                    .overflow_hidden()
                    .border_r_1()
                    .border_color(t.border)
                    .child(left),
            )
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left(u(left_w))
                    .right_0()
                    .h(u(head_h))
                    .overflow_hidden()
                    .bg(t.bg2)
                    .border_b_1()
                    .border_color(t.border)
                    .child(head),
            )
            .child(corner)
            .child(
                div()
                    .absolute()
                    .bottom_0()
                    .left(u(left_w))
                    .right_0()
                    .h(u(foot_h))
                    .overflow_hidden()
                    .bg(t.bg2)
                    .border_t_1()
                    .border_color(t.border)
                    .child(foot),
            )
            .child(
                div()
                    .absolute()
                    .bottom_0()
                    .left_0()
                    .w(u(left_w))
                    .h(u(foot_h))
                    .flex()
                    .items_center()
                    .pl(u(16.))
                    .bg(t.bg2)
                    .border_t_1()
                    .border_r_1()
                    .border_color(t.border)
                    .text_size(u(SM))
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(t.fg2)
                    .child("Reviewed"),
            );
        let _ = window;
        div()
            .size_full()
            .flex()
            .flex_col()
            .pt(u(20.))
            .px(u(16.))
            .pb(u(24.))
            .child(help)
            .child(legend)
            .child(grid)
            .into_any_element()
    }

    /// What a view is for and how to use it, in a block that folds away and stays folded (Review.tsx#ViewHelp).
    pub(super) fn view_help(&self, id: &str, what: &str, steps: &[&str], t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let key = format!("treefy:help:{id}");
        let open = theme::prefs(cx).kept.get(&key).and_then(|v| v.as_bool()).unwrap_or(true);
        div()
            .w_full()
            .flex()
            .justify_center()
            .mb(u(16.))
            .child(
                div()
                    .w_full()
                    .max_w(u(1100.))
                    .px(u(16.))
                    .py(u(12.))
                    .border_1()
                    .border_color(t.border)
                    .rounded(u(theme::RADIUS))
                    .bg(t.bg2)
                    .text_color(t.fg2)
                    .text_size(u(MD))
                    .line_height(gpui::relative(1.55))
                    .child(
                        div()
                            .id(ElementId::Name(format!("help·{id}").into()))
                            .flex()
                            .items_center()
                            .gap(u(6.))
                            .cursor_pointer()
                            .text_color(t.fg)
                            .font_weight(FontWeight::MEDIUM)
                            .on_click(move |_, _, cx| ReviewView::keep(&key, (!open).into(), cx))
                            .child(super::filespane::chevron(
                                ElementId::Name(format!("help-chev·{id}").into()),
                                open,
                                12.,
                                t.fg2,
                            ))
                            .child("What this is, and how to use it"),
                    )
                    .when(open, |e| {
                        e.child(div().mt(u(8.)).mb(u(4.)).child(what.to_string())).child(
                            div()
                                .mt(u(4.))
                                .pl(u(4.))
                                .flex()
                                .flex_col()
                                .gap(px(2.))
                                .children(steps.iter().enumerate().map(|(i, s)| {
                                    div()
                                        .flex()
                                        .gap(u(8.))
                                        .child(div().flex_none().w(u(16.)).child(format!("{}.", i + 1)))
                                        .child(div().flex_1().child(s.to_string()))
                                })),
                        )
                    }),
            )
            .into_any_element()
    }
}

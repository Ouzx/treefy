//! The root tree, as the web app's (apps/local/app/ui/Review.tsx#RootPane): every tree doc in the root tree's order, the ones the change
//! touches lit, each with its progress and a check for all of it and what it attaches; then the code no node explains.

use crate::theme::{self, SM, Theme, u};
use crate::views::review::{LOOSE, ReviewView};
use crate::views::tree::{self, Decor, Geo, Metrics, State};
use derive::{count, share_of, state_of};
use gpui::{
    AnyElement, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement, Styled, div, px,
};
use std::collections::HashSet;
use std::rc::Rc;

use super::derive;

impl ReviewView {
    pub(super) fn root_pane(&mut self, c: &super::Ctx, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let d = c.d.clone();
        let Some(project) = self.ws.read(cx).project.clone() else {
            return div().into_any_element();
        };
        let changed: HashSet<String> = d
            .review
            .docs
            .iter()
            .filter(|x| x.status != "unchanged")
            .map(|x| x.path.clone())
            .collect();
        let explains: HashSet<String> = d
            .review
            .docs
            .iter()
            .filter(|x| x.status == "unchanged")
            .map(|x| x.path.clone())
            .collect();
        let attach: Vec<(String, Vec<String>)> = project
            .catalog
            .flows
            .iter()
            .map(|f| (f.path.clone(), f.attach.iter().map(|a| a.doc.clone()).collect()))
            .collect();
        let lit = tree::leads(&attach, &changed.union(&explains).cloned().collect());
        let marks = c.marks.clone();
        let me = cx.entity();
        let kind = |row: &tree::OutlineRow| -> &'static str {
            if changed.contains(&row.path) {
                "chg"
            } else if explains.contains(&row.path) {
                "code"
            } else if lit.contains(&row.path) {
                "lit"
            } else {
                ""
            }
        };
        let done = |row: &tree::OutlineRow| state_of(d.sub.get(&row.path).map(|v| v.as_slice()), &marks) == Some(State::Done);
        let m1 = me.clone();
        let mut side = |row: &tree::OutlineRow| -> Option<AnyElement> {
            let keys = d.sub.get(&row.path).cloned().unwrap_or_default();
            let st = state_of(Some(&keys), &marks)?;
            let m = m1.clone();
            let title = row.title.clone();
            let n = (st != State::Done).then(|| {
                div()
                    .text_size(u(SM))
                    .text_color(t.fg3)
                    .child(format!("{}/{}", count(&keys, &marks), keys.len()))
            });
            let ks = keys.clone();
            Some(
                div()
                    .flex()
                    .items_center()
                    .gap(u(4.))
                    .children(n)
                    .child(tree::check_button(
                        ElementId::Name(format!("root·ck·{}", row.path).into()),
                        st,
                        share_of(Some(&keys), &marks),
                        16.,
                        &format!("everything in {title}"),
                        t,
                        move |_, cx| m.update(cx, |this, cx| this.check(ks.clone(), st != State::Done, "tree", cx)),
                    ))
                    .into_any_element(),
            )
        };
        let m2 = me.clone();
        let open: Rc<dyn Fn(&str, &mut gpui::Window, &mut gpui::App)> =
            Rc::new(move |p: &str, _, cx| m2.update(cx, |this, cx| this.open_doc(p.to_string(), cx)));
        let rows = tree::outline_rows("root", &d.rows, c.path.as_deref(), &kind, &done, &mut side, open, t, cx);
        let loose = (!d.u.loose.is_empty()).then(|| {
            let st = state_of(Some(&d.u.loose), &marks);
            let sel = c.path.as_deref() == Some(LOOSE);
            let m = Metrics::of(theme::prefs(cx).tree == "classic", true, cx);
            let geo = Geo {
                depth: 0,
                guides: &[],
                last: None,
                kids: false,
                open: true,
                diff: None,
            };
            let dec = Decor {
                state: (st == Some(State::Done)).then_some(State::Done),
                ..Decor::default()
            };
            let (m3, m4) = (me.clone(), me.clone());
            let keys = d.u.loose.clone();
            let done_all = st == Some(State::Done);
            div()
                .id("root·loose")
                .group("grp")
                .relative()
                .mt(u(12.))
                .cursor_pointer()
                .on_click(move |_, _, cx| m3.update(cx, |this, cx| this.open_doc(LOOSE.into(), cx)))
                .child(
                    div()
                        .relative()
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .min_h(u(m.lh))
                        .pl(u(m.gut + m.tw + 3.))
                        .pr(u(8.))
                        .text_size(u(theme::MD))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .text_color(t.amber)
                                .font_weight(FontWeight::MEDIUM)
                                .child("Code no node explains"),
                        )
                        .when(!done_all, |e| {
                            e.child(
                                div()
                                    .text_size(u(SM))
                                    .text_color(t.fg3)
                                    .child(format!("{}/{}", count(&keys, &marks), keys.len())),
                            )
                        })
                        .when_some(st, |e, st| {
                            let ks = keys.clone();
                            e.child(tree::check_button(
                                "root·ck·loose".into(),
                                st,
                                share_of(Some(&keys), &marks),
                                16.,
                                "the code no node explains",
                                t,
                                move |_, cx| m4.update(cx, |this, cx| this.check(ks.clone(), st != State::Done, "code", cx)),
                            ))
                        }),
                )
                .child(tree::guide_lines(
                    &"root·loose·g".into(),
                    LOOSE,
                    &geo,
                    &dec,
                    Some(if done_all { "done" } else { "warn" }),
                    &m,
                    m.my,
                    t,
                    None,
                ))
                .child(div().absolute().inset_0().when(sel, |e| e.bg(theme::fade(t.accent, 0.09))))
                .when(sel, |e| {
                    e.child(div().absolute().left_0().top_0().bottom_0().w(px(3.)).bg(t.accent))
                })
        });
        div()
            .id("rootpane")
            .size_full()
            .overflow_y_scroll()
            .track_scroll(&self.root_scroll)
            .pt(u(4.))
            .pb(u(24.))
            .child(
                div()
                    .flex()
                    .gap(u(8.))
                    .px(u(16.))
                    .pt(u(12.))
                    .pb(u(8.))
                    .text_size(u(SM))
                    .text_color(t.fg3)
                    .child("Root tree")
                    .child(div().ml_auto().child(d.rows.len().to_string())),
            )
            .child(rows)
            .children(loose)
            .into_any_element()
    }
}

use gpui::prelude::FluentBuilder;

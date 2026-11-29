//! Which of a branch's commits the review shows (R2), as the web app's (apps/local/app/lib/commits.ts, apps/local/app/ui/Commits.tsx):
//! all of them, one, or a range; ⇧C opens the list. A press picks one, shift and a press stretch the pick from the last one picked; the
//! flows, flags and marks follow, the marks the branch's own.

use crate::types::Commit;

/// The commits a pick names, as places in a branch's commits, first to last: one, or a range; None for all of them, or a pick of none
/// here (commits.ts#picked).
pub fn picked(pick: Option<&str>, base: &str, list: &[Commit]) -> Option<(usize, usize)> {
    let pick = pick?;
    let at = |rev: &str| list.iter().position(|c| c.rev == rev);
    let Some((from, to)) = pick.split_once("..") else {
        return at(pick).map(|i| (i, i));
    };
    let first = if from == base { Some(0) } else { at(from).map(|i| i + 1) };
    Some((first?, at(to)?))
}

/// The pick a run of a branch's commits makes, a to b either way: one commit by itself, else from the one before the first (or the
/// base) to the last (commits.ts#pickOf).
pub fn pick_of(a: usize, b: usize, base: &str, list: &[Commit]) -> String {
    let (i, j) = (a.min(b), a.max(b));
    if i == j {
        list[i].rev.clone()
    } else {
        format!("{}..{}", if i > 0 { &list[i - 1].rev } else { base }, list[j].rev)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(rev: &str) -> Commit {
        Commit {
            rev: rev.into(),
            short: rev.into(),
            subject: rev.into(),
            author: "a".into(),
            date: "2026-11-28T10:00:00Z".into(),
        }
    }

    #[test]
    fn pick_of_one_commit_or_a_range_from_the_one_before_its_first() {
        let list = [c("c1"), c("c2"), c("c3")];
        assert_eq!(
            [pick_of(1, 1, "b", &list), pick_of(0, 2, "b", &list), pick_of(2, 1, "b", &list)],
            ["c2", "b..c3", "c1..c3"]
        );
    }

    #[test]
    fn picked_back_as_the_commits_it_holds() {
        let list = [c("c1"), c("c2"), c("c3")];
        assert_eq!(picked(None, "b", &list), None);
        assert_eq!(picked(Some("c2"), "b", &list), Some((1, 1)));
        assert_eq!(picked(Some("b..c3"), "b", &list), Some((0, 2)));
        assert_eq!(picked(Some("c1..c3"), "b", &list), Some((1, 2)));
        assert_eq!(picked(Some("x..c3"), "b", &list), None);
        assert_eq!(picked(Some("zz"), "b", &list), None);
    }
}

// Drawn (Commits.tsx)

use crate::api::{enc, of};
use crate::theme::{self, BASE, SM, Theme, XS, u};
use crate::ui::{self, icon};
use crate::views::review::{ReviewView, tint};
use gpui::{
    AnyElement, AppContext, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement,
    Styled, Window, div, prelude::FluentBuilder,
};

impl ReviewView {
    /// Which of a branch's commits the review shows, a switch beside its name; its list a menu, the commits picked checked (⇧C).
    pub(super) fn commits_picker(&mut self, entry: &str, t: &Theme, _window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let key = format!("{}\u{0}{entry}", self.ws.read(cx).name);
        if !self.picks.contains_key(&key) {
            self.picks.insert(key.clone(), (String::new(), vec![]));
            let (server, name) = (self.ws.read(cx).server.clone(), self.ws.read(cx).name.clone());
            let path = format!("/api/picks?{}&entry={}", of(&name), enc(entry));
            let k = key.clone();
            let job = cx.background_spawn(async move { server.get::<crate::types::Picks>(&path) });
            cx.spawn(async move |this, cx| {
                if let Ok(p) = job.await {
                    this.update(cx, |this, cx| {
                        this.picks.insert(k, (p.base, p.commits));
                        cx.notify()
                    })
                    .ok();
                }
            })
            .detach();
        }
        let (base, list) = self.picks.get(&key).cloned().unwrap_or_default();
        if list.len() < 2 {
            return div().into_any_element();
        }
        let route = self.ws.read(cx).route.commits.clone();
        let sel = picked(route.as_deref(), &base, &list);
        let n = list.len();
        let label = match sel {
            Some((a, b)) if a == b => format!("Commit {} of {n}", a + 1),
            Some((a, b)) => format!("Commits {}–{} of {n}", a + 1, b + 1),
            None => format!("All {n} commits"),
        };
        let open = self.picker;
        let me = cx.entity();
        let m1 = me.clone();
        let button = tint(
            "commits-btn",
            if sel.is_some() { t.accent_soft } else { theme::fade(t.hover, 0.) },
            if sel.is_some() { t.accent_soft } else { t.hover },
            if sel.is_some() { t.accent } else { t.fg2 },
        )
        .tip("Pick the commits to review (⇧C)")
        .with(|d| {
            d.h(gpui::px(24.) * theme::zoom())
                .px(u(8.))
                .rounded(u(theme::RADIUS_S))
                .text_size(u(SM))
                .font_weight(FontWeight::NORMAL)
        })
        .child(icon("commit", 13., if sel.is_some() { t.accent } else { t.fg2 }))
        .child(label)
        .child(icon("up-down", 12., t.fg3))
        .click(move |_, _, cx| {
            m1.update(cx, |this, cx| {
                this.picker = !this.picker;
                cx.notify()
            })
        });
        let menu = open.then(|| {
            let choose = |commits: Option<String>, me: gpui::Entity<ReviewView>, cx: &mut gpui::App| {
                me.update(cx, |this, cx| {
                    this.picker = false;
                    this.ws.update(cx, |w, cx| {
                        w.patch(
                            |r| {
                                r.commits = commits;
                                r.doc = None;
                                r.node = None;
                                r.file = None;
                                r.hunk = None;
                            },
                            cx,
                        )
                    });
                })
            };
            let row = |id: ElementId, on: bool| {
                div()
                    .id(id)
                    .w_full()
                    .flex()
                    .items_center()
                    .gap(u(12.))
                    .px(u(12.))
                    .py(u(8.))
                    .rounded(u(theme::RADIUS_S))
                    .text_size(u(BASE))
                    .cursor_pointer()
                    .when(on, |e| e.bg(t.hover))
                    .hover(|e| e.bg(t.hover))
                    .active(|e| e.bg(t.active))
            };
            let m2 = me.clone();
            let mut items: Vec<AnyElement> = vec![
                row("cpick-all".into(), sel.is_none())
                    .on_click(move |_, _, cx| choose(None, m2.clone(), cx))
                    .child(
                        div()
                            .w(u(24.))
                            .flex()
                            .justify_center()
                            .when(sel.is_none(), |e| e.child(icon("check", 13., t.fg))),
                    )
                    .child(div().flex_1().child("All commits"))
                    .child(div().text_color(t.fg3).child(n.to_string()))
                    .into_any_element(),
                div()
                    .px(u(12.))
                    .pt(u(8.))
                    .pb(u(4.))
                    .text_size(u(SM))
                    .text_color(t.fg3)
                    .child("One, or shift and another for a range")
                    .into_any_element(),
            ];
            for (k, c) in list.iter().enumerate() {
                let on = sel.is_some_and(|(a, b)| k >= a && k <= b);
                let (m3, base, list) = (me.clone(), base.clone(), list.clone());
                items.push(
                    row(ElementId::NamedInteger("cpick".into(), k as u64), on)
                        .on_click(move |ev, _, cx| {
                            let more = ev.modifiers().shift;
                            let from = m3.read(cx).anchor.filter(|_| more).unwrap_or(k);
                            if !more {
                                m3.update(cx, |this, _| this.anchor = Some(k));
                            }
                            choose(Some(pick_of(from, k, &base, &list)), m3.clone(), cx)
                        })
                        .child(
                            div()
                                .size(u(20.))
                                .flex_none()
                                .rounded_full()
                                .flex()
                                .items_center()
                                .justify_center()
                                .bg(if on { t.accent_fill } else { t.hover })
                                .text_color(if on { gpui::white() } else { t.fg2 })
                                .text_size(u(XS))
                                .font_weight(FontWeight::SEMIBOLD)
                                .map(|e| {
                                    if on {
                                        e.child(icon("check", 13., gpui::white()))
                                    } else {
                                        e.child((k + 1).to_string())
                                    }
                                }),
                        )
                        .child(div().flex_1().min_w_0().child(div().truncate().child(c.subject.clone())).child(
                            div().truncate().text_size(u(SM)).text_color(t.fg3).child(format!(
                                "{} · {} · {}",
                                c.short,
                                c.author,
                                ui::ago(&c.date)
                            )),
                        ))
                        .into_any_element(),
                );
            }
            let m4 = me.clone();
            gpui::deferred(
                gpui::anchored().snap_to_window_with_margin(u(8.)).child(ui::opening(
                    "commits-menu-open",
                    ui::panel(t)
                        .id("commits-menu")
                        .occlude()
                        .on_mouse_down_out(move |_, _, cx| {
                            m4.update(cx, |this, cx| {
                                this.picker = false;
                                cx.notify()
                            })
                        })
                        .mt(u(30.))
                        .font_weight(FontWeight::NORMAL)
                        .text_size(u(BASE))
                        .w(u(440.))
                        .max_h(u(420.))
                        .overflow_y_scroll()
                        .p(u(8.))
                        .flex()
                        .flex_col()
                        .children(items),
                )),
            )
            .with_priority(1)
        });
        div().relative().flex().child(button).children(menu).into_any_element()
    }
}

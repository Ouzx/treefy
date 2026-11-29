//! A branch's rounds (R1), as the web app's (apps/local/app/ui/Rounds.tsx): a chip for each revision you marked at, and now. A press
//! diffs it with now; shift and a press on another diffs the two, in a sheet; what came only with the base, as a rebase brings it, is
//! gray.

use crate::api::{enc, of};
use crate::theme::{self, LG, MD, SM, Theme, u};
use crate::types::{Marked, Review, Target};
use crate::ui::{self, Kind, btn, icon};
use crate::views::review::{ReviewView, derive, tint};
use gpui::{
    AnimationExt, AnyElement, AppContext, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement,
    StatefulInteractiveElement, Styled, div, prelude::FluentBuilder, px,
};
use std::collections::{BTreeMap, HashMap, HashSet};

/// The revisions of a branch you marked at, oldest first, each with when you last marked at it, the one on screen apart
/// (Rounds.tsx#roundsOf).
pub fn rounds_of(marked: &BTreeMap<String, Marked>, now: &str) -> Vec<(String, String)> {
    let mut at: HashMap<&str, &str> = HashMap::new();
    for m in marked.values() {
        if !m.rev.is_empty() && m.rev != now && !m.rev.contains(',') && at.get(m.rev.as_str()).is_none_or(|a| *a < m.at.as_str()) {
            at.insert(&m.rev, &m.at);
        }
    }
    let mut out: Vec<(String, String)> = at.into_iter().map(|(r, a)| (r.to_string(), a.to_string())).collect();
    out.sort_by(|a, b| a.1.cmp(&b.1));
    out
}

impl ReviewView {
    /// The chips of a branch's rounds, after the counts (Rounds.tsx#Rounds).
    pub(super) fn rounds(&mut self, review: &Review, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        if !matches!(review.target, Target::Branch { .. }) {
            return None;
        }
        let now = self.rev_now(cx);
        let marked = self
            .ws
            .read(cx)
            .active()
            .and_then(|e| self.ws.read(cx).reviewed.get(&e).map(|r| r.marked.clone()))?;
        let rounds = rounds_of(&marked, &now);
        if rounds.is_empty() {
            return None;
        }
        let me = cx.entity();
        let mut row = div()
            .id("rounds")
            .flex()
            .flex_wrap()
            .items_center()
            .gap(u(4.))
            .tooltip(|_, cx| {
                ui::tooltip(
                    "Your rounds of this branch: press one to see what changed since; shift and press another to diff the two".into(),
                    cx,
                )
            })
            .child(div().text_color(t.fg3).child("rounds"));
        for (rev, at) in &rounds {
            let on = self.pair.as_ref().is_some_and(|(a, b)| a == rev || b == rev);
            let (m, rev2, now2, rounds2) = (me.clone(), rev.clone(), now.clone(), rounds.clone());
            row = row.child(
                tint(
                    ElementId::Name(format!("round·{rev}").into()),
                    if on { t.amber_soft } else { t.surface },
                    if on { t.amber_soft } else { t.surface },
                    if on { t.amber } else { t.fg2 },
                )
                .edge(if on { t.amber_fill } else { t.border }, t.amber_fill)
                .with(|d| d.h(u(22.)).px(u(8.)).gap(u(4.)).rounded_full().text_size(u(SM)))
                .child(div().size(u(6.)).rounded_full().bg(if on { t.amber } else { t.fg2 }).opacity(0.7))
                .child(ui::ago(at))
                .child(div().font_family(theme::MONO).child(rev.chars().take(7).collect::<String>()))
                .click(move |ev, _, cx| {
                    let more = ev.modifiers().shift;
                    m.update(cx, |this, cx| this.press_round(&rev2, &now2, &rounds2, more, cx))
                }),
            );
        }
        row = row.child(
            div()
                .flex()
                .items_center()
                .gap(u(4.))
                .h(u(22.))
                .px(u(8.))
                .rounded_full()
                .border_1()
                .border_dashed()
                .border_color(t.border)
                .bg(t.surface)
                .text_color(t.fg2)
                .text_size(u(SM))
                .child(div().size(u(6.)).rounded_full().bg(t.fg2).opacity(0.7))
                .child("now")
                .child(div().font_family(theme::MONO).child(now.chars().take(7).collect::<String>())),
        );
        Some(row.into_any_element())
    }

    fn press_round(&mut self, rev: &str, now: &str, rounds: &[(String, String)], more: bool, cx: &mut Context<Self>) {
        // Two rounds diff oldest first, now the newest
        let when = |r: &str| {
            if r == now {
                "~".to_string()
            } else {
                rounds.iter().find(|x| x.0 == r).map(|x| x.1.clone()).unwrap_or_default()
            }
        };
        let pair = match self.first.clone().filter(|f| more && f != rev) {
            Some(f) => {
                let mut p = [f, rev.to_string()];
                p.sort_by_key(|x| when(x));
                (p[0].clone(), p[1].clone())
            }
            None => (rev.to_string(), now.to_string()),
        };
        self.first = Some(rev.to_string());
        self.pair = Some(pair.clone());
        self.interdiff = None;
        let w = self.ws.read(cx);
        let (server, name, entry) = (w.server.clone(), w.name.clone(), w.active().unwrap_or_default());
        let path = format!(
            "/api/interdiff?{}&entry={}&from={}&to={}",
            of(&name),
            enc(&entry),
            enc(&pair.0),
            enc(&pair.1)
        );
        let job = cx.background_spawn(async move { server.get::<crate::types::Interdiff>(&path) });
        cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                if this.pair.as_ref() == Some(&pair) {
                    this.interdiff = Some(r);
                    cx.notify()
                }
            })
            .ok();
        })
        .detach();
        cx.notify();
    }

    /// What changed in a branch's files from one of its heads to another, in a sheet: the lines that came with the base gray
    /// (Rounds.tsx#Interdiff).
    pub(super) fn interdiff_sheet(&mut self, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        let (from, to) = self.pair.clone()?;
        let now = self.rev_now(cx);
        let me = cx.entity();
        let m2 = me.clone();
        let close = move |cx: &mut gpui::App| {
            me.update(cx, |this, cx| {
                this.pair = None;
                this.interdiff = None;
                cx.notify()
            })
        };
        let faint = |s: String| div().text_color(t.fg3).text_size(u(MD)).child(s);
        let body: Vec<AnyElement> = match &self.interdiff {
            None => vec![faint("Reading the two rounds…".into()).into_any_element()],
            Some(Err(e)) => vec![faint(e.clone()).into_any_element()],
            Some(Ok(d)) if d.files.is_empty() => {
                vec![faint("Nothing in this branch's files changed between them.".into()).into_any_element()]
            }
            Some(Ok(d)) => {
                let base: HashSet<&str> = d.base.iter().map(String::as_str).collect();
                let mut out = vec![
                    faint(format!(
                        "{} changed between the rounds{}.",
                        ui::plural(d.files.len(), "file"),
                        if base.is_empty() {
                            ""
                        } else {
                            "; gray lines came with the base, as a rebase brings them"
                        }
                    ))
                    .into_any_element(),
                ];
                for f in &d.files {
                    let mut lines = div().flex().flex_col().font_family(theme::MONO).text_size(u(theme::prefs(cx).code));
                    for h in &f.hunks {
                        for l in derive::body(&h.lines) {
                            let mark = l.chars().next().unwrap_or(' ');
                            let rest = l.get(1..).unwrap_or("");
                            let gray = mark != ' ' && base.contains(rest);
                            lines = lines.child(
                                div()
                                    .flex()
                                    .min_h(u(20.))
                                    .when(mark == '+' && !gray, |e| e.bg(t.add_bg))
                                    .when(mark == '-' && !gray, |e| e.bg(t.del_bg))
                                    .when(gray, |e| e.bg(t.hover).text_color(t.fg3))
                                    .child(
                                        div()
                                            .w(u(20.))
                                            .flex_none()
                                            .text_color(if mark == '+' { t.green } else { t.red })
                                            .child(match mark {
                                                '+' => "+",
                                                '-' => "−",
                                                _ => "",
                                            }),
                                    )
                                    .child(div().whitespace_nowrap().child(rest.to_string())),
                            );
                        }
                    }
                    out.push(
                        div()
                            .border_1()
                            .border_color(t.border)
                            .rounded(u(theme::RADIUS))
                            .overflow_hidden()
                            .bg(t.surface)
                            .child(
                                div()
                                    .px(u(12.))
                                    .py(u(8.))
                                    .border_b_1()
                                    .border_color(t.border)
                                    .bg(t.bg2)
                                    .font_family(theme::MONO)
                                    .text_size(u(SM))
                                    .child(f.path.clone()),
                            )
                            .child(
                                div()
                                    .id(ElementId::Name(format!("idiff·{}", f.path).into()))
                                    .overflow_x_scroll()
                                    .child(lines),
                            )
                            .into_any_element(),
                    );
                }
                out
            }
        };
        Some(
            gpui::deferred(
                div()
                    .absolute()
                    .top_0()
                    .right_0()
                    .bottom_0()
                    .w(u(760.))
                    .max_w(gpui::relative(1.))
                    .flex()
                    .flex_col()
                    .bg(t.surface)
                    .border_l_1()
                    .border_color(t.border)
                    .shadow(vec![gpui::BoxShadow {
                        color: t.shadow3,
                        offset: gpui::point(px(0.), u(24.)),
                        blur_radius: u(60.),
                        spread_radius: px(0.),
                        inset: false,
                    }])
                    .id("interdiff")
                    .occlude()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(12.))
                            .px(u(20.))
                            .py(u(16.))
                            .border_b_1()
                            .border_color(t.border)
                            .child(
                                div()
                                    .flex()
                                    .gap(u(8.))
                                    .text_size(u(LG))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(div().font_family(theme::MONO).child(from.chars().take(7).collect::<String>()))
                                    .child("→")
                                    .child(div().font_family(theme::MONO).child(if to == now {
                                        "now".to_string()
                                    } else {
                                        to.chars().take(7).collect()
                                    })),
                            )
                            .child(div().flex_1())
                            .child(
                                btn("interdiff-close", Kind::Icon)
                                    .tip("Close")
                                    .child(icon("x", 16., t.fg2))
                                    .click(move |_, _, cx| close(cx)),
                            ),
                    )
                    .child(
                        div()
                            .id("interdiff-body")
                            .flex_1()
                            .overflow_y_scroll()
                            .px(u(20.))
                            .py(u(16.))
                            .flex()
                            .flex_col()
                            .gap(u(12.))
                            .children(body),
                    )
                    .on_key_down(move |e, _, cx| {
                        if e.keystroke.key == "escape" {
                            m2.update(cx, |this, cx| {
                                this.pair = None;
                                cx.notify()
                            })
                        }
                    })
                    .with_spring(
                        "interdiff-slide",
                        gpui::SpringAnimation::new(theme::SPRING).to(true).from(false),
                        |el, p| el.opacity(p.0.clamp(0., 1.)).right(u(-24. * (1. - p.0))),
                    ),
            )
            .with_priority(1)
            .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(rev: &str, at: &str) -> Marked {
        Marked {
            rev: rev.into(),
            at: at.into(),
            file: None,
            lines: None,
        }
    }

    #[test]
    fn the_rounds_you_marked_at_oldest_first_now_and_heads_of_many_repos_apart() {
        let marked: BTreeMap<String, Marked> = [
            ("a".to_string(), m("r1", "2026-11-01T10:00:00Z")),
            ("b".to_string(), m("r1", "2026-11-03T10:00:00Z")),
            ("c".to_string(), m("r0", "2026-11-02T10:00:00Z")),
            ("d".to_string(), m("now", "2026-11-04T10:00:00Z")),
            ("e".to_string(), m("x,y", "2026-11-04T10:00:00Z")),
            ("f".to_string(), m("", "2026-11-04T10:00:00Z")),
        ]
        .into();
        assert_eq!(
            rounds_of(&marked, "now"),
            [
                ("r0".to_string(), "2026-11-02T10:00:00Z".to_string()),
                ("r1".to_string(), "2026-11-03T10:00:00Z".to_string())
            ]
        );
    }
}

//! The stack a review's branch sits in, from the bottom up, as the web app finds it (apps/local/app/lib/prs.ts#stackOf): the PRs it's
//! stacked on, it, then the one stacked on it and so on up, one still open before one merged or closed, else the first opened.

use crate::types::Pr;

fn live(p: &Pr) -> bool {
    p.state != "merged" && p.state != "closed"
}

/// None when it's alone, or no PR or branch has that entry.
pub fn stack_of<'a>(prs: &'a [Pr], entry: &str) -> Option<Vec<&'a Pr>> {
    let me = prs.iter().find(|p| p.entry.as_deref() == Some(entry))?;
    let by_id = |id: &str| prs.iter().find(|p| p.id == id);
    let mut chain = vec![me];
    let mut p = me.parent.as_deref().and_then(by_id);
    while let Some(x) = p.filter(|x| !chain.iter().any(|c| c.id == x.id)) {
        chain.insert(0, x);
        p = x.parent.as_deref().and_then(by_id);
    }
    let mut at = me;
    loop {
        let mut up: Vec<&Pr> = prs
            .iter()
            .filter(|q| q.parent.as_deref() == Some(at.id.as_str()) && !chain.iter().any(|c| c.id == q.id))
            .collect();
        up.sort_by(|a, b| {
            live(b).cmp(&live(a)).then_with(|| {
                let t = |x: &Pr| crate::views::review::verdict::millis(&x.created).unwrap_or(f64::NAN);
                t(a).partial_cmp(&t(b)).unwrap_or(std::cmp::Ordering::Equal)
            })
        });
        match up.first() {
            Some(n) => {
                chain.push(n);
                at = n;
            }
            None => break,
        }
    }
    (chain.len() > 1).then_some(chain)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pr(id: &str, parent: Option<&str>, state: &str, created: &str, entry: Option<&str>) -> Pr {
        serde_json::from_value(serde_json::json!({
            "id": id, "number": null, "title": id, "state": state, "base": "main", "head": id, "parent": parent,
            "author": null, "created": created, "closed": null, "url": null, "entry": entry, "tip": null, "sha": null,
            "updated": null, "checks": null, "review": null, "merge": null, "conflicts": null, "auto": null, "worktree": null
        }))
        .unwrap()
    }

    #[test]
    fn the_stack_from_the_bottom_up_one_open_before_one_merged() {
        let prs = vec![
            pr("a", None, "open", "2026-11-01T00:00:00Z", Some("branch:a")),
            pr("b", Some("a"), "open", "2026-11-02T00:00:00Z", Some("branch:b")),
            pr("c1", Some("b"), "merged", "2026-11-03T00:00:00Z", None),
            pr("c2", Some("b"), "open", "2026-11-04T00:00:00Z", None),
            pr("c3", Some("b"), "open", "2026-11-05T00:00:00Z", None),
            pr("alone", None, "open", "2026-11-01T00:00:00Z", Some("branch:alone")),
        ];
        let ids = |e: &str| stack_of(&prs, e).map(|c| c.iter().map(|p| p.id.clone()).collect::<Vec<_>>());
        assert_eq!(ids("branch:b"), Some(vec!["a".into(), "b".into(), "c2".into()]));
        assert_eq!(ids("branch:alone"), None);
        assert_eq!(ids("branch:none"), None);
    }
}

// Drawn (Prs.tsx#PrStack)

use crate::store::{Route, View};
use crate::theme::{self, MD, SM, Theme, XS, u};
use crate::ui::{self, icon};
use crate::views::review::{ReviewView, tint};
use gpui::{
    AnyElement, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement, Styled, div,
    prelude::FluentBuilder, px,
};

/// What each PR state says.
fn word(state: &str) -> &'static str {
    match state {
        "open" => "open",
        "draft" => "draft",
        "local" => "branch, no PR",
        "merged" => "merged",
        _ => "closed",
    }
}

/// A PR's state as a dot (.pdot).
pub fn pdot(state: &str, t: &Theme) -> gpui::Div {
    let d = div().size(px(9.) * theme::zoom()).flex_none().rounded_full();
    match state {
        "draft" => d.border(px(1.5)).border_dashed().border_color(t.fg3),
        "local" => d.border_2().border_color(t.accent),
        "merged" => d.bg(t.purple),
        "closed" => d.border_2().border_color(t.red),
        _ => d.bg(t.green),
    }
}

/// A PR's checks as one glyph (Prs.tsx#CheckDot): a tick, a cross, or a dot while one runs.
pub fn check_dot(c: Option<&crate::types::Checks>, t: &Theme) -> Option<AnyElement> {
    let c = c?;
    let all = ui::plural((c.pass + c.fail + c.pending) as usize, "check");
    let words: gpui::SharedString = match c.state.as_str() {
        "fail" => format!("{} of {all} failing", c.fail),
        "pending" => format!("{} of {all} running", c.pending),
        _ => format!("{all} passing"),
    }
    .into();
    let base = div()
        .id(ElementId::Name(format!("pchk·{}", c.state).into()))
        .size(u(14.))
        .flex_none()
        .rounded_full()
        .flex()
        .items_center()
        .justify_center();
    let el = match c.state.as_str() {
        "pass" => base.bg(t.green_fill).child(icon("check", 10., gpui::white())),
        "fail" => base.bg(t.red_fill).child(icon("x", 10., gpui::white())),
        _ => base.child(div().size(u(6.)).rounded_full().bg(t.amber_fill)),
    };
    Some(el.tooltip(move |_, cx| ui::tooltip(words.clone(), cx)).into_any_element())
}

impl ReviewView {
    /// The stack over a stacked branch's review, from the bottom up, each with its state and checks, this one lit; Shift+J opens the one
    /// above, Shift+K the one below (Prs.tsx#PrStack).
    pub(super) fn stack_bar(&mut self, entry: &str, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        if self.ws.read(cx).prs.is_none() && !self.prs_asked {
            self.prs_asked = true;
            self.ws.update(cx, |w, cx| w.load_prs(false, cx));
        }
        let g = self.ws.read(cx).prs.clone()?;
        let chain: Vec<crate::types::Pr> = stack_of(&g.prs, entry)?.into_iter().cloned().collect();
        let at = chain.iter().position(|p| p.entry.as_deref() == Some(entry));
        let base = chain[0].base.clone();
        let mut row = div()
            .id("pstack")
            .flex_none()
            .flex()
            .items_center()
            .gap(u(8.))
            .px(u(16.))
            .py(u(8.))
            .border_b_1()
            .border_color(t.border)
            .bg(t.bg2)
            .text_size(u(MD))
            .whitespace_nowrap()
            .overflow_x_scroll()
            .child(div().text_color(t.fg3).child("Stack"))
            .child(div().font_family(theme::MONO).text_color(t.fg3).child(base));
        for (i, p) in chain.iter().enumerate() {
            let on = Some(i) == at;
            let tip = format!(
                "{}{}: {}{}",
                p.number.map(|n| format!("#{n} ")).unwrap_or_default(),
                p.title,
                word(&p.state),
                if on {
                    ""
                } else if p.entry.is_some() {
                    "; press to review it"
                } else {
                    "; press to see it in the PR atlas"
                }
            );
            let ws = self.ws.clone();
            let (e, id) = (p.entry.clone(), p.id.clone());
            row = row.child(icon("chevron-right", 12., t.fg3)).child(
                tint(
                    ElementId::Name(format!("pstk·{}", p.id).into()),
                    if on { t.accent_soft } else { t.surface },
                    if on { t.accent_soft } else { t.hover },
                    if on { t.fg } else { t.fg2 },
                )
                .edge(if on { t.accent } else { t.border }, if on { t.accent } else { t.border2 })
                .tip(tip)
                .with(move |d| d.h(u(28.)).px(u(12.)).max_w(u(280.)).rounded_full().text_size(u(MD)))
                .child(pdot(&p.state, t))
                .child(
                    div()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(p.number.map(|n| format!("#{n}")).unwrap_or_else(|| p.head.clone())),
                )
                .when(p.number.is_some(), |b| b.child(div().min_w_0().truncate().child(p.title.clone())))
                .when(p.restack, |b| {
                    b.child(
                        div()
                            .h(u(16.))
                            .px(u(4.))
                            .rounded_full()
                            .bg(t.amber_soft)
                            .text_color(t.amber)
                            .text_size(u(XS))
                            .font_weight(FontWeight::MEDIUM)
                            .child("restack"),
                    )
                })
                .when_some(check_dot(p.checks.as_ref(), t), |b, c| b.child(c))
                .click(move |_, _, cx| open_pr(&ws, e.clone(), &id, cx)),
            );
        }
        let keys = div()
            .ml_auto()
            .pl(u(12.))
            .flex()
            .items_center()
            .gap(u(4.))
            .text_color(t.fg3)
            .text_size(u(SM))
            .child(ui::kbd("⇧K", t))
            .child("down")
            .child(ui::kbd("⇧J", t))
            .child("up");
        Some(row.child(keys).into_any_element())
    }

    /// Shift+J the one above in the stack, Shift+K the one below.
    pub(super) fn stack_step(&mut self, by: isize, cx: &mut Context<Self>) {
        let Some(entry) = self.ws.read(cx).active() else { return };
        let Some(g) = self.ws.read(cx).prs.clone() else { return };
        let Some(chain) = stack_of(&g.prs, &entry) else { return };
        let Some(at) = chain.iter().position(|p| p.entry.as_deref() == Some(entry.as_str())) else {
            return;
        };
        let Some(next) = chain.get((at as isize + by).max(-1) as usize).filter(|_| at as isize + by >= 0) else {
            return;
        };
        let (e, id) = (next.entry.clone(), next.id.clone());
        open_pr(&self.ws, e, &id, cx);
    }
}

/// A PR of the stack: its review when its branch is here, else the PR atlas on it.
fn open_pr(ws: &gpui::Entity<crate::store::Workspace>, entry: Option<String>, id: &str, cx: &mut gpui::App) {
    let id = id.to_string();
    ws.update(cx, |w, cx| {
        w.go(
            match entry {
                Some(e) => Route {
                    view: View::Review,
                    entry: Some(e),
                    ..Default::default()
                },
                None => Route {
                    view: View::Prs,
                    pr: Some(id),
                    ..Default::default()
                },
            },
            cx,
        )
    });
}

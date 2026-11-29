//! The flags, as the web app's (apps/local/app/ui/Review.tsx#FlagsView, #nextFlag): each flag with a place to answer it, kept in your
//! review, and the PR body that carries the flows and your answers and passes `treefy check` once every flag is answered (body.rs). u
//! goes to the next flag with no answer, its box focused, and Enter in one goes on to the next.

use super::body;
use super::derive::{KIND_ORDER, Tone, flag_words, kind};
use super::{LOOSE, ReviewView, empty};
use crate::input::{InputEvent, TextInput};
use crate::store::Mode;
use crate::theme::{self, BASE, MD, RADIUS, RADIUS_L, SM, Theme, u};
use crate::types::{Anchor, Flag, ReviewChange};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AnimationExt, AnyElement, AppContext, ClipboardItem, Context, ElementId, Entity, Focusable, FontWeight, InteractiveElement,
    IntoElement, ParentElement, SpringAnimation, StatefulInteractiveElement, Styled, Window, div, prelude::FluentBuilder, px,
};
use std::collections::{BTreeMap, HashMap};

impl ReviewView {
    /// The answer box of a flag: made once, its text your answer, each change kept in your review as you type.
    fn answer_box(&mut self, f: &Flag, now: &str, window: &mut Window, cx: &mut Context<Self>) -> Entity<TextInput> {
        if let Some(e) = self.answers.get(&f.text) {
            let e = e.clone();
            // An answer changed elsewhere (the file, another app) shows, unless you're writing in this one
            if e.read(cx).text() != now && !e.read(cx).focus_handle(cx).is_focused(window) {
                let s = now.to_string();
                e.update(cx, |i, cx| i.set_text(s, cx));
            }
            return e;
        }
        let flag = f.text.clone();
        let e = cx.new(|cx| {
            let mut i = TextInput::new(
                "Your answer: why it's fine, or what will fix it; Enter goes to the next one (u)",
                cx,
            );
            i.set_text(now.to_string(), cx);
            i
        });
        cx.subscribe_in(&e, window, move |this, input, ev: &InputEvent, window, cx| match ev {
            InputEvent::Changed => {
                let text = input.read(cx).text().to_string();
                let Some(entry) = this.ws.read(cx).active() else { return };
                let had = this
                    .ws
                    .read(cx)
                    .reviewed
                    .get(&entry)
                    .and_then(|r| r.answers.get(&flag).cloned())
                    .unwrap_or_default();
                if had != text {
                    this.ws.update(cx, |w, cx| {
                        w.change_review(
                            ReviewChange {
                                entry,
                                answers: Some(BTreeMap::from([(flag.clone(), text)])),
                                ..Default::default()
                            },
                            cx,
                        )
                    });
                }
            }
            InputEvent::Submit => {
                window.focus(&this.focus, cx);
                this.next_flag(window, cx);
            }
            InputEvent::Cancel => window.focus(&this.focus, cx),
            _ => {}
        })
        .detach();
        self.answers.insert(f.text.clone(), e.clone());
        e
    }

    /// The next flag with no answer, after the one gone to last: shown in Flags, its answer box focused, with a glow; else a word that
    /// none is left (Review.tsx#nextFlag).
    pub(super) fn next_flag(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(d) = self.drawn(cx) else { return };
        let answers = self
            .ws
            .read(cx)
            .active()
            .and_then(|e| self.ws.read(cx).reviewed.get(&e).map(|r| r.answers.clone()))
            .unwrap_or_default();
        let open: Vec<&Flag> = d
            .review
            .flags
            .iter()
            .filter(|f| answers.get(&f.text).is_none_or(|a| a.trim().is_empty()))
            .collect();
        if open.is_empty() {
            return self.ws.update(cx, |w, cx| w.toast("Every flag is answered", cx));
        }
        let at = open
            .iter()
            .position(|f| f.text == self.last_flag)
            .map_or(0, |i| (i + 1) % open.len());
        let f = open[at].clone();
        self.last_flag = f.text.clone();
        self.set_mode(Mode::Flags, cx);
        let round = self.flash.as_ref().map_or(0, |x| x.1) + 1;
        self.flash = Some((f.text.clone(), round));
        let now = answers.get(&f.text).cloned().unwrap_or_default();
        let e = self.answer_box(&f, &now, window, cx);
        window.focus(&e.focus_handle(cx), cx);
        // Its place among the items listed: the groups' heads come before each group's items
        let mut i = 0;
        for k in KIND_ORDER {
            let of_kind: Vec<&Flag> = d.review.flags.iter().filter(|x| x.kind == k).collect();
            if of_kind.is_empty() {
                continue;
            }
            i += 1;
            if let Some(j) = of_kind.iter().position(|x| x.text == f.text) {
                self.flags_scroll.scroll_to_item(i + j + 1);
                break;
            }
            i += of_kind.len();
        }
        cx.notify();
    }

    /// Each flag with a place to answer it, and the PR body that carries the answers (Review.tsx#FlagsView).
    pub(super) fn flags_view(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(d) = self.drawn(cx) else { return div().into_any_element() };
        let r = d.review.clone();
        let answers = self
            .ws
            .read(cx)
            .active()
            .and_then(|e| self.ws.read(cx).reviewed.get(&e).map(|r| r.answers.clone()))
            .unwrap_or_default();
        let names: HashMap<String, HashMap<String, String>> = d.views.iter().map(|v| (v.doc.path.clone(), v.m.names.clone())).collect();
        let text = body::answered(&r, &answers);
        let open = body::unanswered(&r, &text).len();
        let help = self.view_help(
            "flags",
            "Flags are the questions treefy asks so nothing in a change slips past its flows: code no node explains, a node changed with nothing behind it, a reference to code that is gone, a doc the root tree can't reach, another worktree on the same doc.",
            &[
                "Read each flag; Show takes you to it in Flows.",
                "Fix it, in the tree doc or the code (your agent can), or answer it in a line: why it's fine, or what will fix it.",
                "Copy the PR body: it carries the flows and your answers. treefy check passes it once every flag is answered.",
            ],
            t,
            cx,
        );
        let me = cx.entity();
        let mut items: Vec<AnyElement> = vec![];
        if r.flags.is_empty() {
            items.push(
                empty(
                    "check",
                    "No flags",
                    Some(
                        div()
                            .child("Every code change has a node that explains it, and every changed node has code behind it.")
                            .into_any_element(),
                    ),
                    t,
                )
                .into_any_element(),
            );
        }
        for k in KIND_ORDER {
            let of_kind: Vec<&Flag> = r.flags.iter().filter(|f| f.kind == k).collect();
            if of_kind.is_empty() {
                continue;
            }
            let (title, about, tone) = kind(k);
            let _ = title;
            let (fg, bg) = match tone {
                Tone::Amber => (t.amber, t.amber_soft),
                Tone::Red => (t.red, t.red_soft),
                Tone::Purple => (t.purple, t.purple_soft),
                Tone::Blue => (t.accent, t.accent_soft),
                Tone::Green => (t.green, t.green_soft),
            };
            items.push(
                div()
                    .flex()
                    .items_center()
                    .gap(u(12.))
                    .mb(u(8.))
                    .mt(u(if items.is_empty() { 0. } else { 20. }))
                    .child(
                        div()
                            .font_family(theme::MONO)
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_size(u(BASE))
                            .child(k),
                    )
                    .child(ui::badge(of_kind.len().to_string(), fg, bg))
                    .child(div().text_color(t.fg2).text_size(u(MD)).child(about))
                    .into_any_element(),
            );
            let n = of_kind.len();
            for (i, f) in of_kind.into_iter().enumerate() {
                let now = answers.get(&f.text).cloned().unwrap_or_default();
                let input = self.answer_box(f, &now, window, cx);
                let focused = input.read(cx).focus_handle(cx).is_focused(window);
                let answered = !now.trim().is_empty();
                let flash = self.flash.as_ref().filter(|x| x.0 == f.text).map(|x| x.1);
                let (m1, m2) = (me.clone(), me.clone());
                let (f1, f2) = (f.clone(), f.clone());
                let doc_names = f.doc.as_ref().and_then(|d| names.get(d));
                let item = div()
                    .px(u(16.))
                    .py(u(12.))
                    .flex()
                    .flex_col()
                    .gap(u(8.))
                    .border_l_1()
                    .border_r_1()
                    .border_b_1()
                    .border_color(t.border)
                    .bg(t.surface)
                    .when(i == 0, |e| e.border_t_1().rounded_t(u(RADIUS_L)))
                    .when(i + 1 == n, |e| e.rounded_b(u(RADIUS_L)))
                    .child(
                        div()
                            .flex()
                            .items_start()
                            .gap(u(8.))
                            .text_size(u(BASE))
                            .child(div().mt(px(2.)).child(icon("flag", 14., fg)))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .when_some(f.doc.clone(), |e, doc| {
                                        e.child(
                                            div()
                                                .font_family(theme::MONO)
                                                .text_size(u(SM))
                                                .text_color(t.fg3)
                                                .child(format!("{doc} ›")),
                                        )
                                    })
                                    .child(flag_words(f, doc_names)),
                            )
                            .child(
                                btn(ElementId::Name(format!("fshow·{}", f.text).into()), Kind::Ghost)
                                    .small()
                                    .child("Show")
                                    .click(move |_, _, cx| m1.update(cx, |this, cx| this.jump(&f1, cx))),
                            )
                            .child(
                                btn(ElementId::Name(format!("fnote·{}", f.text).into()), Kind::Icon)
                                    .tip("Add it to the review session")
                                    .with(|d| d.size(u(28.)))
                                    .child(icon("message", 14., t.fg2))
                                    .click(move |_, _, cx| m2.update(cx, |this, cx| this.note_flag(&f2, cx))),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(8.))
                            .child(div().font_family(theme::MONO).text_color(t.fg3).child("→"))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .h(u(32.))
                                    .px(u(12.))
                                    .flex()
                                    .items_center()
                                    .rounded(u(theme::RADIUS_S))
                                    .border_1()
                                    .border_color(if focused { t.accent } else { t.border })
                                    .bg(t.surface)
                                    .text_size(u(BASE))
                                    .child(input),
                            )
                            .when(answered, |e| e.child(icon("check", 14., t.green))),
                    );
                let item = match flash {
                    // A glow as u lands on it
                    Some(g) => {
                        let glow = t.amber_soft;
                        item.with_spring(
                            ElementId::Name(format!("flash·{}·{g}", f.text).into()),
                            SpringAnimation::new(theme::GLIDE).to(1.0f32).from(0.),
                            move |el, p| el.bg(theme::mix(glow, theme::fade(glow, 0.), 1. - p.clamp(0., 1.))),
                        )
                        .into_any_element()
                    }
                    None => item.into_any_element(),
                };
                items.push(item);
            }
        }
        let m3 = me.clone();
        let copy_text = text.clone();
        let pr = div()
            .border_1()
            .border_color(t.border)
            .rounded(u(RADIUS_L))
            .bg(t.surface)
            .flex()
            .flex_col()
            .max_h_full()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(12.))
                    .px(u(16.))
                    .pt(u(16.))
                    .pb(u(8.))
                    .child(div().font_weight(FontWeight::SEMIBOLD).text_size(u(BASE)).child("PR body"))
                    .child(if open > 0 {
                        ui::badge(format!("{} unanswered", ui::plural(open, "flag")), t.amber, t.amber_soft)
                    } else {
                        ui::badge("passes treefy check", t.green, t.green_soft).child(icon("check", 11., t.green))
                    })
                    .child(div().flex_1())
                    .child(btn("pr-copy", Kind::Plain).small().child(icon("copy-icon", 14., t.fg)).child("Copy").click(move |_, _, cx| {
                        cx.write_to_clipboard(ClipboardItem::new_string(copy_text.clone()));
                        m3.update(cx, |this, cx| this.ws.update(cx, |w, cx| w.toast("PR body copied", cx)));
                    })),
            )
            .child(
                div()
                    .px(u(16.))
                    .pb(u(12.))
                    .text_size(u(MD))
                    .text_color(t.fg2)
                    .child("The flows, their changed sections and the flags with your answers, as treefy review --body writes them. treefy files fills in ## Changed files."),
            )
            .child({
                // The body's lines built only as they near the view: a big change's body runs to thousands
                let lines: std::sync::Arc<Vec<String>> = std::sync::Arc::new(text.split('\n').map(str::to_string).collect());
                let n = lines.len();
                // As tall as its lines, and no taller than the column: then they scroll
                div()
                    .h(u(n as f32 * 20. + 24.))
                    .min_h_0()
                    .mx(u(16.))
                    .mb(u(16.))
                    .py(u(12.))
                    .rounded(u(RADIUS))
                    .bg(t.bg2)
                    .font_family(theme::MONO)
                    .text_size(u(MD))
                    .child(
                        gpui::uniform_list("pr-body", n, move |range, _, _| {
                            range
                                .map(|i| {
                                    let l = &lines[i];
                                    div().px(u(12.)).h(u(20.)).whitespace_nowrap().child(if l.is_empty() { " ".to_string() } else { l.clone() })
                                })
                                .collect()
                        })
                        .with_horizontal_sizing_behavior(gpui::ListHorizontalSizingBehavior::Unconstrained)
                        .size_full(),
                    )
            });
        div()
            .size_full()
            .flex()
            .flex_col()
            .pt(u(24.))
            .px(u(16.))
            .child(help)
            .child(
                div().flex_1().min_h_0().w_full().flex().justify_center().child(
                    div()
                        .w_full()
                        .max_w(u(1100.))
                        .h_full()
                        .flex()
                        .gap(u(24.))
                        .child(
                            div()
                                .id("flags-list")
                                .flex_1()
                                .min_w_0()
                                .h_full()
                                .overflow_y_scroll()
                                .track_scroll(&self.flags_scroll)
                                .pb(u(80.))
                                .children(items),
                        )
                        .child(div().flex_1().min_w_0().h_full().pb(u(24.)).child(pr)),
                ),
            )
            .into_any_element()
    }

    /// Show: the flag's place in Flows, its node, its file's change, or its doc.
    fn jump(&mut self, f: &Flag, cx: &mut Context<Self>) {
        let f = f.clone();
        self.picked = None;
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.mode = Mode::Split;
                    if let (Some(doc), Some(node)) = (&f.doc, &f.node) {
                        r.doc = Some(doc.clone());
                        r.node = Some(node.clone());
                        r.file = None;
                        r.hunk = None;
                    } else if let Some(file) = &f.file {
                        r.doc = Some(LOOSE.into());
                        r.file = Some(file.clone());
                        r.hunk = f.hunks.first().copied();
                        r.node = None;
                    } else {
                        r.doc = f.doc.clone();
                        r.node = None;
                        r.file = None;
                        r.hunk = None;
                    }
                },
                cx,
            )
        });
    }

    fn note_flag(&mut self, f: &Flag, cx: &mut Context<Self>) {
        let names = self
            .drawn(cx)
            .and_then(|d| f.doc.as_ref().and_then(|doc| d.view(doc).map(|v| v.m.names.clone())));
        let a = match (&f.doc, &f.node, &f.file) {
            (Some(doc), Some(node), _) => Anchor {
                doc: Some(doc.clone()),
                node: Some(names.and_then(|n| n.get(node).cloned()).unwrap_or_else(|| node.clone())),
                ..Default::default()
            },
            (_, _, Some(file)) => Anchor {
                file: Some(file.clone()),
                ..Default::default()
            },
            (doc, _, _) => Anchor {
                doc: doc.clone(),
                ..Default::default()
            },
        };
        self.ws.update(cx, |w, cx| w.pin(a, cx));
    }
}

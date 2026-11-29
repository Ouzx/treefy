//! The flow, as the web app's (apps/local/app/ui/Review.tsx#FlowPane, #DocState, #Attachments, #Section, #NodeCard, #NamedCode): its
//! tree, each node's review state and chips; a node pressed is picked, its section and flags open under it on §, a section read as
//! text or as its diff. The node picked's card over the changes: where it sits, its flags and section, and the code it names when no
//! change backs it.

use super::derive::{self, DocView, kind, share_of, state_of};
use super::{Ctx, LOOSE, NamedText, ReviewView, empty};
use crate::api::of;
use crate::store::{Route, View};
use crate::theme::{self, BASE, LG, MD, RADIUS, SM, Theme, u};
use crate::types::{Anchor, Side};
use crate::ui::{self, Kind, btn, icon};
use crate::views::tree::{self, Decor, FlowTree, Place, State, Wiki};
use gpui::{
    AnyElement, App, AppContext, Context, ElementId, FontWeight, InteractiveElement, IntoElement, ParentElement,
    StatefulInteractiveElement, Styled, Window, div, prelude::FluentBuilder, px,
};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

impl ReviewView {
    /// The flow pane: its head (the root tree's switch, the doc, Details, the legend, its progress and check, the doc in full), then its
    /// tree (Review.tsx#Panels' flowpane).
    pub(super) fn flow_pane(&mut self, c: &Ctx, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let path = c.path.clone();
        let title = path
            .as_deref()
            .map(|p| c.d.title(p).to_string())
            .unwrap_or_else(|| "No flow".into());
        let sub = match (path.as_deref(), &c.cur) {
            (Some(LOOSE), _) => "code changes no tree doc names".to_string(),
            (_, Some(cur)) => format!(
                "{}{}",
                cur.doc.path,
                cur.doc.from.as_ref().map(|f| format!(" (from {f})")).unwrap_or_default()
            ),
            _ => String::new(),
        };
        let m1 = me.clone();
        let show_root = self.show_root;
        let mut right = div()
            .flex()
            .flex_none()
            .items_center()
            .gap(u(8.))
            .child(tree::details_toggle(t, cx))
            .child(tree::legend("flow", t, window, cx));
        if let Some(cur) = &c.cur {
            right = right.child(self.doc_state(cur, c, t, cx));
            let (ws, p) = (self.ws.clone(), cur.doc.path.clone());
            right = right.child(
                btn("flow-whole", Kind::Ghost)
                    .small()
                    .tip("Read the whole doc")
                    .child(icon("external", 14., t.fg2))
                    .click(move |_, _, cx| {
                        let p = p.clone();
                        ws.update(cx, |w, cx| {
                            w.go(
                                Route {
                                    view: View::Docs,
                                    doc: Some(p),
                                    ..Default::default()
                                },
                                cx,
                            )
                        })
                    }),
            );
        }
        let head = div()
            .flex_none()
            .flex()
            .items_center()
            .gap(u(12.))
            .min_h(u(56.))
            .py(u(8.))
            .pr(u(12.))
            .pl(u(8.))
            .border_b_1()
            .border_color(t.border)
            .bg(t.bg)
            .child(
                btn("flow-root", Kind::Icon)
                    .tip(if show_root { "Hide the root tree" } else { "Show the root tree" })
                    .child(icon("panel-left", 16., t.fg2))
                    .click(move |_, _, cx| {
                        m1.update(cx, |this, cx| {
                            this.show_root = !this.show_root;
                            ReviewView::keep("treefy:root", this.show_root.into(), cx);
                            cx.notify()
                        })
                    }),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(div().font_weight(FontWeight::SEMIBOLD).text_size(u(BASE)).truncate().child(title))
                    .child(div().text_size(u(SM)).text_color(t.fg3).truncate().child(sub)),
            )
            .child(right);
        let body: AnyElement = match (path.as_deref(), &c.cur) {
            (Some(LOOSE), _) => {
                let m2 = me.clone();
                div()
                    .p(u(20.))
                    .max_w(u(62. * 7.5))
                    .text_color(t.fg2)
                    .text_size(u(BASE))
                    .line_height(gpui::relative(1.6))
                    .child("No node in any tree doc names this code, by symbol or by path. Each change here wants a node that explains it, or an answer in ")
                    .child(
                        div()
                            .id("loose-flags")
                            .text_color(t.accent)
                            .underline()
                            .cursor_pointer()
                            .on_click(move |_, _, cx| m2.update(cx, |this, cx| this.set_mode(crate::store::Mode::Flags, cx)))
                            .child("Flags"),
                    )
                    .child(".")
                    .into_any_element()
            }
            (_, Some(cur)) => self.flow_body(cur, c, t, window, cx),
            _ => empty(
                "book",
                "No flow explains this change",
                Some(
                    div()
                        .child("The code changed, but no tree doc names it. The flags say what a reviewer should ask about.")
                        .into_any_element(),
                ),
                t,
            )
            .into_any_element(),
        };
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(head)
            .child(
                div()
                    .id("flow-scroll")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.flow_scroll)
                    .child(body),
            )
            .into_any_element()
    }

    /// A doc's own progress, with a check that marks all of it (Review.tsx#DocState).
    fn doc_state(&self, v: &Arc<DocView>, c: &Ctx, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let in_review = c.d.views.iter().any(|x| Arc::ptr_eq(x, v));
        if !in_review {
            return ui::badge("not in this change", t.fg2, t.hover).into_any_element();
        }
        let keys = c.d.u.doc.get(&v.doc.path).cloned().unwrap_or_default();
        let st = state_of(Some(&keys), &c.marks);
        let status = v.doc.status.as_str();
        let (fg, bg) = match status {
            "added" => (t.green, t.green_soft),
            "deleted" => (t.red, t.red_soft),
            "unchanged" => (t.accent, t.accent_soft),
            _ => (t.amber, t.amber_soft),
        };
        let mut badge = div().id("docstate-badge").child(ui::badge(
            if status == "unchanged" {
                "explains".to_string()
            } else {
                status.to_string()
            },
            fg,
            bg,
        ));
        if status == "unchanged" {
            badge = badge.tooltip(|_, cx| ui::tooltip("Its text is the same; its nodes explain changed code".into(), cx));
        }
        let me = cx.entity();
        div()
            .flex()
            .items_center()
            .gap(u(8.))
            .child(badge)
            .when_some(st, |e, st| {
                let ks = keys.clone();
                e.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .text_size(u(SM))
                        .text_color(t.fg2)
                        .child(format!("{}/{}", derive::count(&keys, &c.marks), keys.len()))
                        .child(tree::check_button(
                            "docstate-ck".into(),
                            st,
                            share_of(Some(&keys), &c.marks),
                            18.,
                            "this whole flow",
                            t,
                            move |_, cx| me.update(cx, |this, cx| this.check(ks.clone(), st != State::Done, "tree", cx)),
                        )),
                )
            })
            .into_any_element()
    }

    /// The flow's tree as blocks, each node's review state, its chips, and what opens under it (Review.tsx#FlowPane).
    fn flow_body(&mut self, v: &Arc<DocView>, c: &Ctx, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let callouts = v.doc_flags.iter().map(|f| {
            div()
                .mx(u(20.))
                .mt(u(12.))
                .px(u(12.))
                .py(u(8.))
                .rounded(u(RADIUS))
                .bg(t.amber_soft)
                .text_color(t.fg)
                .text_size(u(MD))
                .flex()
                .gap(u(12.))
                .items_start()
                .child(div().mt(px(1.)).child(icon("flag", 15., t.amber)))
                .child(
                    div()
                        .flex_1()
                        .child(div().font_weight(FontWeight::SEMIBOLD).child(format!("{}. ", kind(&f.kind).0)))
                        .child(derive::flag_words(f, None)),
                )
        });
        let notes = self.ws.read(cx).notes.clone();
        let codes: HashMap<String, usize> = {
            let mut m: HashMap<String, HashSet<(String, i64)>> = HashMap::new();
            for l in &v.links {
                m.entry(l.node.clone()).or_default().insert((l.file.clone(), l.hunk));
            }
            m.into_iter().map(|(k, s)| (k, s.len())).collect()
        };
        let (vv, marks, d, closed, opened) = (v.clone(), c.marks.clone(), c.d.clone(), self.closed.clone(), self.opened.clone());
        let changed: HashSet<String> = v.changed.iter().cloned().collect();
        let decor = Rc::new(move |id: &str| {
            let keys = d.u.node.get(&format!("{}#{id}", vv.doc.path));
            let name = vv.m.name(id).to_string();
            Decor {
                state: state_of(keys.map(|k| k.as_slice()), &marks),
                share: share_of(keys.map(|k| k.as_slice()), &marks),
                changed: changed.contains(id),
                section: vv.sections.get(id).map(|s| s.change.is_some()),
                open: opened.contains(id),
                flags: vv.flags.get(id).map_or(0, Vec::len),
                codes: codes.get(id).copied().unwrap_or(0),
                notes: notes
                    .iter()
                    .filter(|n| {
                        n.resolved.is_none()
                            && n.at.doc.as_deref() == Some(vv.doc.path.as_str())
                            && n.at.node.as_deref() == Some(name.as_str())
                    })
                    .count(),
                hidden: if closed.contains(id) {
                    vv.m.order.iter().filter(|x| x.starts_with(&format!("{id}."))).count()
                } else {
                    0
                },
            }
        });
        let mut under = HashMap::new();
        for id in &self.opened {
            if v.m.by_id.contains_key(id) {
                let m = me.clone();
                let idc = id.clone();
                under.insert(
                    id.clone(),
                    attachments(
                        v,
                        id,
                        Some(Rc::new(move |_: &mut Window, cx: &mut App| {
                            m.update(cx, |this, cx| {
                                this.opened.remove(&idc);
                                cx.notify()
                            })
                        })),
                        t,
                        window,
                        cx,
                    ),
                );
            }
        }
        let groups = tree::groups(&v.m.tree, &self.closed, None);
        let mut ft = FlowTree::new(format!("flow·{}", v.doc.path), groups);
        ft.doc = Some(v.doc.path.clone());
        ft.sel = c.sel_node.clone();
        ft.linked = c.linked.clone();
        ft.decor = Some(decor);
        ft.under = under;
        ft.grew = self.grew.clone();
        let (m1, m2, m3, m4, m5) = (me.clone(), me.clone(), me.clone(), me.clone(), me.clone());
        ft.on_press = Some(Rc::new(move |id, _, cx| {
            m1.update(cx, |this, cx| this.press_node(id.to_string(), cx))
        }));
        ft.on_fold = Some(Rc::new(move |id, _, cx| {
            m2.update(cx, |this, cx| {
                if !this.closed.remove(id) {
                    this.closed.insert(id.to_string());
                    this.grew = None;
                } else {
                    this.folds += 1;
                    this.grew = Some((id.to_string(), this.folds));
                }
                cx.notify()
            })
        }));
        ft.on_check = Some(Rc::new(move |id, _, cx| {
            m3.update(cx, |this, cx| this.check_node(id.to_string(), cx))
        }));
        ft.on_open = Some(Rc::new(move |id, _, cx| {
            m4.update(cx, |this, cx| {
                if !this.opened.remove(id) {
                    this.opened.insert(id.to_string());
                }
                cx.notify()
            })
        }));
        let (ws, doc, names) = (self.ws.clone(), v.doc.path.clone(), v.m.names.clone());
        ft.on_comment = Some(Rc::new(move |id, _, cx| {
            let a = Anchor {
                doc: Some(doc.clone()),
                node: Some(names.get(id).cloned().unwrap_or_else(|| id.to_string())),
                ..Default::default()
            };
            ws.update(cx, |w, cx| w.pin(a, cx))
        }));
        ft.on_ref = Some(open_ref(&self.ws));
        ft.on_wiki = Some(Rc::new(move |l: &Wiki, _, cx| m5.update(cx, |this, cx| this.open_wiki(&l.doc, cx))));
        let loose = (!v.loose.is_empty()).then(|| {
            div()
                .px(u(16.))
                .pb(u(20.))
                .flex()
                .flex_col()
                .children(v.loose.iter().enumerate().map(|(i, s)| {
                    section(
                        ElementId::Name(format!("loose-sec·{}·{i}", v.doc.path).into()),
                        if s.heading.is_empty() { "(under the tree)" } else { &s.heading },
                        &s.lines,
                        s.change.as_deref(),
                        None,
                        Some(crate::types::Anchor {
                            doc: Some(v.doc.path.clone()),
                            ..Default::default()
                        }),
                        t,
                        window,
                        cx,
                    )
                }))
        });
        let tree_el = ft.render(window, cx);
        div()
            .flex()
            .flex_col()
            .children(callouts)
            .child(tree_el)
            .children(loose)
            .into_any_element()
    }

    /// A wikilink's doc, opened in this flow pane; one the catalog doesn't have says so.
    pub(super) fn open_wiki(&mut self, doc: &str, cx: &mut Context<Self>) {
        let to = self.ws.read(cx).project.as_ref().and_then(|p| resolve_doc(&p.catalog, doc));
        match to {
            Some(p) => self.open_doc(p, cx),
            None => {
                let d = doc.to_string();
                self.ws.update(cx, |w, cx| w.toast(format!("No tree doc named {d}"), cx))
            }
        }
    }

    /// The node picked: where it sits, its flags and section, and the code it names when no change backs it (Review.tsx#NodeCard).
    pub(crate) fn node_card(
        &mut self,
        v: &Arc<DocView>,
        id: &str,
        has: bool,
        t: &Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let n = v.m.by_id.get(id)?.clone();
        let crumbs: Vec<String> = tree::ancestors(id).iter().map(|a| v.m.name(a).to_string()).collect();
        let mut named: Vec<Place> = vec![];
        let mut seen = HashSet::new();
        for p in tree::places(&n) {
            if seen.insert(format!(
                "{}#{}",
                p.path,
                p.symbol.clone().or(p.line.map(|l| l.to_string())).unwrap_or_default()
            )) {
                named.push(p);
            }
        }
        let s = v.sections.get(id);
        let flags = v.flags.get(id).cloned().unwrap_or_default();
        let on_ref = open_ref(&self.ws);
        let me = cx.entity();
        let m1 = me.clone();
        let on_wiki: Rc<dyn Fn(&Wiki, &mut Window, &mut App)> =
            Rc::new(move |l: &Wiki, _, cx| m1.update(cx, |this, cx| this.open_wiki(&l.doc, cx)));
        let mut card = div()
            .mx(u(16.))
            .mt(u(16.))
            .p(u(16.))
            .border_1()
            .border_color(t.border)
            .rounded(u(RADIUS))
            .bg(t.surface)
            .flex()
            .flex_col()
            .gap(u(12.));
        if !crumbs.is_empty() {
            card = card.child(div().text_size(u(SM)).text_color(t.fg3).child(format!("{} ›", crumbs.join(" › "))));
        }
        card = card.child(
            div()
                .text_size(u(LG))
                .font_weight(FontWeight::MEDIUM)
                .line_height(gpui::relative(1.45))
                .child(tree::spans(
                    ElementId::Name(format!("nc·{id}").into()),
                    &n.spans,
                    t,
                    Some(on_ref.clone()),
                    Some(on_wiki.clone()),
                )),
        );
        if !n.notes.is_empty() {
            card = card.child(div().flex().flex_col().gap(px(2.)).text_size(u(MD)).text_color(t.fg2).children(
                n.notes.iter().enumerate().map(|(i, x)| {
                    div()
                        .when(x.diff == Some(tree::Diff::Add), |e| e.bg(t.add_bg).rounded(u(4.)).px(u(8.)))
                        .when(x.diff == Some(tree::Diff::Del), |e| {
                            e.bg(t.del_bg).rounded(u(4.)).px(u(8.)).line_through()
                        })
                        .child(tree::spans(
                            ElementId::Name(format!("nc·{id}·n{i}").into()),
                            &x.spans,
                            t,
                            Some(on_ref.clone()),
                            Some(on_wiki.clone()),
                        ))
                }),
            ));
        }
        for f in &flags {
            card = card.child(flag_line(f, Some(&v.m.names), t));
        }
        if let Some(s) = s {
            card = card.child(section(
                ElementId::Name(format!("nc-sec·{}#{id}", v.doc.path).into()),
                &s.heading,
                &s.lines,
                s.change.as_deref(),
                None,
                Some(crate::types::Anchor {
                    doc: Some(v.doc.path.clone()),
                    node: Some(v.m.name(id).to_string()),
                    ..Default::default()
                }),
                t,
                window,
                cx,
            ));
        }
        if !has && !named.is_empty() {
            let unchanged = v.doc.status == "unchanged" && v.links.is_empty();
            let mut block = div().flex().flex_col().gap(u(8.)).child(
                div()
                    .text_size(u(SM))
                    .text_color(t.fg3)
                    .child(format!("The code it names{}", if unchanged { "" } else { ", unchanged here" })),
            );
            for p in &named {
                block = block.child(self.named_code(p, t, cx));
            }
            card = card.child(block);
        }
        if !has && named.is_empty() && s.is_none() && flags.is_empty() {
            card = card.child(
                div()
                    .text_size(u(MD))
                    .text_color(t.fg3)
                    .py(u(4.))
                    .px(px(2.))
                    .child("This node names no code and has no section."),
            );
        }
        Some(card.into_any_element())
    }

    /// The lines a code reference names: its symbol's, a few around its line, or the file's start (Review.tsx#NamedCode).
    pub(crate) fn named_code(&mut self, p: &Place, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let key = format!(
            "{}#{}",
            p.path,
            p.symbol.clone().or(p.line.map(|l| l.to_string())).unwrap_or_default()
        );
        if !self.named.contains_key(&key) {
            self.named.insert(key.clone(), None);
            self.read_named(key.clone(), p.clone(), cx);
        }
        let got = self.named.get(&key).cloned().flatten();
        let (dir, name) = match p.path.rfind('/') {
            Some(i) => (p.path[..=i].to_string(), p.path[i + 1..].to_string()),
            None => (String::new(), p.path.clone()),
        };
        let ws = self.ws.clone();
        let place = p.clone();
        let head = div()
            .flex()
            .items_center()
            .gap(u(8.))
            .px(u(12.))
            .h(u(40.))
            .border_b_1()
            .border_color(t.border)
            .child(ui::file_icon(&p.path, false, false, 14., t))
            .child(
                div()
                    .min_w_0()
                    .truncate()
                    .font_family(theme::MONO)
                    .text_size(u(MD))
                    .child(div().flex().child(div().text_color(t.fg3).child(dir)).child(name)),
            )
            .child(
                div().text_size(u(SM)).text_color(t.fg3).child(
                    p.symbol
                        .as_ref()
                        .map(|s| format!("#{s}"))
                        .or(p.line.map(|l| format!("line {l}")))
                        .unwrap_or_default(),
                ),
            )
            .child(div().flex_1())
            .child(
                btn(ElementId::Name(format!("named-open·{key}").into()), Kind::Icon)
                    .tip("Open the whole file")
                    .with(|d| d.size(u(24.)))
                    .child(icon("external", 13., t.fg2))
                    .click(move |_, _, cx| {
                        let place = place.clone();
                        ws.update(cx, |w, cx| {
                            let entry = w.route.entry.clone();
                            w.go(
                                Route {
                                    view: View::Files,
                                    file: Some(place.path.clone()),
                                    line: place.line,
                                    symbol: place.symbol.clone(),
                                    entry,
                                    side: Some(Side::Head),
                                    ..Default::default()
                                },
                                cx,
                            )
                        })
                    }),
            );
        let faint = |s: String| div().px(u(16.)).py(u(8.)).text_size(u(MD)).text_color(t.fg3).child(s);
        let body: AnyElement = match got {
            None => faint("Reading…".into()).into_any_element(),
            Some(nt) if nt.lines.is_empty() && nt.range.is_none() && p.symbol.is_none() => {
                faint("This file is not there.".into()).into_any_element()
            }
            Some(nt) => match nt.range {
                None => faint(match &p.symbol {
                    Some(s) if !nt.lines.is_empty() => format!("No {s} in this file."),
                    _ => "This file is not there.".into(),
                })
                .into_any_element(),
                Some((a, b)) => {
                    let cap = b.min(a + 59);
                    let code = theme::prefs(cx).code;
                    let mut lines = div().flex().flex_col().py(u(4.)).font_family(theme::MONO).text_size(u(code));
                    for (i, l) in nt.lines.iter().enumerate().take(cap).skip(a - 1) {
                        let colored = nt.colors.as_ref().and_then(|c| c.get(i - (a - 1)).cloned());
                        let text = gpui::StyledText::new(l.clone());
                        let text = match colored {
                            Some(spans) => text.with_highlights(spans),
                            None => text,
                        };
                        lines = lines.child(
                            div()
                                .flex()
                                .min_h(u(code * 1.6))
                                .child(
                                    div()
                                        .w(u(46.))
                                        .flex_none()
                                        .pr(u(12.))
                                        .text_color(t.fg3)
                                        .flex()
                                        .justify_end()
                                        .child((i + 1).to_string()),
                                )
                                .child(div().whitespace_nowrap().child(text)),
                        );
                    }
                    if cap < b {
                        lines = lines.child(
                            div()
                                .px(u(16.))
                                .py(u(4.))
                                .text_size(u(SM))
                                .text_color(t.fg3)
                                .child(ui::plural(b - cap, "more line")),
                        );
                    }
                    div()
                        .id(ElementId::Name(format!("named-lines·{key}").into()))
                        .overflow_x_scroll()
                        .child(lines)
                        .into_any_element()
                }
            },
        };
        div()
            .border_1()
            .border_color(t.border)
            .rounded(u(RADIUS))
            .bg(t.surface)
            .overflow_hidden()
            .child(head)
            .child(body)
            .into_any_element()
    }

    /// A file as the change leaves it, else as the working tree holds it; its symbol's lines as the core finds them; colored off the
    /// main thread.
    fn read_named(&mut self, key: String, p: Place, cx: &mut Context<Self>) {
        let w = self.ws.read(cx);
        let (server, name, entry) = (w.server.clone(), w.name.clone(), w.route.entry.clone());
        let dark = theme::prefs(cx).theme == "dark";
        let job = cx.background_spawn(async move {
            let enc = crate::api::enc(&p.path);
            let head = match &entry {
                Some(e) => server
                    .text(&format!(
                        "/api/file?{}&path={enc}&entry={}&side=head",
                        of(&name),
                        crate::api::enc(e)
                    ))
                    .ok()
                    .flatten(),
                None => None,
            };
            let text = match head {
                Some(t) => Some(t),
                None => server.text(&format!("/api/file?{}&path={enc}", of(&name))).ok().flatten(),
            };
            let Some(text) = text else {
                return NamedText {
                    lines: Arc::new(vec![]),
                    range: None,
                    colors: None,
                };
            };
            let lines: Vec<String> = text.split('\n').map(str::to_string).collect();
            let range = match (&p.symbol, p.line) {
                (Some(sym), _) => {
                    #[derive(serde::Deserialize)]
                    struct Out {
                        symbols: Vec<Option<(usize, usize)>>,
                    }
                    server
                        .post::<_, Out>(
                            &format!("/api/parse?{}", of(&name)),
                            &serde_json::json!({ "symbols": [{ "text": text, "symbol": sym }] }),
                        )
                        .ok()
                        .and_then(|o| o.symbols.into_iter().next().flatten())
                }
                (None, Some(l)) => Some(((l as usize).saturating_sub(3).max(1), (l as usize + 14).min(lines.len()))),
                (None, None) => Some((1, lines.len().min(24))),
            };
            let colors = range.and_then(|(a, b)| {
                let cap = b.min(a + 59);
                crate::highlight::lines(&p.path, lines[a - 1..cap.min(lines.len())].iter().map(String::as_str), dark).map(Arc::new)
            });
            NamedText {
                lines: Arc::new(lines),
                range,
                colors,
            }
        });
        cx.spawn(async move |this, cx| {
            let nt = job.await;
            this.update(cx, |this, cx| {
                this.named.insert(key, Some(nt));
                cx.notify()
            })
            .ok();
        })
        .detach();
    }
}

/// A doc a wikilink names, as the catalog has it: the link with .md, else the one doc that ends in it (links.ts#resolveLink).
pub fn resolve_doc(cat: &crate::types::Catalog, link: &str) -> Option<String> {
    let p = link.strip_prefix("./").or_else(|| link.strip_prefix('/')).unwrap_or(link);
    let p = if p.to_ascii_lowercase().ends_with(".md") {
        &p[..p.len() - 3]
    } else {
        p
    };
    let docs: Vec<&str> = cat.flows.iter().map(|f| f.path.as_str()).collect();
    let exact = format!("{p}.md");
    if docs.contains(&exact.as_str()) {
        return Some(exact);
    }
    let end = format!("/{p}.md");
    let ends: Vec<&&str> = docs.iter().filter(|d| d.ends_with(&end)).collect();
    (ends.len() == 1).then(|| ends[0].to_string())
}

/// A code reference pressed: its file in Files, at its line or symbol, on the change's head.
pub fn open_ref(ws: &gpui::Entity<crate::store::Workspace>) -> Rc<dyn Fn(&Place, &mut Window, &mut App)> {
    let ws = ws.clone();
    Rc::new(move |p: &Place, _, cx| {
        let p = p.clone();
        ws.update(cx, |w, cx| {
            let entry = w.route.entry.clone();
            w.go(
                Route {
                    view: View::Files,
                    file: Some(p.path),
                    line: p.line,
                    symbol: p.symbol,
                    entry,
                    side: Some(Side::Head),
                    ..Default::default()
                },
                cx,
            )
        })
    })
}

/// A flag under its node: its kind and words (.flagline).
pub fn flag_line(f: &crate::types::Flag, names: Option<&HashMap<String, String>>, t: &Theme) -> AnyElement {
    div()
        .flex()
        .gap(u(8.))
        .items_start()
        .px(u(12.))
        .py(u(4.))
        .rounded(u(theme::RADIUS_S))
        .bg(t.amber_soft)
        .text_color(t.amber)
        .text_size(u(MD))
        .line_height(u(20.))
        .child(div().mt(u(3.)).child(icon("flag", 14., t.amber)))
        .child(
            div()
                .flex_1()
                .child(div().font_weight(FontWeight::SEMIBOLD).child(format!("{}:", kind(&f.kind).0)))
                .child(derive::flag_words(f, names)),
        )
        .into_any_element()
}

/// What hangs under a node when it opens: its flags and its section (Review.tsx#Attachments).
fn attachments(
    v: &DocView,
    id: &str,
    close: Option<Rc<dyn Fn(&mut Window, &mut App)>>,
    t: &Theme,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let mut out = div().flex().flex_col().gap(u(8.));
    for f in v.flags.get(id).into_iter().flatten() {
        out = out.child(flag_line(f, Some(&v.m.names), t));
    }
    if let Some(s) = v.sections.get(id) {
        out = out.child(section(
            ElementId::Name(format!("sec·{}#{id}", v.doc.path).into()),
            &s.heading,
            &s.lines,
            s.change.as_deref(),
            close,
            Some(crate::types::Anchor {
                doc: Some(v.doc.path.clone()),
                node: Some(v.m.name(id).to_string()),
                ..Default::default()
            }),
            t,
            window,
            cx,
        ));
    }
    out.into_any_element()
}

/// A section: read as text, or as its diff; one added whole reads better as text, a changed or removed one as its diff
/// (Review.tsx#Section).
#[allow(clippy::too_many_arguments)]
pub fn section(
    id: ElementId,
    heading: &str,
    lines: &[String],
    change: Option<&str>,
    close: Option<Rc<dyn Fn(&mut Window, &mut App)>>,
    at: Option<crate::types::Anchor>,
    t: &Theme,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let diff0 = matches!(change, Some("~" | "-"));
    let mode = window.use_keyed_state(ElementId::Name(format!("{id:?}·as").into()), cx, move |_, _| diff0);
    let as_diff = *mode.read(cx);
    let after: String = lines
        .iter()
        .filter(|l| !l.starts_with('-'))
        .map(|l| l.get(1..).unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n");
    let m = mode.clone();
    let head = div()
        .flex()
        .items_center()
        .gap(u(8.))
        .px(u(12.))
        .py(u(8.))
        .border_b_1()
        .border_color(t.border)
        .bg(t.bg2)
        .text_size(u(SM))
        .text_color(t.fg2)
        .child(format!("§ {heading}"))
        .when_some(change, |e, c| {
            let (fg, bg, w) = match c {
                "+" => (t.green, t.green_soft, "added"),
                "-" => (t.red, t.red_soft, "removed"),
                _ => (t.amber, t.amber_soft, "changed"),
            };
            e.child(ui::badge(w, fg, bg))
        })
        .child(div().flex_1())
        .child(ui::segmented(
            &format!("{id:?}·seg"),
            &["Read", "Diff"],
            usize::from(as_diff),
            56.,
            t,
            move |i, _, cx| {
                m.update(cx, |v, cx| {
                    *v = i == 1;
                    cx.notify()
                })
            },
        ))
        .when_some(close, |e, f| {
            e.child(
                btn(ElementId::Name(format!("{id:?}·close").into()), Kind::Icon)
                    .tip("Close the section")
                    .with(|d| d.size(u(24.)))
                    .child(icon("x", 14., t.fg2))
                    .click(move |_, w, cx| f(w, cx)),
            )
        });
    let body: AnyElement = if as_diff {
        div()
            .flex()
            .flex_col()
            .font_family(theme::MONO)
            .text_size(u(MD))
            .line_height(u(20.))
            .children(lines.iter().map(|l| {
                let rest = l.get(1..).unwrap_or("");
                div()
                    .px(u(8.))
                    .rounded(u(4.))
                    .whitespace_normal()
                    .when(l.starts_with('+'), |e| e.bg(t.add_bg).text_color(t.fg))
                    .when(l.starts_with('-'), |e| e.bg(t.del_bg).text_color(t.fg2).line_through())
                    .child(if rest.is_empty() { " ".to_string() } else { rest.to_string() })
            }))
            .into_any_element()
    } else {
        super::md::prose_at(&id, &after, t, at)
    };
    div()
        .id(id)
        .border_1()
        .border_color(t.border)
        .rounded(u(RADIUS))
        .bg(t.surface)
        .overflow_hidden()
        .text_size(u(BASE))
        .line_height(gpui::relative(1.6))
        .on_click(|_, _, cx| cx.stop_propagation())
        .child(head)
        .child(div().px(u(16.)).py(u(12.)).child(body))
        .into_any_element()
}

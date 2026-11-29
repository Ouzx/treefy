//! A tree doc read whole, in the docs atlas's side, as the web app's (apps/local/app/ui/Docs.tsx#DocPanel): where it hangs from the root,
//! its tree with folds and details, its sections as prose, lit as the pointer reads them; then on this page, the docs that link here,
//! the code it names, the history of the node in view in the code, and the doc's own history. The server reads the doc as the core does
//! (/api/parse), so its tree and sections match the web app's.

use crate::api::{enc, of};
use crate::store::{Route, View, Workspace};
use crate::theme::{self, BASE, LG, MD, RADIUS, RADIUS_L, SM, XXL, Theme, u};
use crate::types::{Anchor, Catalog, Commit, History, SectionChange};
use crate::ui::{self, Kind, btn, icon};
use crate::views::atlas::AtlasFacts;
use crate::views::review::flowpane::{open_ref, resolve_doc};
use crate::views::review::{empty, loading, md};
use crate::views::tree::{self, Decor, FlowTree, Model, Place, Tree};
use gpui::{
    AnyElement, App, AppContext, Bounds, Context, ElementId, Entity, FontWeight, InteractiveElement, IntoElement, ParentElement, Pixels, Render,
    ScrollHandle, StatefulInteractiveElement, Styled, Task, Window, div, point, prelude::FluentBuilder, px,
};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

/// A doc as the server read it: its tree's model, and its sections, each a heading, the node it names and its text.
struct Read {
    m: Model,
    sections: Vec<SectionChange>,
}

/// A section's text, from the lines the server gave it (each with its diff's mark first).
fn body(s: &SectionChange) -> String {
    s.lines.iter().map(|l| l.get(1..).unwrap_or("")).collect::<Vec<_>>().join("\n")
}

/// Where a doc hangs from the root: each doc above it through the nodes that attach it, root first (Docs.tsx#crumbs).
fn crumbs(cat: &Catalog, path: &str) -> Vec<(String, String)> {
    let mut parent: HashMap<String, String> = HashMap::new();
    let mut queue: std::collections::VecDeque<String> = cat.root.clone().into_iter().collect();
    let mut seen: HashSet<String> = queue.iter().cloned().collect();
    while let Some(at) = queue.pop_front() {
        for a in cat.flows.iter().find(|f| f.path == at).map(|f| f.attach.as_slice()).unwrap_or(&[]) {
            if seen.insert(a.doc.clone()) {
                parent.insert(a.doc.clone(), at.clone());
                queue.push_back(a.doc.clone());
            }
        }
    }
    let title = |p: &str| cat.flows.iter().find(|f| f.path == p).map_or_else(|| p.to_string(), |f| f.title.clone());
    let mut out = vec![];
    let mut at = Some(path.to_string());
    while let Some(p) = at {
        out.insert(0, (p.clone(), title(&p)));
        at = parent.get(&p).cloned().filter(|x| !out.iter().any(|(d, _)| d == x));
    }
    out
}

/// The docs that name this one: the ones whose nodes attach it, else the ones whose wikilinks open it (Docs.tsx#backlinks).
fn backlinks(cat: &Catalog, facts: &AtlasFacts, path: &str) -> Vec<(String, String, &'static str)> {
    cat.flows
        .iter()
        .filter(|f| f.path != path)
        .filter_map(|f| {
            if f.attach.iter().any(|a| a.doc == path) {
                Some((f.path.clone(), f.title.clone(), "attaches"))
            } else if facts.docs.iter().any(|d| d.path == f.path && d.links.iter().any(|l| l == path)) {
                Some((f.path.clone(), f.title.clone(), "links"))
            } else {
                None
            }
        })
        .collect()
}

/// Every code place the doc's nodes name, once each, in the tree's order.
fn code_of(m: &Model) -> Vec<Place> {
    let mut out: Vec<Place> = vec![];
    for id in &m.order {
        for p in tree::places(&m.by_id[id]) {
            if !out.iter().any(|x| x.path == p.path && x.symbol == p.symbol && x.line == p.line) {
                out.push(p);
            }
        }
    }
    out
}

pub struct DocPanel {
    ws: Entity<Workspace>,
    pub path: String,
    /// None while it's read; Some(None) when it has no tree
    doc: Option<Option<Rc<Read>>>,
    log: Vec<Commit>,
    closed: HashSet<String>,
    hot: Option<String>,
    /// The node the route asked for, gone to once the doc is read
    want: Option<String>,
    scroll: ScrollHandle,
    /// Where each section was drawn last, by its node, to go to it
    secs: Rc<RefCell<Vec<(String, Bounds<Pixels>)>>>,
    /// The history of the node in view in the code: the node, its commits once read, whether they're cut
    history: Option<(String, Option<Result<(Vec<Commit>, bool), String>>)>,
    pub facts: Arc<AtlasFacts>,
    tasks: Vec<Task<()>>,
}

impl DocPanel {
    pub fn new(ws: Entity<Workspace>, path: String, node: Option<String>, cx: &mut Context<Self>) -> Self {
        let mut p = DocPanel {
            ws,
            path,
            doc: None,
            log: vec![],
            closed: HashSet::new(),
            hot: node.clone(),
            want: node,
            scroll: ScrollHandle::new(),
            secs: Rc::default(),
            history: None,
            facts: Arc::default(),
            tasks: vec![],
        };
        p.read(cx);
        p
    }

    /// Reads the doc and its history: its tree and sections parsed by the server, as the core reads them.
    fn read(&mut self, cx: &mut Context<Self>) {
        let ws = self.ws.read(cx);
        let (server, name) = (ws.server.clone(), ws.name.clone());
        let flow = ws
            .project
            .as_ref()
            .and_then(|p| p.catalog.flows.iter().find(|f| f.path == self.path).cloned());
        let path = self.path.clone();
        let job = cx.background_spawn(async move {
            #[derive(serde::Deserialize)]
            struct Doc {
                sections: Vec<SectionChange>,
                parsed: Tree,
            }
            #[derive(serde::Deserialize)]
            struct Out {
                trees: Vec<Tree>,
                docs: Vec<Option<Doc>>,
            }
            let log = server.get::<Vec<Commit>>(&format!("/api/log?{}&path={}", of(&name), enc(&path))).unwrap_or_default();
            let text = server.text(&format!("/api/file?{}&path={}", of(&name), enc(&path)))?;
            let out: Out = server.post(
                &format!("/api/parse?{}", of(&name)),
                &serde_json::json!({
                    "trees": flow.iter().map(|f| f.tree.clone()).collect::<Vec<_>>(),
                    "docs": text.into_iter().collect::<Vec<_>>(),
                }),
            )?;
            let read = match (out.docs.into_iter().next().flatten(), out.trees.into_iter().next()) {
                (Some(d), _) => Some((d.parsed, d.sections)),
                (None, Some(t)) => Some((t, vec![])),
                _ => None,
            };
            Ok::<_, String>((read, log))
        });
        self.tasks.push(cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                match r {
                    Ok((read, log)) => {
                        this.doc = Some(read.map(|(t, sections)| {
                            Rc::new(Read {
                                m: Model::new(Arc::new(t)),
                                sections,
                            })
                        }));
                        this.log = log;
                    }
                    Err(e) => {
                        this.doc = Some(None);
                        this.ws.update(cx, |w, cx| w.toast(format!("The doc wasn't read: {e}"), cx));
                    }
                }
                cx.notify();
            })
            .ok();
        }));
    }

    /// Goes to a node: lit, its section brought to the top on a short glide.
    pub fn show_node(&mut self, id: String, cx: &mut Context<Self>) {
        self.hot = Some(id.clone());
        let Some(b) = self.secs.borrow().iter().find(|(x, _)| *x == id).map(|x| x.1) else {
            self.want = Some(id);
            return cx.notify();
        };
        let (top, from) = (self.scroll.bounds().origin.y, self.scroll.offset());
        let max = self.scroll.max_offset().y;
        let to = (from.y - (b.origin.y - top) + u(12.)).clamp(-max, px(0.));
        let scroll = self.scroll.clone();
        let still = cx.reduce_motion();
        self.tasks.push(cx.spawn(async move |this, cx| {
            let steps = if still { 1 } else { 14 };
            for k in 1..=steps {
                let p = k as f32 / steps as f32;
                let e = 1. - (1. - p).powi(3);
                scroll.set_offset(point(from.x, from.y + (to - from.y) * e));
                if this.update(cx, |_, cx| cx.notify()).is_err() {
                    return;
                }
                cx.background_executor().timer(Duration::from_millis(16)).await;
            }
        }));
        cx.notify();
    }

    /// Reads the history of the node in view in the code: each symbol's or line's commits, newest first, a moment after it settles.
    fn want_history(&mut self, hot: &str, m: &Model, cx: &mut Context<Self>) {
        if self.history.as_ref().is_some_and(|h| h.0 == hot) {
            return;
        }
        let asks: Vec<Place> = m
            .by_id
            .get(hot)
            .map(tree::places)
            .unwrap_or_default()
            .into_iter()
            .filter(|p| p.symbol.is_some() || p.line.is_some())
            .fold(vec![], |mut v, p| {
                if !v.iter().any(|x: &Place| x.path == p.path && x.symbol == p.symbol && x.line == p.line) {
                    v.push(p);
                }
                v
            });
        self.history = Some((hot.to_string(), None));
        if asks.is_empty() {
            return;
        }
        let ws = self.ws.read(cx);
        let (server, name) = (ws.server.clone(), ws.name.clone());
        let at = hot.to_string();
        self.tasks.push(cx.spawn(async move |this, cx| {
            // Asked a moment after the pointer settles: one passing over sections asks once
            cx.background_executor().timer(Duration::from_millis(150)).await;
            if this.read_with(cx, |this, _| this.history.as_ref().is_none_or(|h| h.0 != at)).unwrap_or(true) {
                return;
            }
            let got = cx
                .background_spawn(async move {
                    let mut all: Vec<Commit> = vec![];
                    let mut cut = false;
                    for a in asks {
                        let q = match (&a.symbol, a.line) {
                            (Some(s), _) => format!("/api/history?{}&path={}&symbol={}", of(&name), enc(&a.path), enc(s)),
                            (None, Some(l)) => format!("/api/history?{}&path={}&lines={l},{l}", of(&name), enc(&a.path)),
                            _ => continue,
                        };
                        if let Some(h) = server.get_opt::<History>(&q)? {
                            cut |= h.cut;
                            for c in h.commits {
                                if !all.iter().any(|x| x.rev == c.rev) {
                                    all.push(c);
                                }
                            }
                        }
                    }
                    all.sort_by(|a, b| b.date.cmp(&a.date));
                    Ok::<_, String>((all, cut))
                })
                .await;
            this.update(cx, |this, cx| {
                if let Some(h) = this.history.as_mut().filter(|h| h.0 == at) {
                    h.1 = Some(got);
                    cx.notify();
                }
            })
            .ok();
        }));
    }

    fn go(&self, r: Route, cx: &mut App) {
        self.ws.update(cx, |w, cx| w.go(r, cx));
    }

    fn open_doc(ws: &Entity<Workspace>, doc: String, cx: &mut App) {
        ws.update(cx, |w, cx| {
            w.go(
                Route {
                    view: View::Docs,
                    doc: Some(doc),
                    ..Default::default()
                },
                cx,
            )
        });
    }

    /// The article: where the doc hangs, its title and facts, its tree, its sections.
    fn article(&mut self, read: &Rc<Read>, cat: &Catalog, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let m = &read.m;
        let path = self.path.clone();
        let sec_of: HashMap<&str, &SectionChange> = read
            .sections
            .iter()
            .filter(|s| !s.heading.is_empty())
            .filter_map(|s| Some((s.node.as_deref()?, s)))
            .collect();
        let code = code_of(m);
        let me = cx.entity();
        let ws = self.ws.clone();
        let crumbs = crumbs(cat, &path);
        let last = crumbs.len().saturating_sub(1);
        let crumb_row = div().flex().flex_wrap().items_center().gap(u(8.)).mb(u(16.)).text_size(u(MD)).text_color(t.fg3).children(
            crumbs.into_iter().enumerate().flat_map(|(i, (doc, title))| {
                let ws = ws.clone();
                let sep = (i > 0).then(|| div().child("›").into_any_element());
                let fg = if i == last { t.fg } else { t.fg2 };
                let b = div()
                    .id(ElementId::NamedInteger("dp-crumb".into(), i as u64))
                    .cursor_pointer()
                    .text_color(fg)
                    .hover(|s| s.text_color(t.fg))
                    .child(title)
                    .on_click(move |_, _, cx| Self::open_doc(&ws, doc.clone(), cx))
                    .into_any_element();
                sep.into_iter().chain(std::iter::once(b))
            }),
        );
        let title = cat.flows.iter().find(|f| f.path == path).map_or_else(|| path.clone(), |f| f.title.clone());
        let latest = self.log.first();
        let meta = div()
            .mt(u(12.))
            .flex()
            .flex_wrap()
            .items_center()
            .gap(u(12.))
            .text_size(u(MD))
            .text_color(t.fg2)
            .child(div().font_family(theme::MONO).child(path.clone()))
            .child(ui::badge(ui::plural(m.order.len(), "node"), t.fg2, t.hover))
            .when(!code.is_empty(), |d| {
                d.child(ui::badge(ui::plural(code.len(), "code reference"), t.accent, t.accent_soft))
            })
            .when(cat.root.as_deref() == Some(path.as_str()), |d| d.child(ui::badge("root tree", t.purple, t.purple_soft)))
            .when_some(latest, |d, c| {
                d.child(div().text_color(t.fg3).child(format!("changed {} by {}", ui::ago(&c.date), c.author)))
            });
        // The tree, its sections marked, a fold's hidden count on its node
        let closed = self.closed.clone();
        let order = m.order.clone();
        let has: HashSet<String> = sec_of.keys().map(|s| s.to_string()).collect();
        let decor = Rc::new(move |id: &str| Decor {
            section: has.contains(id).then_some(false),
            hidden: if closed.contains(id) {
                let under = format!("{id}.");
                order.iter().filter(|x| x.starts_with(&under)).count()
            } else {
                0
            },
            ..Default::default()
        });
        let mut ft = FlowTree::new(format!("dp·{path}"), tree::groups(&m.tree, &self.closed, None));
        ft.doc = Some(path.clone());
        ft.sel = self.hot.clone();
        ft.decor = Some(decor);
        let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me.clone());
        ft.on_press = Some(Rc::new(move |id, _, cx| m1.update(cx, |p, cx| p.show_node(id.to_string(), cx))));
        ft.on_open = Some(Rc::new(move |id, _, cx| m2.update(cx, |p, cx| p.show_node(id.to_string(), cx))));
        ft.on_fold = Some(Rc::new(move |id, _, cx| {
            m3.update(cx, |p, cx| {
                if !p.closed.remove(id) {
                    p.closed.insert(id.to_string());
                }
                cx.notify()
            })
        }));
        let names = m.names.clone();
        let (doc, ws2) = (path.clone(), self.ws.clone());
        ft.on_comment = Some(Rc::new(move |id, _, cx| {
            let a = Anchor {
                doc: Some(doc.clone()),
                node: Some(names.get(id).cloned().unwrap_or_else(|| id.to_string())),
                ..Default::default()
            };
            ws2.update(cx, |w, cx| w.pin(a, cx))
        }));
        ft.on_ref = Some(open_ref(&self.ws));
        let (cat2, ws3) = (cat.clone(), self.ws.clone());
        ft.on_wiki = Some(Rc::new(move |l, _, cx| {
            if let Some(to) = resolve_doc(&cat2, &l.doc) {
                Self::open_doc(&ws3, to, cx)
            }
        }));
        let folds: Vec<String> = m
            .order
            .iter()
            .filter(|id| id.contains('.') && m.order.iter().any(|x| x.starts_with(&format!("{id}."))))
            .cloned()
            .collect();
        let treecard = div()
            .mt(u(28.))
            .border_1()
            .border_color(t.border)
            .rounded(u(RADIUS_L))
            .bg(t.bg2)
            .overflow_hidden()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .px(u(12.))
                    .py(u(8.))
                    .border_b_1()
                    .border_color(t.border)
                    .bg(t.surface)
                    .text_size(u(SM))
                    .text_color(t.fg2)
                    .child("Tree")
                    .child(div().flex_1())
                    .child(tree::details_toggle(t, cx))
                    .child(btn("dp-fold", Kind::Ghost).small().child("Fold").click(move |_, _, cx| {
                        let f = folds.clone();
                        m4.update(cx, |p, cx| {
                            p.closed = f.into_iter().collect();
                            cx.notify()
                        })
                    }))
                    .child({
                        let me = me.clone();
                        btn("dp-unfold", Kind::Ghost).small().child("Unfold").click(move |_, _, cx| {
                            me.update(cx, |p, cx| {
                                p.closed.clear();
                                cx.notify()
                            })
                        })
                    }),
            )
            .child(div().pt(u(8.)).pb(u(12.)).child(ft.render(window, cx).pt(px(0.)).pb(px(0.))));
        // The sections, each by the node it explains, then the ones no node names
        let mut ids: Vec<String> = vec![];
        let mut secs: Vec<AnyElement> = vec![];
        if let Some(intro) = read.sections.iter().find(|s| s.heading.is_empty()).map(body).filter(|b| !b.trim().is_empty()) {
            ids.push(String::new());
            secs.push(
                div()
                    .px(u(12.))
                    .py(u(8.))
                    .child(md::prose(&ElementId::Name("dp-intro".into()), &intro, t))
                    .into_any_element(),
            );
        }
        for id in m.order.iter().filter(|id| sec_of.contains_key(id.as_str())) {
            let s = sec_of[id.as_str()];
            let hot = self.hot.as_deref() == Some(id.as_str());
            let chip = {
                let parts: Vec<&str> = id.split('.').collect();
                if parts.len() > 1 {
                    format!(
                        "node {}",
                        parts[1..]
                            .iter()
                            .map(|n| n.parse::<usize>().map_or_else(|_| n.to_string(), |n| (n + 1).to_string()))
                            .collect::<Vec<_>>()
                            .join(".")
                    )
                } else {
                    "root".into()
                }
            };
            let (me, idc) = (me.clone(), id.clone());
            ids.push(id.clone());
            secs.push(
                div()
                    .id(ElementId::Name(format!("dp-sec·{id}").into()))
                    .px(u(12.))
                    .py(u(8.))
                    .rounded(u(RADIUS))
                    .border_l_2()
                    .border_color(if hot { t.accent } else { theme::fade(t.accent, 0.) })
                    .when(hot, |d| d.bg(t.hover))
                    .on_hover(move |on, _, cx| {
                        if *on {
                            me.update(cx, |p, cx| {
                                if p.hot.as_deref() != Some(idc.as_str()) {
                                    p.hot = Some(idc.clone());
                                    cx.notify()
                                }
                            })
                        }
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(8.))
                            .mb(u(4.))
                            .text_size(u(LG))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(s.heading.clone())
                            .child(ui::badge(chip, t.fg3, t.hover)),
                    )
                    .child(md::prose_at(
                        &ElementId::Name(format!("dp-body·{id}").into()),
                        &body(s),
                        t,
                        Some(Anchor {
                            doc: Some(path.clone()),
                            node: Some(m.name(id).to_string()),
                            ..Default::default()
                        }),
                    ))
                    .into_any_element(),
            );
        }
        for (k, s) in read
            .sections
            .iter()
            .filter(|s| !s.heading.is_empty() && !s.node.as_deref().is_some_and(|n| m.by_id.contains_key(n)))
            .enumerate()
        {
            ids.push(String::new());
            secs.push(
                div()
                    .px(u(12.))
                    .py(u(8.))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(8.))
                            .mb(u(4.))
                            .text_size(u(LG))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(s.heading.clone())
                            .child(ui::badge("no node", t.purple, t.purple_soft)),
                    )
                    .child(md::prose(&ElementId::NamedInteger("dp-loose".into(), k as u64), &body(s), t))
                    .into_any_element(),
            );
        }
        if secs.is_empty() {
            ids.push(String::new());
            secs.push(
                div()
                    .px(u(12.))
                    .text_color(t.fg3)
                    .child("This doc has no sections: its tree says it all.")
                    .into_any_element(),
            );
        }
        let cell = self.secs.clone();
        div()
            .px(u(24.))
            .pt(u(20.))
            .pb(u(28.))
            .child(crumb_row)
            .child(
                div()
                    .text_size(u(XXL))
                    .font_weight(FontWeight::SEMIBOLD)
                    .line_height(gpui::relative(1.1))
                    .child(title),
            )
            .child(meta)
            .child(treecard)
            .child(
                div()
                    .mt(u(24.))
                    .mx(u(-12.))
                    .flex()
                    .flex_col()
                    .gap(u(8.))
                    .text_size(u(BASE))
                    .on_children_prepainted(move |bounds, _, _| {
                        *cell.borrow_mut() = ids.iter().cloned().zip(bounds).filter(|(id, _)| !id.is_empty()).collect();
                    })
                    .children(secs),
            )
            .into_any_element()
    }

    /// On this page, the docs that link here, the code it names, the node in view in the code, and the doc's history (.rail).
    fn rail(&mut self, read: &Rc<Read>, cat: &Catalog, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let m = &read.m;
        let me = cx.entity();
        let path = self.path.clone();
        let head = |glyph: Option<&str>, text: String| {
            div()
                .mb(u(8.))
                .flex()
                .items_center()
                .gap(u(6.))
                .text_size(u(SM))
                .font_weight(FontWeight::MEDIUM)
                .text_color(t.fg3)
                .children(glyph.map(|g| icon(g, 12., t.fg3)))
                .child(text)
        };
        let li = |id: ElementId, fg: gpui::Hsla| {
            div()
                .id(id)
                .w_full()
                .py(u(4.))
                .flex()
                .items_baseline()
                .gap(u(8.))
                .text_size(u(MD))
                .text_color(fg)
                .cursor_pointer()
                .hover(|s| s.text_color(t.fg))
        };
        let mono = |s: String| {
            div()
                .font_family(theme::MONO)
                .text_size(u(SM))
                .text_color(t.fg3)
                .truncate()
                .child(s)
        };
        let mut parts: Vec<AnyElement> = vec![];
        let with: Vec<(String, String)> = m
            .order
            .iter()
            .filter_map(|id| {
                read.sections
                    .iter()
                    .find(|s| !s.heading.is_empty() && s.node.as_deref() == Some(id))
                    .map(|s| (id.clone(), s.heading.clone()))
            })
            .collect();
        if !with.is_empty() {
            parts.push(
                div()
                    .child(head(None, "On this page".into()))
                    .children(with.into_iter().enumerate().map(|(i, (id, h))| {
                        let me = me.clone();
                        let fg = if self.hot.as_deref() == Some(id.as_str()) { t.fg } else { t.fg2 };
                        li(ElementId::NamedInteger("dp-toc".into(), i as u64), fg)
                            .child(h)
                            .on_click(move |_, _, cx| me.update(cx, |p, cx| p.show_node(id.clone(), cx)))
                    }))
                    .into_any_element(),
            );
        }
        let back = backlinks(cat, &self.facts, &path);
        let ws = self.ws.clone();
        parts.push(
            div()
                .child(head(Some("link"), "Linked from".into()))
                .when(back.is_empty(), |d| {
                    d.child(div().text_size(u(MD)).text_color(t.fg3).child(if cat.root.as_deref() == Some(path.as_str()) {
                        "This is the root: the top of every flow."
                    } else {
                        "No other doc links here."
                    }))
                })
                .children(back.into_iter().enumerate().map(|(i, (doc, title, how))| {
                    let ws = ws.clone();
                    let d2 = doc.clone();
                    li(ElementId::NamedInteger("dp-back".into(), i as u64), t.fg2)
                        .child(
                            div()
                                .min_w_0()
                                .child(div().child(format!("{title} · {how}")))
                                .child(mono(doc)),
                        )
                        .on_click(move |_, _, cx| Self::open_doc(&ws, d2.clone(), cx))
                }))
                .into_any_element(),
        );
        let code = code_of(m);
        if !code.is_empty() {
            let on_ref = open_ref(&self.ws);
            parts.push(
                div()
                    .child(head(Some("code"), "Code it names".into()))
                    .children(code.into_iter().enumerate().map(|(i, p)| {
                        let on_ref = on_ref.clone();
                        let words = format!(
                            "{}{}",
                            p.path,
                            p.symbol.as_ref().map_or_else(|| p.line.map_or(String::new(), |l| format!(":{l}")), |s| format!("#{s}"))
                        );
                        li(ElementId::NamedInteger("dp-code".into(), i as u64), t.fg2)
                            .child(mono(words))
                            .on_click(move |_, w, cx| on_ref(&p, w, cx))
                    }))
                    .into_any_element(),
            );
        }
        // The node in view, in the code: the commits that changed what it names
        if let Some(hot) = self.hot.clone().filter(|h| {
            m.by_id
                .get(h)
                .is_some_and(|n| tree::places(n).iter().any(|p| p.symbol.is_some() || p.line.is_some()))
        }) {
            self.want_history(&hot, m, cx);
            let name = m.names.get(&hot).cloned().unwrap_or_else(|| "This node".into());
            let body: AnyElement = match self.history.as_ref().and_then(|h| h.1.as_ref()) {
                None => div().text_size(u(MD)).text_color(t.fg3).child("Reading the history…").into_any_element(),
                Some(Err(e)) => div().text_size(u(MD)).text_color(t.fg3).child(e.clone()).into_any_element(),
                Some(Ok((c, _))) if c.is_empty() => {
                    div().text_size(u(MD)).text_color(t.fg3).child("No commit changed this yet.").into_any_element()
                }
                Some(Ok((c, cut))) => div()
                    .flex()
                    .flex_col()
                    .children(c.iter().enumerate().map(|(i, c)| {
                        let rev = c.rev.clone();
                        let ws = self.ws.clone();
                        li(ElementId::NamedInteger("dp-hx".into(), i as u64), t.fg2)
                            .items_center()
                            .child(ui::avatar(&c.author, 18.))
                            .child(
                                div()
                                    .min_w_0()
                                    .flex_1()
                                    .child(div().truncate().child(ui::emoji_text(&c.subject, MD)))
                                    .child(mono(format!("{} · {}", c.short, ui::ago(&c.date)))),
                            )
                            .on_click(move |_, _, cx| {
                                let rev = rev.clone();
                                ws.update(cx, |w, cx| {
                                    w.go(
                                        Route {
                                            view: View::Review,
                                            entry: Some(format!("commit:{rev}")),
                                            ..Default::default()
                                        },
                                        cx,
                                    )
                                })
                            })
                    }))
                    .when(*cut, |d| {
                        d.child(
                            div()
                                .text_size(u(MD))
                                .text_color(t.fg3)
                                .child(format!("The newest {}; older ones are cut.", c.len())),
                        )
                    })
                    .into_any_element(),
            };
            parts.push(
                div()
                    .child(head(Some("history"), format!("{name}, in the code")))
                    .child(body)
                    .into_any_element(),
            );
        }
        let entries: Vec<(String, String)> = self
            .ws
            .read(cx)
            .project
            .iter()
            .flat_map(|p| p.entries.iter())
            .filter_map(|e| match &e.target {
                crate::types::Target::Commit { rev, .. } => Some((rev.clone(), e.id.clone())),
                _ => None,
            })
            .collect();
        parts.push(
            div()
                .child(head(Some("history"), "History".into()))
                .when(self.log.is_empty(), |d| d.child(div().text_size(u(MD)).text_color(t.fg3).child("No commits yet.")))
                .children(self.log.iter().take(12).enumerate().map(|(i, c)| {
                    let entry = entries.iter().find(|(r, _)| *r == c.rev).map(|x| x.1.clone());
                    let me = me.clone();
                    let doc = path.clone();
                    li(ElementId::NamedInteger("dp-log".into(), i as u64), t.fg2)
                        .when(entry.is_none(), |d| d.cursor_default())
                        .child(
                            div()
                                .min_w_0()
                                .child(div().truncate().child(ui::emoji_text(&c.subject, MD)))
                                .child(mono(format!("{} · {}", c.short, ui::ago(&c.date)))),
                        )
                        .on_click(move |_, _, cx| {
                            if let Some(e) = entry.clone() {
                                let doc = doc.clone();
                                me.update(cx, |p, cx| {
                                    p.go(
                                        Route {
                                            view: View::Review,
                                            entry: Some(e),
                                            doc: Some(doc),
                                            ..Default::default()
                                        },
                                        cx,
                                    )
                                })
                            }
                        })
                }))
                .into_any_element(),
        );
        div()
            .border_t_1()
            .border_color(t.border)
            .px(u(20.))
            .pt(u(20.))
            .pb(u(40.))
            .flex()
            .flex_col()
            .gap(u(24.))
            .children(parts)
            .into_any_element()
    }
}

impl Render for DocPanel {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let Some(cat) = self.ws.read(cx).project.as_ref().map(|p| p.catalog.clone()) else {
            return div().size_full().into_any_element();
        };
        let body: AnyElement = match self.doc.clone() {
            None => loading("Reading the doc…", &t).into_any_element(),
            Some(None) => empty(
                "book",
                "Not a tree doc",
                Some(div().child(format!("{} has no tree after its title.", self.path)).into_any_element()),
                &t,
            )
            .into_any_element(),
            Some(Some(read)) => {
                // The node the route asked for, once its section is drawn; one with no section is only lit
                if let Some(w) = self.want.clone() {
                    if !read.sections.iter().any(|s| !s.heading.is_empty() && s.node.as_deref() == Some(w.as_str())) {
                        self.want = None;
                    } else if self.secs.borrow().iter().any(|(x, _)| *x == w) {
                        self.want = None;
                        self.show_node(w, cx);
                    } else {
                        cx.on_next_frame(window, |_, _, cx| cx.notify());
                    }
                }
                let article = self.article(&read, &cat, &t, window, cx);
                let rail = self.rail(&read, &cat, &t, cx);
                div()
                    .id("dp-scroll")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .child(article)
                    .child(rail)
                    .into_any_element()
            }
        };
        div().flex_1().min_h_0().flex().flex_col().child(body).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{Attach, Flow};

    fn flow(path: &str, title: &str, attach: &[&str]) -> Flow {
        Flow {
            path: path.into(),
            title: title.into(),
            tree: String::new(),
            attach: attach
                .iter()
                .map(|d| Attach {
                    node: "0.0".into(),
                    doc: d.to_string(),
                    at: None,
                })
                .collect(),
            variants: vec![],
        }
    }

    #[test]
    fn where_a_doc_hangs_and_what_names_it() {
        let cat = Catalog {
            root: Some("docs/index.md".into()),
            flows: vec![
                flow("docs/index.md", "Shop", &["docs/a.md"]),
                flow("docs/a.md", "A", &["docs/b.md"]),
                flow("docs/b.md", "B", &[]),
                flow("docs/c.md", "C", &[]),
            ],
            ..Default::default()
        };
        let path = |c: Vec<(String, String)>| c.into_iter().map(|x| x.1).collect::<Vec<_>>();
        assert_eq!(path(crumbs(&cat, "docs/b.md")), ["Shop", "A", "B"]);
        // A doc the root doesn't reach stands alone
        assert_eq!(path(crumbs(&cat, "docs/c.md")), ["C"]);
        let facts = AtlasFacts {
            docs: vec![crate::views::atlas::DocFacts {
                path: "docs/c.md".into(),
                links: vec!["docs/b.md".into()],
                ..Default::default()
            }],
            ..Default::default()
        };
        assert_eq!(
            backlinks(&cat, &facts, "docs/b.md").into_iter().map(|x| (x.1, x.2)).collect::<Vec<_>>(),
            [("A".to_string(), "attaches"), ("C".to_string(), "links")]
        );
    }
}

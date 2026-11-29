//! The Docs view, as the web app's docs atlas (apps/local/app/ui/Atlas.tsx#Atlas with kind "docs"): the tree docs as one graph on the
//! stage (views/atlas.rs), stars in radial and force, a dot for each node of each doc's tree, lit along the paths to a change; beside it
//! the side: how many docs around which root, Light up a change, the change's flows and flags, Find a flow, and every doc as the root
//! tree draws them. A doc picked is read whole in the side, widened for it (views/docpanel.rs).
//! What needs the core's parser (each doc's nodes, links and code, a review's part in each doc) comes from the server's /api/atlas.

use super::atlas::{AtlasFacts, Stage, StageEvent, glyph_svg};
use super::docpanel::DocPanel;
use super::graph::{self, OutlineRow, Tone};
use super::prs::{badge, empty_card, field, fuzzy, words};
use crate::api::{enc, of};
use crate::input::{InputEvent, TextInput};
use crate::shell::Dismiss;
use crate::store::{Route, View, Workspace};
use crate::theme::{self, BASE, MD, RADIUS, RADIUS_S, SM, Theme, u};
use crate::types::{Catalog, Target};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AnyElement, App, AppContext, BoxShadow, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, InteractiveElement,
    IntoElement, ParentElement, Pixels, Point, Render, SharedString, StatefulInteractiveElement, Styled, Subscription, Task, Window,
    anchored, deferred, div, point, prelude::FluentBuilder, px, uniform_list,
};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

/// The docs a root reaches through the trees its nodes attach, root first; a doc already reached isn't walked again, so loops end
/// (packages/core/src/links.ts#reach).
pub fn reach(root: Option<&str>, attach: &HashMap<String, Vec<String>>) -> Vec<String> {
    let mut seen: Vec<String> = vec![];
    let mut todo: std::collections::VecDeque<String> = root.map(str::to_string).into_iter().collect();
    while let Some(d) = todo.pop_front() {
        if seen.contains(&d) {
            continue;
        }
        seen.push(d.clone());
        todo.extend(attach.get(&d).cloned().unwrap_or_default());
    }
    seen
}

/// The docs that changed, and every doc whose nodes attach one of them at any depth: where a review's paths light up
/// (packages/core/src/links.ts#leads).
pub fn leads(attach: &[(String, Vec<String>)], changed: &HashSet<String>) -> HashSet<String> {
    let mut out = changed.clone();
    let mut grew = true;
    while grew {
        grew = false;
        for (d, to) in attach {
            if !out.contains(d) && to.iter().any(|x| out.contains(x)) {
                out.insert(d.clone());
                grew = true;
            }
        }
    }
    out
}

/// Every tree doc as an outline: the root, what each attaches under it (once, the first place it is reached), then the docs it can't
/// reach (apps/local/app/ui/outline.tsx#outline).
pub fn outline(cat: &Catalog) -> Vec<OutlineRow> {
    let flows: HashMap<&str, &crate::types::Flow> = cat.flows.iter().map(|f| (f.path.as_str(), f)).collect();
    let mut out = vec![];
    let mut seen: HashSet<String> = HashSet::new();
    fn walk(path: &str, depth: usize, flows: &HashMap<&str, &crate::types::Flow>, seen: &mut HashSet<String>, out: &mut Vec<OutlineRow>) {
        let Some(f) = flows.get(path) else { return };
        if seen.contains(path) {
            return;
        }
        seen.insert(path.to_string());
        out.push(OutlineRow {
            path: path.into(),
            title: f.title.clone(),
            depth,
            loose: false,
        });
        let mut kids: Vec<&str> = vec![];
        for a in &f.attach {
            if !kids.contains(&a.doc.as_str()) {
                kids.push(&a.doc);
            }
        }
        let kids: Vec<&str> = kids.into_iter().filter(|d| flows.contains_key(d) && !seen.contains(*d)).collect();
        for d in kids {
            walk(d, depth + 1, flows, seen, out);
        }
    }
    if let Some(r) = &cat.root {
        walk(r, 0, &flows, &mut seen, &mut out);
    }
    let attach: HashMap<String, Vec<String>> = cat
        .flows
        .iter()
        .map(|f| (f.path.clone(), f.attach.iter().map(|a| a.doc.clone()).collect()))
        .collect();
    let reached: HashSet<String> = reach(cat.root.as_deref(), &attach).into_iter().collect();
    let mut rest: Vec<&crate::types::Flow> = cat.flows.iter().collect();
    rest.sort_by(|a, b| a.path.cmp(&b.path));
    for f in rest {
        if seen.insert(f.path.clone()) {
            out.push(OutlineRow {
                path: f.path.clone(),
                title: f.title.clone(),
                depth: 0,
                loose: cat.root.is_some() && !reached.contains(&f.path),
            });
        }
    }
    out
}

/// What a review does to the docs: each doc it touches with its status and each node's part, and the ones that changed.
#[derive(Default, Clone)]
pub struct Lit {
    pub docs: HashMap<String, (String, Vec<Option<Tone>>)>,
    pub changed: HashSet<String>,
}

pub fn lighting(f: &AtlasFacts) -> Lit {
    let tone = |s: &Option<String>| match s.as_deref() {
        Some("add") => Some(Tone::Add),
        Some("del") => Some(Tone::Del),
        Some("flag") => Some(Tone::Flag),
        _ => None,
    };
    Lit {
        docs: f
            .lit
            .iter()
            .map(|d| (d.path.clone(), (d.status.clone(), d.tones.iter().map(tone).collect())))
            .collect(),
        changed: f.lit.iter().filter(|d| d.status != "unchanged").map(|d| d.path.clone()).collect(),
    }
}

/// A doc as a star: its disc's radius by its tree, a dot for each node (96 at most), how many nodes.
#[derive(Clone, Debug, PartialEq)]
pub struct Star {
    pub r: f64,
    pub dots: Vec<Option<Tone>>,
    pub nodes: usize,
}

/// The tree docs around the root (apps/local/app/ui/Atlas.tsx#layout): each doc's star, what each attaches (once, among the docs), and
/// the cross-links, a node's wikilinks to a doc beyond the tree the root's attaches span, each pair once.
pub struct Geo {
    pub stars: HashMap<String, Star>,
    pub attach: Vec<(String, Vec<String>)>,
    pub cross: Vec<(String, String)>,
}

pub fn layout(cat: &Catalog, facts: &AtlasFacts, lit: &Lit) -> Geo {
    // The catalog's docs, and the ones only the review has
    let mut paths: Vec<String> = cat.flows.iter().map(|f| f.path.clone()).collect();
    for d in &facts.lit {
        if !paths.contains(&d.path) {
            paths.push(d.path.clone());
        }
    }
    let flow = |p: &str| cat.flows.iter().find(|f| f.path == p);
    let attach: Vec<(String, Vec<String>)> = paths
        .iter()
        .map(|p| {
            let mut v: Vec<String> = vec![];
            for a in flow(p).map(|f| f.attach.as_slice()).unwrap_or(&[]) {
                if !v.contains(&a.doc) && paths.contains(&a.doc) {
                    v.push(a.doc.clone());
                }
            }
            (p.clone(), v)
        })
        .collect();
    let attach_of: HashMap<&str, &Vec<String>> = attach.iter().map(|(p, v)| (p.as_str(), v)).collect();
    let mut kids: HashMap<String, Vec<String>> = HashMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    let root = cat.root.clone().filter(|r| paths.contains(r));
    if let Some(r) = &root {
        seen.insert(r.clone());
        let mut queue = std::collections::VecDeque::from([r.clone()]);
        while let Some(p) = queue.pop_front() {
            let list: Vec<String> = attach_of
                .get(p.as_str())
                .map(|v| v.iter().filter(|d| !seen.contains(*d)).cloned().collect())
                .unwrap_or_default();
            for d in &list {
                seen.insert(d.clone());
            }
            queue.extend(list.iter().cloned());
            kids.insert(p, list);
        }
    }
    let nodes_of = |p: &str| -> Vec<Option<Tone>> {
        if let Some((_, t)) = lit.docs.get(p) {
            return t.clone();
        }
        vec![None; facts.docs.iter().find(|d| d.path == p).map_or(0, |d| d.nodes)]
    };
    let star = |p: &str, depth: Option<usize>| {
        let n = nodes_of(p);
        Star {
            r: if depth == Some(0) {
                30.
            } else {
                15. + 13f64.min((n.len() as f64).sqrt() * 2.1)
            },
            dots: n.iter().take(96).copied().collect(),
            nodes: n.len(),
        }
    };
    let mut stars: HashMap<String, Star> = HashMap::new();
    let mut spans: Vec<(String, String)> = vec![];
    fn walk(
        p: &str,
        depth: usize,
        kids: &HashMap<String, Vec<String>>,
        out: &mut Vec<(String, usize, Option<String>)>,
        parent: Option<String>,
    ) {
        out.push((p.to_string(), depth, parent));
        for c in kids.get(p).cloned().unwrap_or_default() {
            walk(&c, depth + 1, kids, out, Some(p.to_string()));
        }
    }
    let mut placed = vec![];
    if let Some(r) = &root {
        walk(r, 0, &kids, &mut placed, None);
    }
    for (p, depth, parent) in placed {
        stars.insert(p.clone(), star(&p, Some(depth)));
        if let Some(up) = parent {
            spans.push((up, p));
        }
    }
    let mut rest: Vec<&String> = paths.iter().filter(|p| !stars.contains_key(*p)).collect();
    rest.sort();
    for p in rest {
        stars.insert(p.clone(), star(p, None));
    }
    // Cross-links: wikilinks a node writes, beyond the spanning tree's own pairs
    let mut pairs: HashSet<String> = spans.iter().map(|(a, b)| format!("{a}>{b}")).collect();
    let mut cross = vec![];
    for p in cat.flows.iter().filter(|f| !f.tree.is_empty()).map(|f| &f.path) {
        for to in facts.docs.iter().find(|d| &d.path == p).map(|d| d.links.as_slice()).unwrap_or(&[]) {
            if to == p || pairs.contains(&format!("{p}>{to}")) || pairs.contains(&format!("{to}>{p}")) {
                continue;
            }
            pairs.insert(format!("{p}>{to}"));
            if stars.contains_key(p) && stars.contains_key(to) {
                cross.push((p.clone(), to.clone()));
            }
        }
    }
    Geo { stars, attach, cross }
}

/// The docs atlas small and still, for the Overview's card (Atlas.tsx#MiniAtlas): radial, no names, lit along the paths to a change.
pub struct Mini {
    stars: Vec<(graph::Pt, f32, String, Vec<Option<Tone>>)>,
    edges: Vec<(graph::Pt, graph::Pt, bool, bool)>,
}

/// The small atlas's places, worked out once (off the main thread) from the catalog and the docs' facts.
pub fn mini(cat: &Catalog, facts: &AtlasFacts) -> Mini {
    let lit = lighting(facts);
    let geo = layout(cat, facts, &lit);
    let mut lead = leads(&geo.attach, &lit.changed);
    lead.extend(lit.changed.iter().cloned());
    let (mut nodes, edges) = graph::docs_graph(&outline(cat), &lit.changed, &lead, &geo.cross);
    for n in nodes.iter_mut() {
        if let Some(s) = geo.stars.get(&n.id) {
            n.r = Some(s.r);
            n.dots = Some(s.dots.clone());
        }
    }
    let plan = graph::plan(graph::Shape::Radial, &nodes, &edges, &graph::guess, None);
    Mini {
        stars: nodes
            .iter()
            .filter_map(|n| {
                let p = plan.pos.get(&n.id)?;
                Some((*p, n.r.unwrap_or(16.) as f32, n.state.clone(), n.dots.clone().unwrap_or_default()))
            })
            .collect(),
        edges: edges
            .iter()
            .filter_map(|e| {
                Some((
                    *plan.pos.get(&e.from)?,
                    *plan.pos.get(&e.to)?,
                    e.lit,
                    e.kind == graph::EdgeKind::Cross,
                ))
            })
            .collect(),
    }
}

/// Paints the small atlas to fit its bounds: the lines between docs, lit ones in the accent, cross-links dashed; each doc's star.
pub fn paint_mini(m: &Mini, b: gpui::Bounds<Pixels>, t: &Theme, window: &mut Window) {
    use super::atlas::{circle, disc, glyph};
    if m.stars.is_empty() {
        return;
    }
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for (p, r, ..) in &m.stars {
        let r = f64::from(*r) + 10.;
        (x0, y0, x1, y1) = (x0.min(p.x - r), y0.min(p.y - r), x1.max(p.x + r), y1.max(p.y + r));
    }
    let (w, h) = (b.size.width.as_f32() as f64, b.size.height.as_f32() as f64);
    let k = (w / (x1 - x0)).min(h / (y1 - y0));
    let (ox, oy) = (
        b.origin.x.as_f32() as f64 + (w - (x1 - x0) * k) / 2. - x0 * k,
        b.origin.y.as_f32() as f64 + (h - (y1 - y0) * k) / 2. - y0 * k,
    );
    let at = |p: &graph::Pt| point(px((ox + p.x * k) as f32), px((oy + p.y * k) as f32));
    let kf = k as f32;
    for (a, z, lit, cross) in &m.edges {
        let (color, width) = if *lit && !cross { (t.accent, 1.5) } else { (t.border2, 1.) };
        let mut p = gpui::PathBuilder::stroke(px(width));
        if *cross {
            p = p.dash_array(&[px(3.), px(3.)]);
        }
        p.move_to(at(a));
        p.line_to(at(z));
        if let Ok(path) = p.build() {
            window.paint_path(path, color);
        }
    }
    for (p, r, state, dots) in &m.stars {
        let c = at(p);
        for (j, tone) in dots.iter().enumerate() {
            let ring = if dots.len() > 40 && j % 2 == 1 { r + 14. } else { r + 8. };
            let a = j as f32 / dots.len() as f32 * std::f32::consts::TAU - std::f32::consts::FRAC_PI_2;
            let color = match tone {
                Some(Tone::Add) => t.green,
                Some(Tone::Del) => t.red,
                Some(Tone::Flag) => t.amber_fill,
                None => t.border2,
            };
            disc(window, point(c.x + px(a.cos() * ring * kf), c.y + px(a.sin() * ring * kf)), 1.6 * kf, color, None);
        }
        let (fill, edge) = match state.as_str() {
            "root" => (t.fg, t.fg),
            "chg" => (t.surface, t.amber_fill),
            "loose" => (t.surface, t.red),
            _ => (t.surface, t.border2),
        };
        if state == "loose" {
            disc(window, c, r * kf, fill, None);
            let mut b = gpui::PathBuilder::stroke(px(1.2 * kf)).dash_array(&[px(3. * kf), px(3. * kf)]);
            circle(&mut b, c, r * kf);
            if let Ok(path) = b.build() {
                window.paint_path(path, edge);
            }
        } else {
            disc(window, c, r * kf, fill, Some(((if state == "chg" { 2. } else { 1.2 }) * kf, edge)));
        }
        glyph(window, c, kf, if state == "root" { t.bg } else { t.fg2 });
    }
}

pub struct DocsView {
    pub ws: Entity<Workspace>,
    pub stage: Entity<Stage>,
    find: Entity<TextInput>,
    focus_handle: FocusHandle,
    /// The doc lit by a pick or by the pointer on its row.
    focus: Option<String>,
    facts: Option<(String, Option<String>, u64, Arc<AtlasFacts>)>,
    /// The doc under the pointer on the stage, and where.
    tip: Option<(String, Point<Pixels>)>,
    menu: bool,
    want_focus: bool,
    built: Option<usize>,
    tour: Option<Task<()>>,
    /// The doc picked, read whole in the side
    panel: Option<Entity<DocPanel>>,
    tasks: Vec<Task<()>>,
    _subs: Vec<Subscription>,
}

impl DocsView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        let stage = cx.new(|cx| Stage::new(true, cx));
        let find = cx.new(|cx| TextInput::new("Find a flow", cx));
        let subs = vec![
            cx.observe(&ws, |this, _, cx| {
                this.sync(cx);
                cx.notify();
            }),
            cx.subscribe(&stage, Self::on_stage),
            cx.subscribe(&find, |_, _, e: &InputEvent, cx| {
                if *e == InputEvent::Changed {
                    cx.notify();
                }
            }),
        ];
        let mut v = DocsView {
            ws,
            stage,
            find,
            focus_handle: cx.focus_handle(),
            focus: None,
            facts: None,
            tip: None,
            menu: false,
            want_focus: true,
            built: None,
            tour: None,
            panel: None,
            tasks: vec![],
            _subs: subs,
        };
        v.sync(cx);
        v
    }

    /// Reads the docs' facts for the change lit, again as the repo changes; and gives the stage the graph.
    fn sync(&mut self, cx: &mut Context<Self>) {
        let w = self.ws.read(cx);
        if w.route.view != View::Docs || w.project.is_none() {
            return;
        }
        let (name, entry, changes) = (w.name.clone(), w.route.entry.clone(), w.changes);
        if let Some(e) = &entry
            && !w.reviews.contains_key(e)
        {
            let e = e.clone();
            self.ws.update(cx, |w, cx| w.load_review(&e, cx));
        }
        if self.facts.as_ref().is_none_or(|f| f.0 != name || f.1 != entry || f.2 != changes) {
            let path = format!(
                "/api/atlas?{}{}",
                of(&name),
                entry.as_ref().map(|e| format!("&entry={}", enc(e))).unwrap_or_default()
            );
            let keep = self.facts.as_ref().filter(|f| f.0 == name).map(|f| f.3.clone());
            self.facts = Some((name.clone(), entry.clone(), changes, keep.unwrap_or_default()));
            let server = self.ws.read(cx).server.clone();
            let job = cx.background_spawn(async move { server.get::<AtlasFacts>(&path) });
            self.tasks.retain(|t| !t.is_ready());
            self.tasks.push(cx.spawn(async move |this, cx| {
                let r = job.await;
                this.update(cx, |this, cx| match r {
                    Ok(f) => {
                        if this.facts.as_ref().is_some_and(|x| x.0 == name && x.1 == entry && x.2 == changes) {
                            this.facts = Some((name, entry, changes, Arc::new(f)));
                            this.built = None;
                            this.rebuild(cx);
                            cx.notify();
                        }
                    }
                    Err(e) => this.ws.update(cx, |w, cx| w.toast(e, cx)),
                })
                .ok();
            }));
        }
        self.rebuild(cx);
    }

    fn geo(&self, cx: &App) -> Option<(Arc<crate::types::Project>, Arc<AtlasFacts>, Lit, Geo)> {
        let p = self.ws.read(cx).project.clone()?;
        let f = self.facts.as_ref()?.3.clone();
        let lit = lighting(&f);
        let geo = layout(&p.catalog, &f, &lit);
        Some((p, f, lit, geo))
    }

    /// Each doc a star as big as its tree, a dot for each of its nodes, hanging from its parent in the root tree.
    fn rebuild(&mut self, cx: &mut Context<Self>) {
        let Some((p, f, lit, geo)) = self.geo(cx) else { return };
        let key = Arc::as_ptr(&f) as usize ^ Arc::as_ptr(&p) as usize;
        if self.built == Some(key) {
            return;
        }
        self.built = Some(key);
        let rows = outline(&p.catalog);
        let changed = lit.changed.clone();
        let mut lead = leads(&geo.attach, &changed);
        lead.extend(changed.iter().cloned());
        let (mut nodes, edges) = graph::docs_graph(&rows, &changed, &lead, &geo.cross);
        for n in nodes.iter_mut() {
            if let Some(s) = geo.stars.get(&n.id) {
                n.r = Some(s.r);
                n.dots = Some(s.dots.clone());
            }
        }
        self.stage.update(cx, |s, cx| s.set_graph(nodes, edges, cx));
    }

    fn on_stage(&mut self, _: Entity<Stage>, e: &StageEvent, cx: &mut Context<Self>) {
        match e {
            StageEvent::Pick(id) => {
                self.focus = Some(id.clone());
                self.pick(id.clone(), false, cx);
            }
            StageEvent::Open(id) => self.open(id.clone(), cx),
            StageEvent::Background => self.drop_pick(cx),
            StageEvent::Hover(at, p) => {
                let next = at.clone().map(|a| (a, *p));
                if next != self.tip {
                    self.tip = next;
                    cx.notify();
                }
            }
        }
    }

    /// Picks a doc to read in the side; the view glides to it as you made the pick: from the atlas as it is, from the side closer.
    fn pick(&mut self, path: String, side: bool, cx: &mut Context<Self>) {
        if self.ws.read(cx).route.doc.as_deref() != Some(&path) {
            self.stage.update(cx, |s, cx| s.center(&path, side, cx));
        }
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.doc = Some(path);
                    r.node = None;
                },
                cx,
            )
        });
        cx.notify();
    }

    /// Two presses: the flow's review when the change lit touches it, else the doc read in the side.
    fn open(&mut self, path: String, cx: &mut Context<Self>) {
        let w = self.ws.read(cx);
        let touched = self.facts.as_ref().is_some_and(|f| f.3.lit.iter().any(|d| d.path == path));
        if let Some(e) = w.route.entry.clone().filter(|e| touched && w.reviews.contains_key(e)) {
            self.ws.update(cx, |w, cx| {
                w.go(
                    Route {
                        view: View::Review,
                        entry: Some(e),
                        doc: Some(path),
                        ..Default::default()
                    },
                    cx,
                )
            });
        } else {
            self.pick(path, false, cx);
        }
    }

    /// Lets the pick go; a step back brings it again.
    fn drop_pick(&mut self, cx: &mut Context<Self>) {
        self.focus = None;
        if self.ws.read(cx).route.doc.is_some() {
            self.ws.update(cx, |w, cx| {
                w.patch(
                    |r| {
                        r.doc = None;
                        r.node = None;
                    },
                    cx,
                )
            });
        }
        cx.notify();
    }

    fn dismiss(&mut self, _: &Dismiss, _: &mut Window, cx: &mut Context<Self>) {
        let w = self.ws.read(cx);
        if w.palette || w.help || w.settings || w.session_open || w.asking.is_some() {
            return cx.propagate();
        }
        if self.menu {
            self.menu = false;
            return cx.notify();
        }
        if w.route.doc.is_some() || self.focus.is_some() {
            return self.drop_pick(cx);
        }
        cx.propagate();
    }

    /// A doc picked, read whole in the side (DocPanel), under a way back to every doc and a close.
    fn reader(&mut self, path: &str, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        if self.panel.as_ref().is_none_or(|p| p.read(cx).path != path) {
            let (ws, path, node) = (self.ws.clone(), path.to_string(), self.ws.read(cx).route.node.clone());
            self.panel = Some(cx.new(|cx| DocPanel::new(ws, path, node, cx)));
        }
        let facts = self.facts.as_ref().map(|f| f.3.clone()).unwrap_or_default();
        let panel = self.panel.clone();
        if let Some(p) = &panel {
            p.update(cx, |p, _| p.facts = facts);
        }
        let ws = self.ws.clone();
        let ws2 = self.ws.clone();
        let back = move |_: &gpui::ClickEvent, _: &mut Window, cx: &mut App| {
            ws.update(cx, |w, cx| {
                w.patch(
                    |r| {
                        r.doc = None;
                        r.node = None;
                    },
                    cx,
                )
            })
        };
        div()
            .relative()
            .size_full()
            .flex()
            .flex_col()
            .child(
                div()
                    .px(u(12.))
                    .py(u(8.))
                    .border_b_1()
                    .border_color(t.border)
                    .bg(theme::mix(t.bg, t.surface, 0.92))
                    .child(btn("docs-back", Kind::Ghost).small().child("← All docs").click(back)),
            )
            .children(panel)
            .child(
                div().absolute().top(u(9.)).right(u(10.)).child(
                    btn("docs-close", Kind::Icon)
                        .tip("Close the doc (Esc)")
                        .with(|d| d.size(u(28.)))
                        .child(icon("x", 14., t.fg2))
                        .click(move |_, _, cx| {
                            ws2.update(cx, |w, cx| {
                                w.patch(
                                    |r| {
                                        r.doc = None;
                                        r.node = None;
                                    },
                                    cx,
                                )
                            })
                        }),
                ),
            )
            .into_any_element()
    }

    /// The side with no doc picked: the docs around which root, the change lit and what it does, and every doc to find one in.
    fn side(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let w = self.ws.read(cx);
        let Some(p) = w.project.clone() else {
            return div().into_any_element();
        };
        let cat = &p.catalog;
        let entry = w.route.entry.clone();
        let review = entry.as_ref().and_then(|e| w.reviews.get(e)).cloned();
        let geo = self.geo(cx);
        let changed = geo.as_ref().map_or(0, |g| g.2.changed.len());
        let label = entry
            .as_ref()
            .and_then(|e| p.entries.iter().find(|x| &x.id == e))
            .map(|x| x.label.clone())
            .unwrap_or_else(|| "No change".into());
        let q = self.find.read(cx).text().trim().to_string();
        let rows: Vec<OutlineRow> = outline(cat)
            .into_iter()
            .filter(|r| q.is_empty() || fuzzy(&q, &format!("{} {}", r.title, r.path)).is_some())
            .collect();
        let counts: HashMap<String, usize> = geo
            .as_ref()
            .map(|g| g.3.stars.iter().map(|(k, s)| (k.clone(), s.nodes)).collect())
            .unwrap_or_default();
        let lit_changed: HashSet<String> = geo.as_ref().map(|g| g.2.changed.clone()).unwrap_or_default();
        let head = div()
            .p(u(16.))
            .flex()
            .flex_col()
            .gap(u(12.))
            .border_b_1()
            .border_color(t.border)
            .child(div().child(div().font_weight(FontWeight::SEMIBOLD).child("Atlas")).child(
                div().text_color(t.fg2).text_size(u(MD)).child(words(
                    &[
                        (format!("{} around ", ui::plural(cat.flows.len(), "tree doc")), false),
                        match &cat.root {
                            Some(r) => (r.clone(), true),
                            None => ("no root tree".into(), false),
                        },
                    ],
                    t.fg2,
                )),
            ))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(u(8.))
                    .text_size(u(SM))
                    .text_color(t.fg2)
                    .child("Light up a change")
                    .child({
                        let me = me.clone();
                        btn("docs-light", Kind::Plain)
                            .on(self.menu)
                            .with(|d| d.w_full().h(u(36.)).justify_between().font_weight(FontWeight::NORMAL))
                            .child(div().truncate().child(label))
                            .child(icon("up-down", 14., t.fg3))
                            .click(move |_, _, cx| {
                                me.update(cx, |v, cx| {
                                    v.menu = !v.menu;
                                    cx.notify()
                                })
                            })
                    }),
            )
            .when_some(review.filter(|_| geo.is_some()), |d, r| {
                let ws = self.ws.clone();
                let e = entry.clone();
                let glyph = match p.entries.iter().find(|x| Some(&x.id) == entry.as_ref()).map(|x| &x.target) {
                    Some(Target::Worktree { .. }) => "worktree",
                    Some(Target::Commit { .. }) => "commit",
                    _ => "branch",
                };
                d.child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(u(8.))
                        .child(badge(format!("{} changed", ui::plural(changed, "flow")), "amber", t))
                        .child(if r.flags.is_empty() {
                            badge("no flags", "green", t)
                        } else {
                            badge(ui::plural(r.flags.len(), "flag"), "red", t)
                        })
                        .child(
                            btn("docs-review-it", Kind::Plain)
                                .small()
                                .child(icon(glyph, 14., t.fg))
                                .child("Review it")
                                .click(move |_, _, cx| {
                                    let e = e.clone();
                                    ws.update(cx, |w, cx| {
                                        w.go(
                                            Route {
                                                view: View::Review,
                                                entry: e,
                                                ..Default::default()
                                            },
                                            cx,
                                        )
                                    })
                                }),
                        ),
                )
            })
            .child(field(&self.find, t, window, cx));
        let focus = self.focus.clone();
        let rows = Arc::new(rows);
        let rows2 = rows.clone();
        let list = uniform_list("docs-list", rows.len(), move |range, window, cx| {
            let t = theme::current(window, cx);
            range
                .map(|i| {
                    let r = &rows2[i];
                    let (m1, m2, path, p2) = (me.clone(), me.clone(), r.path.clone(), r.path.clone());
                    let on = focus.as_deref() == Some(&r.path);
                    let dot = if lit_changed.contains(&r.path) {
                        t.amber_fill
                    } else if r.loose {
                        t.red
                    } else {
                        t.fg3
                    };
                    let depth = r.depth as f32;
                    btn(ElementId::Name(format!("flowitem-{}", r.path).into()), Kind::Row)
                        .on(on)
                        .with(move |d| {
                            d.w_full()
                                .h(u(52.))
                                .gap(u(8.))
                                .pl(u(8. + depth * 14.))
                                .pr(u(12.))
                                .rounded(u(RADIUS_S))
                                .text_size(u(BASE))
                                .text_color(t.fg)
                                .on_hover(move |on, _, cx| {
                                    if *on {
                                        let p = p2.clone();
                                        m2.update(cx, |v, cx| {
                                            if v.focus.as_deref() != Some(&p) {
                                                v.focus = Some(p);
                                                cx.notify();
                                            }
                                        })
                                    }
                                })
                        })
                        .child(div().w(u(20.)).flex_none().flex().justify_center().child(ui::dot(dot)))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .flex()
                                .flex_col()
                                .child(div().truncate().child(r.title.clone()))
                                .child(
                                    div()
                                        .truncate()
                                        .font_family(theme::MONO)
                                        .text_size(u(SM))
                                        .text_color(t.fg3)
                                        .child(r.path.clone()),
                                ),
                        )
                        .child(
                            div()
                                .text_size(u(SM))
                                .text_color(t.fg3)
                                .child(counts.get(&r.path).copied().unwrap_or(0).to_string()),
                        )
                        .click(move |_, _, cx| {
                            let path = path.clone();
                            m1.update(cx, |v, cx| {
                                v.focus = Some(path.clone());
                                v.pick(path, true, cx)
                            })
                        })
                        .into_any_element()
                })
                .collect()
        })
        .flex_1()
        .min_h_0()
        .p(u(8.));
        div()
            .flex()
            .flex_col()
            .size_full()
            .min_h_0()
            .child(head)
            .child(list)
            .into_any_element()
    }

    /// The change switcher of Light up a change: no change, or each branch, worktree and commit.
    fn menu(&self, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        if !self.menu {
            return None;
        }
        let w = self.ws.read(cx);
        let p = w.project.clone()?;
        let entry = w.route.entry.clone();
        let me = cx.entity();
        let pick = |id: Option<String>, me: Entity<DocsView>| {
            move |_: &gpui::ClickEvent, _: &mut Window, cx: &mut App| {
                let id = id.clone();
                me.update(cx, |v, cx| {
                    v.menu = false;
                    v.ws.update(cx, |w, cx| w.patch(|r| r.entry = id, cx));
                })
            }
        };
        let mut rows: Vec<AnyElement> = vec![
            btn("light-none", Kind::Row)
                .on(entry.is_none())
                .with(|d| d.w_full())
                .child("No change")
                .click(pick(None, me.clone()))
                .into_any_element(),
        ];
        for (i, e) in p.entries.iter().enumerate() {
            let words = match &e.subject {
                Some(s) => format!("{} · {}", e.label, s.chars().take(48).collect::<String>()),
                None => e.label.clone(),
            };
            rows.push(
                btn(ElementId::NamedInteger("light".into(), i as u64), Kind::Row)
                    .on(entry.as_deref() == Some(&e.id))
                    .with(|d| d.w_full())
                    .child(div().truncate().child(words))
                    .click(pick(Some(e.id.clone()), me.clone()))
                    .into_any_element(),
            );
        }
        let me2 = me.clone();
        Some(
            deferred(
                anchored().child(ui::opening(
                    "docs-light-menu",
                    ui::panel(t)
                        .id("docs-light-panel")
                        .occlude()
                        .on_mouse_down_out(move |_, _, cx| {
                            me2.update(cx, |v, cx| {
                                v.menu = false;
                                cx.notify()
                            })
                        })
                        .w(u(288.))
                        .max_h(u(420.))
                        .overflow_y_scroll()
                        .p(u(4.))
                        .flex()
                        .flex_col()
                        .children(rows),
                )),
            )
            .with_priority(1)
            .into_any_element(),
        )
    }

    /// The tip of the doc under the pointer, beside it: its nodes, what it attaches, the change's part in it.
    fn tip(&self, t: &Theme, cx: &App) -> Option<AnyElement> {
        let (path, at) = self.tip.clone()?;
        let w = self.ws.read(cx);
        let p = w.project.as_ref()?;
        let f = p.catalog.flows.iter().find(|f| f.path == path);
        let facts = self.facts.as_ref()?.3.clone();
        let lit = facts.lit.iter().find(|d| d.path == path);
        let (mut add, mut del, mut flag) = (0, 0, 0);
        for x in lit.map(|l| l.tones.as_slice()).unwrap_or(&[]) {
            match x.as_deref() {
                Some("add") => add += 1,
                Some("del") => del += 1,
                Some("flag") => flag += 1,
                _ => {}
            }
        }
        let nodes = lit
            .map(|l| l.tones.len())
            .unwrap_or_else(|| facts.docs.iter().find(|d| d.path == path).map_or(0, |d| d.nodes));
        let wide = self.stage.read(cx).size.0 as f32;
        let x = at.x.as_f32() / theme::zoom();
        let left = if x + 260. > wide { x - 250. } else { x + 16. };
        let review = w.route.entry.as_ref().is_some_and(|e| w.reviews.contains_key(e));
        Some(
            div()
                .absolute()
                .left(u(left))
                .top(u(at.y.as_f32() / theme::zoom() + 14.))
                .min_w(u(220.))
                .max_w(u(320.))
                .px(u(16.))
                .py(u(12.))
                .rounded(u(RADIUS))
                .bg(t.surface)
                .border_1()
                .border_color(t.border)
                .shadow(vec![BoxShadow {
                    color: t.shadow3,
                    offset: point(px(0.), u(12.)),
                    blur_radius: u(32.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .text_size(u(MD))
                .child(
                    div()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(f.map(|f| f.title.clone()).unwrap_or_else(|| path.clone())),
                )
                .child(
                    div()
                        .mt(px(2.))
                        .font_family(theme::MONO)
                        .text_size(u(SM))
                        .text_color(t.fg3)
                        .child(path.clone()),
                )
                .child(
                    div()
                        .mt(u(8.))
                        .flex()
                        .flex_wrap()
                        .gap(u(8.))
                        .child(badge(ui::plural(nodes, "node"), "", t))
                        .when(f.is_some_and(|f| !f.attach.is_empty()), |d| {
                            d.child(badge(format!("attaches {}", f.map_or(0, |f| f.attach.len())), "purple", t))
                        })
                        .when_some(lit.filter(|l| l.status != "unchanged"), |d, l| {
                            d.child(badge(l.status.clone(), "amber", t))
                        })
                        .when(add > 0, |d| d.child(badge(format!("+{add}"), "green", t)))
                        .when(del > 0, |d| d.child(badge(format!("−{del}"), "red", t)))
                        .when(flag > 0, |d| d.child(badge(ui::plural(flag, "flag"), "amber", t))),
                )
                .child(
                    div()
                        .mt(u(8.))
                        .text_size(u(SM))
                        .text_color(t.fg3)
                        .child(if review && lit.is_some() {
                            "Press to read it, twice to review this flow"
                        } else {
                            "Press to read it"
                        }),
                )
                .into_any_element(),
        )
    }
}

const GLYPH: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round"><path d="M5 4v16M5 9h7M5 16h7"/><circle cx="15" cy="9" r="2.2"/><circle cx="15" cy="16" r="2.2"/></svg>"##;

impl Focusable for DocsView {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus_handle.clone()
    }
}

impl Render for DocsView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        if self.want_focus {
            self.want_focus = false;
            window.focus(&self.focus_handle, cx);
        }
        // A scripted look (TREEFY_BENCH=tour): a change lit (TREEFY_TOUR_ENTRY), a doc hovered, then picked, then each shape
        if self.tour.is_none() && std::env::var("TREEFY_BENCH").is_ok_and(|v| v == "tour") && self.stage.read(cx).plan.is_some() {
            window.activate_window();
            let (stage, ws) = (self.stage.downgrade(), self.ws.clone());
            self.tour = Some(cx.spawn(async move |_, cx| {
                let wait = |ms: u64| Duration::from_millis(ms);
                if let Ok(e) = std::env::var("TREEFY_TOUR_ENTRY") {
                    let _ = ws.update(cx, |w, cx| w.fill(|r| r.entry = Some(e), cx));
                }
                cx.background_executor().timer(wait(6000)).await;
                eprintln!("tour start");
                cx.background_executor().timer(wait(3000)).await;
                let Ok(Some(id)) = stage.read_with(cx, |s, _| s.shown.nodes.get(1).map(|n| n.id.clone())) else {
                    return;
                };
                let at = stage.read_with(cx, |s, _| s.on_window(&id)).ok().flatten().unwrap_or_default();
                let _ = stage.update(cx, |s, cx| s.poke(at, 1, cx));
                eprintln!("tour hover {id}");
                cx.background_executor().timer(wait(3000)).await;
                let _ = stage.update(cx, |s, cx| {
                    s.poke(at, 0, cx);
                    s.poke(at, 2, cx)
                });
                eprintln!("tour pick {id}");
                cx.background_executor().timer(wait(3000)).await;
                let _ = ws.update(cx, |w, cx| w.patch(|r| r.doc = None, cx));
                for shape in [
                    graph::Shape::Force,
                    graph::Shape::Metro,
                    graph::Shape::Islands,
                    graph::Shape::Lanes,
                    graph::Shape::Radial,
                ] {
                    let _ = stage.update(cx, |s, cx| s.set_shape(shape, cx));
                    cx.background_executor().timer(wait(4000)).await;
                    eprintln!("tour shape {}", shape.key());
                    cx.background_executor().timer(wait(3000)).await;
                }
                eprintln!("tour end");
                let _ = cx.update(|cx| cx.quit());
            }));
        }
        let w = self.ws.read(cx);
        let doc = w.route.doc.clone();
        let sel = doc.clone().or_else(|| self.focus.clone());
        // A doc in focus keeps its tree, what it names and what names it bright
        let near = self.focus.as_ref().map(|at| {
            let shown = self.stage.read(cx).shown.clone();
            let mut keep: HashSet<String> = HashSet::from([at.clone()]);
            for e in &shown.edges {
                if &e.from == at || &e.to == at {
                    keep.insert(e.from.clone());
                    keep.insert(e.to.clone());
                }
            }
            keep
        });
        let none = w.project.as_ref().is_some_and(|p| p.catalog.flows.is_empty());
        self.stage.update(cx, |s, cx| s.set_focus(sel, near, HashSet::new(), cx));
        let side = match &doc {
            Some(d) => self.reader(d, &t, cx),
            None => self.side(&t, window, cx),
        };
        let wide = if doc.is_some() {
            let vw = window.viewport_size().width.as_f32() / theme::zoom();
            640f32.min(0.46 * vw)
        } else {
            320.
        };
        let overlay = none.then(|| {
            empty_card(
                "docs-empty",
                glyph_svg(GLYPH, 18., t.fg2).into_any_element(),
                "No tree docs here yet",
                div()
                    .text_center()
                    .text_color(t.fg2)
                    .child(
                        div()
                            .flex()
                            .flex_wrap()
                            .justify_center()
                            .child("A tree doc is a Markdown file whose tree tells one flow of the code, each node naming the code it explains;")
                            .child(div().font_family(theme::MONO).child("docs/index.md"))
                            .child("is the root tree the others hang from. Write one in")
                            .child(
                                div()
                                    .id("docs-format")
                                    .cursor_pointer()
                                    .text_color(t.accent)
                                    .border_b_1()
                                    .border_color(theme::fade(t.accent, 0.35))
                                    .child("the treefy format")
                                    .on_click(|_, _, cx| cx.open_url("https://github.com/Ouzx/treefy#readme")),
                            )
                            .child(", and it shows here."),
                    )
                    .into_any_element(),
                None,
                &t,
            )
            .into_any_element()
        });
        let tip = self.tip(&t, cx);
        let menu = self.menu(&t, cx);
        let _: SharedString = "".into();
        div()
            .id("docs-view")
            .key_context("Atlas")
            .track_focus(&self.focus_handle)
            .on_action(cx.listener(Self::dismiss))
            .on_mouse_down(
                gpui::MouseButton::Left,
                cx.listener(|this, _, window, cx| {
                    if !window
                        .focused(cx)
                        .is_some_and(|f| f != this.focus_handle && this.focus_handle.contains(&f, window))
                    {
                        window.focus(&this.focus_handle, cx);
                    }
                }),
            )
            .flex_1()
            .min_w_0()
            .min_h_0()
            .flex()
            .child(
                div()
                    .relative()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .child(self.stage.clone())
                    .children(overlay)
                    .children(tip),
            )
            .child(
                div()
                    .w(u(wide))
                    .flex_none()
                    .h_full()
                    .border_l_1()
                    .border_color(t.border)
                    .bg(t.bg)
                    .flex()
                    .flex_col()
                    .min_h_0()
                    .overflow_hidden()
                    .child(side),
            )
            .children(menu)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{Attach, Flow};

    fn flow(path: &str, title: &str, attach: &[&str], tree: &str) -> Flow {
        Flow {
            path: path.into(),
            title: title.into(),
            tree: tree.into(),
            attach: attach
                .iter()
                .map(|d| Attach {
                    node: "0".into(),
                    doc: d.to_string(),
                    at: None,
                })
                .collect(),
            variants: vec![],
        }
    }

    #[test]
    fn reach_walks_what_a_root_attaches_and_loops_end() {
        let attach: HashMap<String, Vec<String>> = [
            ("docs/a.md", vec!["docs/b.md"]),
            ("docs/b.md", vec!["docs/a.md"]),
            ("docs/c.md", vec![]),
            ("index.md", vec!["docs/a.md"]),
            ("docs/d.md", vec!["docs/c.md"]),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.into_iter().map(String::from).collect()))
        .collect();
        assert_eq!(reach(Some("index.md"), &attach), ["index.md", "docs/a.md", "docs/b.md"]);
        assert!(reach(None, &attach).is_empty());
    }

    #[test]
    fn leads_lights_every_doc_on_the_way_to_a_change() {
        let attach: Vec<(String, Vec<String>)> = vec![
            ("index.md".into(), vec!["docs/a.md".into()]),
            ("docs/a.md".into(), vec!["docs/b.md".into()]),
            ("docs/c.md".into(), vec![]),
        ];
        let mut l: Vec<String> = leads(&attach, &HashSet::from(["docs/b.md".to_string()])).into_iter().collect();
        l.sort();
        assert_eq!(l, ["docs/a.md", "docs/b.md", "index.md"]);
    }

    #[test]
    fn the_outline_walks_the_root_once_then_the_docs_it_cant_reach_by_path() {
        let cat = Catalog {
            root: Some("index.md".into()),
            variants: vec![],
            flows: vec![
                flow("index.md", "Shop", &["docs/b.md", "docs/a.md", "docs/b.md"], "x"),
                flow("docs/a.md", "A", &["docs/b.md"], "x"),
                flow("docs/b.md", "B", &[], "x"),
                flow("docs/z.md", "Z", &[], "x"),
                flow("docs/m.md", "M", &[], "x"),
            ],
        };
        let rows = outline(&cat);
        assert_eq!(
            rows.iter().map(|r| (r.path.as_str(), r.depth, r.loose)).collect::<Vec<_>>(),
            [
                ("index.md", 0, false),
                ("docs/b.md", 1, false),
                ("docs/a.md", 1, false),
                ("docs/m.md", 0, true),
                ("docs/z.md", 0, true)
            ]
        );
    }

    #[test]
    fn a_star_is_as_big_as_its_tree_cross_links_beyond_the_tree_once_each() {
        let cat = Catalog {
            root: Some("index.md".into()),
            variants: vec![],
            flows: vec![
                flow("index.md", "Shop", &["docs/a.md"], "x"),
                flow("docs/a.md", "A", &[], "x"),
                flow("docs/b.md", "B", &[], "x"),
            ],
        };
        let facts: AtlasFacts = serde_json::from_value(serde_json::json!({
            "docs": [
                { "path": "index.md", "nodes": 3, "links": ["docs/a.md", "docs/b.md", "docs/b.md"], "files": [] },
                { "path": "docs/a.md", "nodes": 16, "links": ["index.md"], "files": [] },
                { "path": "docs/b.md", "nodes": 0, "links": [], "files": [] }
            ],
            "lit": [{ "path": "docs/a.md", "status": "modified", "tones": [null, "add", "flag", null] }],
            "units": [], "head": null
        }))
        .unwrap();
        let lit = lighting(&facts);
        assert!(lit.changed.contains("docs/a.md"));
        let g = layout(&cat, &facts, &lit);
        assert_eq!(g.stars["index.md"].r, 30.);
        // A lit doc's nodes are the review's: four, a radius of 15 + 2.1 × 2
        assert_eq!(g.stars["docs/a.md"].nodes, 4);
        assert!((g.stars["docs/a.md"].r - 19.2).abs() < 1e-9);
        assert_eq!(g.stars["docs/a.md"].dots[1], Some(Tone::Add));
        assert_eq!(g.stars["docs/b.md"].r, 15.);
        assert_eq!(g.cross, [("index.md".to_string(), "docs/b.md".to_string())]);
    }
}

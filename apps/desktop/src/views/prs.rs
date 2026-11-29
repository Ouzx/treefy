//! The PRs view, as the web app's PR atlas (apps/local/app/ui/Atlas.tsx#Atlas with kind "prs", Prs.tsx#PrSide): every PR and every
//! branch here with work of its own on the stage (views/atlas.rs), and beside it the side: where they come from, the states shown
//! (kept), Find a PR or a branch, Read again and Clean up; the PR picked, its state, checks, conflicts, stack, what it names, your links,
//! its flows, and what to do with it (Review it, Note it, Link it, and the actions, each asked first: views/actions.rs); then the list.
//! A PR that changed since you looked shows bold until you pick it, kept per project in looked.json beside the settings.

use super::actions::{self, Action};
use super::atlas::{AtlasFacts, Stage, StageEvent, glyph_svg};
use super::graph;
use crate::api::{enc, of};
use crate::input::{InputEvent, TextInput};
use crate::shell::Dismiss;
use crate::store::{Route, View, Workspace};
use crate::theme::{self, BASE, MD, RADIUS_L, RADIUS_S, SM, Theme, XS, u};
use crate::types::{Anchor, Checks, Pr, PrGraph, PrLink};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    Animation, AnimationExt, AnyElement, App, AppContext, BoxShadow, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, Hsla,
    InteractiveElement, IntoElement, ParentElement, Render, SharedString, StatefulInteractiveElement, Styled, Subscription, Task, Window,
    div, point, prelude::FluentBuilder, px, uniform_list,
};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const STATES: [&str; 5] = ["open", "draft", "local", "merged", "closed"];

/// A state in words, as a PR's card says it.
fn word_of(state: &str) -> &'static str {
    match state {
        "open" => "open",
        "draft" => "draft",
        "local" => "branch, no PR",
        "merged" => "merged",
        "closed" => "closed",
        _ => "",
    }
}

/// A badge's colours by its tone, as .badge.<tone> sets them.
pub fn tone(t: &Theme, tone: &str) -> (Hsla, Hsla) {
    match tone {
        "green" => (t.green, t.green_soft),
        "blue" => (t.accent, t.accent_soft),
        "purple" => (t.purple, t.purple_soft),
        "red" => (t.red, t.red_soft),
        "amber" => (t.amber, t.amber_soft),
        "teal" => (t.teal, t.teal_soft),
        "outline" => (t.fg2, theme::fade(t.bg, 0.)),
        _ => (t.fg2, t.hover),
    }
}

fn state_tone(state: &str) -> &'static str {
    match state {
        "open" => "green",
        "local" => "blue",
        "merged" => "purple",
        "closed" => "red",
        _ => "",
    }
}

/// What GitHub says of merging a PR, and of its reviews, as a badge's words and tone.
fn merge_badge(m: &str) -> (&'static str, &'static str) {
    match m {
        "conflicts" => ("conflicts", "red"),
        "behind" => ("behind", "amber"),
        "blocked" => ("blocked", "outline"),
        "ready" => ("ready to merge", "green"),
        _ => ("", ""),
    }
}
fn review_badge(r: &str) -> (&'static str, &'static str) {
    match r {
        "approved" => ("approved", "green"),
        "changes" => ("changes requested", "red"),
        "required" => ("review required", "amber"),
        _ => ("", ""),
    }
}

/// How each method merges, in a sentence.
pub fn way(method: &str) -> &'static str {
    match method {
        "merge" => "a merge commit",
        "squash" => "its commits squashed into one",
        "rebase" => "its commits rebased",
        _ => "its method",
    }
}

pub fn badge(text: impl Into<SharedString>, tone_: &str, t: &Theme) -> gpui::Div {
    let (fg, bg) = tone(t, tone_);
    let b = ui::badge(text, fg, bg);
    if tone_ == "outline" {
        b.border_1().border_color(t.border)
    } else {
        b
    }
}

/// A PR's state as a dot: open filled, draft dashed, a branch hollow, merged purple, closed a red ring.
pub fn pdot(state: &str, t: &Theme) -> gpui::Div {
    let d = div().size(u(9.)).flex_none().rounded_full();
    match state {
        "draft" => d.border(u(1.5)).border_dashed().border_color(t.fg3),
        "local" => d.border_2().border_color(t.accent),
        "merged" => d.bg(t.purple),
        "closed" => d.border_2().border_color(t.red),
        _ => d.bg(t.green),
    }
}

/// A PR's checks as one glyph: a tick when all pass, a cross when one fails, a pulsing dot while one runs; it pops in as it changes.
pub fn check_dot(c: &Checks, id: impl Into<SharedString>, t: &Theme) -> AnyElement {
    let all = ui::plural((c.pass + c.fail + c.pending) as usize, "check");
    let words = match c.state.as_str() {
        "fail" => format!("{} of {all} failing", c.fail),
        "pending" => format!("{} of {all} running", c.pending),
        _ => format!("{all} passing"),
    };
    let id: SharedString = id.into();
    let base = div()
        .id(ElementId::Name(format!("pchk-{id}-{}", c.state).into()))
        .relative()
        .size(u(14.))
        .flex_none()
        .rounded_full()
        .flex()
        .items_center()
        .justify_center()
        .tooltip(move |_, cx| ui::tooltip(words.clone().into(), cx));
    let el = match c.state.as_str() {
        "pass" => base.bg(t.green_fill).child(icon("check", 10., gpui::white())),
        "fail" => base.bg(t.red_fill).child(icon("x", 10., gpui::white())),
        _ => base.child(div().absolute().size(u(6.)).rounded_full().bg(t.amber_fill)).child(
            div().absolute().size(u(6.)).rounded_full().bg(t.amber_fill).with_animation(
                ElementId::Name(format!("pchk-pulse-{id}").into()),
                Animation::new(Duration::from_millis(1400)).repeat(),
                |el, p| {
                    let e = 1. - (1. - p).powi(2);
                    el.opacity(0.7 * (1. - e)).size(u(6. * (1. + 1.1 * e)))
                },
            ),
        ),
    };
    pop(ElementId::Name(format!("pchk-in-{id}-{}", c.state).into()), el, 14.).into_any_element()
}

/// A mark popping in as it comes: from small and clear to its size, on the spring with one overshoot; at once with less motion.
pub fn pop(id: ElementId, el: gpui::Stateful<gpui::Div>, size: f32) -> impl IntoElement {
    el.with_spring(id, gpui::SpringAnimation::new(theme::SPRING).to(1.).from(0.), move |el, p| {
        el.opacity(p.clamp(0., 1.)).size(u(size * (0.3 + 0.7 * p)))
    })
}

/// What makes a PR news: its branch's tip here, its head on GitHub, its last change there, its checks, reviews and merging.
fn stamp(p: &Pr) -> String {
    [
        p.tip.clone().unwrap_or_default(),
        p.sha.clone().unwrap_or_default(),
        p.updated.clone().unwrap_or_default(),
        p.checks.as_ref().map(|c| c.state.clone()).unwrap_or_default(),
        p.review.clone().unwrap_or_default(),
        p.merge.clone().unwrap_or_default(),
    ]
    .join("|")
}

/// Each PR's stamp when you last looked at it, per project, kept in looked.json beside the settings; a first visit takes every PR as
/// seen (Prs.tsx#isNews, #look).
#[derive(Default)]
struct Looked {
    all: HashMap<String, HashMap<String, String>>,
    read: bool,
}

impl Looked {
    fn file() -> std::path::PathBuf {
        crate::settings::dir().join("looked.json")
    }
    fn seen(&mut self, project: &str, g: &PrGraph) -> &HashMap<String, String> {
        if !self.read {
            self.read = true;
            self.all = std::fs::read(Self::file())
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
        }
        if !self.all.contains_key(project) {
            self.all
                .insert(project.into(), g.prs.iter().map(|p| (p.id.clone(), stamp(p))).collect());
            self.save();
        }
        &self.all[project]
    }
    fn news(&mut self, project: &str, g: &PrGraph, p: &Pr) -> bool {
        self.seen(project, g).get(&p.id) != Some(&stamp(p))
    }
    fn look(&mut self, project: &str, g: &PrGraph, p: &Pr) {
        self.seen(project, g);
        if let Some(m) = self.all.get_mut(project) {
            m.insert(p.id.clone(), stamp(p));
        }
        self.save();
    }
    fn save(&self) {
        let f = Self::file();
        let tmp = f.with_extension("json.tmp");
        let _ = std::fs::create_dir_all(crate::settings::dir());
        if let Ok(b) = serde_json::to_vec(&self.all)
            && std::fs::write(&tmp, b).is_ok()
        {
            let _ = std::fs::rename(&tmp, &f);
        }
    }
}

/// A subsequence match of `q` in `s`, case-insensitive: its score, higher better; None when it doesn't match (apps/local/app/lib/util.ts#fuzzy).
pub fn fuzzy(q: &str, s: &str) -> Option<f64> {
    if q.is_empty() {
        return Some(0.);
    }
    let (a, b): (Vec<char>, Vec<char>) = (q.to_lowercase().chars().collect(), s.to_lowercase().chars().collect());
    let sep = |c: char| c.is_whitespace() || "/._-".contains(c);
    if let Some(whole) = (0..=b.len().saturating_sub(a.len())).find(|&i| b.len() >= a.len() && b[i..i + a.len()] == a[..]) {
        let start = whole == 0 || sep(b[whole - 1]);
        return Some(1000. - whole as f64 * 2. - (b.len() - a.len()) as f64 * 0.1 + if start { 200. } else { 0. });
    }
    let (mut score, mut j, mut last): (f64, usize, Option<usize>) = (0., 0, None);
    for i in 0..b.len() {
        if j == a.len() {
            break;
        }
        if b[i] != a[j] {
            continue;
        }
        let start = i == 0 || sep(b[i - 1]);
        score += if start {
            12.
        } else if last.is_some_and(|l| l + 1 == i) {
            8.
        } else {
            1.
        };
        last = Some(i);
        j += 1;
    }
    (j == a.len()).then(|| score - b.len() as f64 * 0.05)
}

/// How long ago an ISO time was, as the web app's cards say it: just now, 5m ago, 3h ago, 2d ago up to two weeks, then the date
/// (apps/local/app/lib/util.ts#ago).
pub fn ago(iso: &str) -> String {
    let Some(t) = graph::iso_ms(iso) else { return String::new() };
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.);
    let s = ((now - t) / 1000.).max(0.);
    if s < 60. {
        return "just now".into();
    }
    if s < 3600. {
        return format!("{}m ago", (s / 60.).floor());
    }
    if s < 86_400. {
        return format!("{}h ago", (s / 3600.).floor());
    }
    if s < 86_400. * 14. {
        return format!("{}d ago", (s / 86_400.).floor());
    }
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let (y, m, d) = (
        iso.get(..4).unwrap_or(""),
        iso.get(5..7).and_then(|m| m.parse::<usize>().ok()).unwrap_or(1),
        iso.get(8..10).and_then(|d| d.parse::<u32>().ok()).unwrap_or(1),
    );
    let date = format!("{} {d}", MONTHS[(m.max(1) - 1) % 12]);
    if s > 86_400. * 300. { format!("{date}, {y}") } else { date }
}

const MERGE_ICON: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"><circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="12" r="2.2"/><path d="M6 7.2v9.6M6 7.5c0 3 3 4.5 9.8 4.5"/></svg>"##;
const RESTACK_ICON: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"/></svg>"##;
const BROOM_ICON: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3.5 10 11M7 11h7l1.5 9.5h-10zM9.5 15v5.5M12.5 15v5.5"/></svg>"##;

pub fn merge_icon(size: f32, c: Hsla) -> impl IntoElement {
    glyph_svg(MERGE_ICON, size, c)
}
pub fn restack_icon(size: f32, c: Hsla) -> impl IntoElement {
    glyph_svg(RESTACK_ICON, size, c)
}
pub fn broom_icon(size: f32, c: Hsla) -> impl IntoElement {
    glyph_svg(BROOM_ICON, size, c)
}

/// A field as .input draws it: a search glyph, the text, and the accent's ring while it has the focus.
pub fn field(input: &Entity<TextInput>, t: &Theme, window: &Window, cx: &App) -> impl IntoElement {
    let on = input.read(cx).focus_handle(cx).is_focused(window);
    div()
        .relative()
        .h(u(36.))
        .w_full()
        .flex()
        .items_center()
        .pl(u(32.))
        .pr(u(12.))
        .rounded(u(RADIUS_S))
        .border_1()
        .border_color(if on { t.accent } else { t.border2 })
        .bg(t.surface)
        .text_size(u(BASE))
        .when(on, |d| {
            d.shadow(vec![BoxShadow {
                color: t.accent_soft2,
                offset: point(px(0.), px(0.)),
                blur_radius: px(0.),
                spread_radius: u(3.),
                inset: false,
            }])
        })
        .child(div().absolute().left(u(10.)).top(u(10.)).child(icon("search", 15., t.fg3)))
        .child(input.clone())
}

/// A paragraph of words that wraps, some of them in mono: a name, a branch, a path.
pub fn words(parts: &[(String, bool)], color: Hsla) -> gpui::StyledText {
    let text: String = parts.iter().map(|p| p.0.as_str()).collect();
    let runs = parts
        .iter()
        .filter(|p| !p.0.is_empty())
        .map(|(s, mono)| gpui::TextRun {
            len: s.len(),
            font: gpui::font(if *mono { theme::MONO } else { theme::SANS }),
            color,
            background_color: None,
            underline: None,
            strikethrough: None,
        })
        .collect();
    gpui::StyledText::new(text).with_runs(runs)
}

/// A link-looking button, as .linkish: the accent, underlined, its line darker under the pointer.
pub fn linkish(
    id: impl Into<ElementId>,
    text: impl Into<SharedString>,
    t: &Theme,
    click: impl Fn(&mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let (accent, soft) = (t.accent, theme::fade(t.accent, 0.35));
    div()
        .id(id.into())
        .max_w_full()
        .min_w_0()
        .cursor_pointer()
        .text_color(accent)
        .underline()
        .text_decoration_color(soft)
        .hover(move |s| s.text_decoration_color(accent))
        .on_click(move |_, w, cx| click(w, cx))
        .child(text.into())
}

/// A chip, as .chip: a pill of words, its edge a hairline of its colour.
pub fn chip(text: impl Into<SharedString>, fg: Hsla, bg: Hsla, mono: bool) -> gpui::Div {
    div()
        .h(u(20.))
        .px(u(8.))
        .flex()
        .items_center()
        .rounded_full()
        .bg(bg)
        .text_color(fg)
        .border_1()
        .border_color(theme::fade(fg, 0.22))
        .text_size(u(SM))
        .when(mono, |d| d.font_family(theme::MONO))
        .when(!mono, |d| d.font_weight(FontWeight::MEDIUM))
        .child(text.into())
}

/// A PR or branch in a row's words: #12 title, else its branch.
fn word(g: &PrGraph, id: &str) -> String {
    match g.prs.iter().find(|p| p.id == id) {
        Some(p) => match p.number {
            Some(n) => format!("#{n} {}", p.title),
            None => p.head.clone(),
        },
        None => id.to_string(),
    }
}

pub struct PrsView {
    pub ws: Entity<Workspace>,
    pub stage: Entity<Stage>,
    find: Entity<TextInput>,
    focus_handle: FocusHandle,
    /// A hub lit, the view's own pick.
    focus: Option<String>,
    states: HashSet<String>,
    connecting: Option<String>,
    looked: Looked,
    /// What the tree docs say of the code, for each PR's flows; and the picked PR's review's changes to mark and its head.
    flows: Option<(String, HashMap<String, Vec<(String, String)>>)>,
    facts: Option<(String, u64, Arc<AtlasFacts>)>,
    graph: Option<Arc<PrGraph>>,
    links: Vec<PrLink>,
    read_for: Option<String>,
    shown_for: Option<(usize, usize, usize)>,
    want_focus: bool,
    bench: Option<Task<()>>,
    tasks: Vec<Task<()>>,
    _subs: Vec<Subscription>,
}

impl PrsView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        let stage = cx.new(|cx| Stage::new(false, cx));
        let find = cx.new(|cx| TextInput::new("Find a PR or a branch", cx));
        let states: HashSet<String> = theme::prefs(cx)
            .pr_states
            .clone()
            .unwrap_or_else(|| STATES.iter().map(|s| s.to_string()).collect())
            .into_iter()
            .collect();
        let subs = vec![
            cx.observe(&ws, |this, ws, cx| {
                let w = ws.read(cx);
                if w.route.view == View::Prs && !this.want_focus && this.read_for.as_deref() != Some(&w.name) {
                    this.want_focus = true;
                }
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
        let mut v = PrsView {
            ws,
            stage,
            find,
            focus_handle: cx.focus_handle(),
            focus: None,
            states,
            connecting: None,
            looked: Looked::default(),
            flows: None,
            facts: None,
            graph: None,
            links: vec![],
            read_for: None,
            shown_for: None,
            want_focus: true,
            bench: None,
            tasks: vec![],
            _subs: subs,
        };
        v.sync(cx);
        v
    }

    /// Reads what the view needs once it shows: the PRs (once per project, as the web app reads them on opening the atlas), the docs'
    /// flows of the code, and the picked PR's review facts; and gives the stage the graph whenever the PRs, links or states change.
    fn sync(&mut self, cx: &mut Context<Self>) {
        let w = self.ws.read(cx);
        if w.route.view != View::Prs || w.project.is_none() {
            return;
        }
        let name = w.name.clone();
        if self.read_for.as_deref() != Some(&name) {
            self.read_for = Some(name.clone());
            self.graph = None;
            self.facts = None;
            self.ws.update(cx, |w, cx| w.load_prs(false, cx));
        }
        if self.flows.as_ref().is_none_or(|f| f.0 != name) {
            self.flows = Some((name.clone(), HashMap::new()));
            let path = format!("/api/atlas?{}", of(&name));
            self.read::<AtlasFacts>(path, cx, move |this, f, cx| {
                let mut by: HashMap<String, Vec<(String, String)>> = HashMap::new();
                let titles: HashMap<String, String> = this
                    .ws
                    .read(cx)
                    .project
                    .iter()
                    .flat_map(|p| p.catalog.flows.iter().map(|f| (f.path.clone(), f.title.clone())))
                    .collect();
                for d in &f.docs {
                    for file in &d.files {
                        let list = by.entry(file.clone()).or_default();
                        if !list.iter().any(|x| x.0 == d.path) {
                            list.push((d.path.clone(), titles.get(&d.path).cloned().unwrap_or_else(|| d.path.clone())));
                        }
                    }
                }
                this.flows = Some((name.clone(), by));
                this.shown_for = None;
                this.rebuild(cx);
            });
        }
        let w = self.ws.read(cx);
        let g = w.prs.clone();
        let changed = match (&g, &self.graph) {
            (Some(a), Some(b)) => !Arc::ptr_eq(a, b),
            (Some(_), None) => true,
            _ => false,
        };
        if changed || self.links != w.links {
            self.graph = g;
            self.links = w.links.clone();
            self.shown_for = None;
        }
        // The picked PR's review: whether its every change is marked, and at which head
        let entry = self.picked(cx).and_then(|p| p.entry.clone());
        let changes = self.ws.read(cx).changes;
        if let Some(e) = entry
            && self.facts.as_ref().is_none_or(|f| f.0 != e || f.1 != changes)
        {
            self.facts = Some((e.clone(), changes, Arc::new(AtlasFacts::default())));
            let path = format!("/api/atlas?{}&entry={}", of(&self.ws.read(cx).name), enc(&e));
            self.read::<AtlasFacts>(path, cx, move |this, f, cx| {
                this.facts = Some((e.clone(), changes, Arc::new(f)));
                cx.notify();
            });
        }
        self.rebuild(cx);
    }

    fn read<T: serde::de::DeserializeOwned + Send + 'static>(
        &mut self,
        path: String,
        cx: &mut Context<Self>,
        then: impl FnOnce(&mut Self, T, &mut Context<Self>) + 'static,
    ) {
        let server = self.ws.read(cx).server.clone();
        let job = cx.background_spawn(async move { server.get::<T>(&path) });
        self.tasks.retain(|t| !t.is_ready());
        self.tasks.push(cx.spawn(async move |this, cx| {
            if let Ok(v) = job.await {
                this.update(cx, |this, cx| then(this, v, cx)).ok();
            }
        }));
    }

    /// The graph for the stage: the PRs in the states shown, the links you drew, each PR's island its main flow.
    fn rebuild(&mut self, cx: &mut Context<Self>) {
        let Some(g) = self.graph.clone() else { return };
        let key = (
            Arc::as_ptr(&g) as usize,
            self.links.len(),
            self.states.len() * 31 + self.states.iter().map(|s| s.len()).sum::<usize>(),
        );
        if self.shown_for == Some(key) {
            return;
        }
        self.shown_for = Some(key);
        let shown = PrGraph {
            base: g.base.clone(),
            source: g.source.clone(),
            prs: g.prs.iter().filter(|p| self.states.contains(&p.state)).cloned().collect(),
            method: g.method.clone(),
        };
        let flows = self.flows.as_ref().map(|f| f.1.clone()).unwrap_or_default();
        let (nodes, edges) = graph::prs_graph(&shown, &self.links, &|f| flows.get(f).and_then(|l| l.first()).map(|x| x.1.clone()));
        self.stage.update(cx, |s, cx| s.set_graph(nodes, edges, cx));
    }

    fn picked(&self, cx: &App) -> Option<Pr> {
        let w = self.ws.read(cx);
        let id = w.route.pr.as_ref()?;
        w.prs.as_ref()?.prs.iter().find(|p| &p.id == id).cloned()
    }

    fn on_stage(&mut self, _: Entity<Stage>, e: &StageEvent, cx: &mut Context<Self>) {
        match e {
            StageEvent::Pick(id) => self.pick_node(id.clone(), cx),
            StageEvent::Open(id) => {
                let p = self
                    .ws
                    .read(cx)
                    .prs
                    .as_ref()
                    .and_then(|g| g.prs.iter().find(|p| &p.id == id).cloned());
                if let Some(p) = p {
                    if let Some(e) = p.entry {
                        self.ws.update(cx, |w, cx| {
                            w.go(
                                Route {
                                    view: View::Review,
                                    entry: Some(e),
                                    ..Default::default()
                                },
                                cx,
                            )
                        });
                    } else if let Some(u) = p.url {
                        cx.open_url(&u);
                    }
                }
            }
            StageEvent::Background => {
                if self.connecting.take().is_none() {
                    self.drop_pick(cx);
                }
                cx.notify();
            }
            StageEvent::Hover(..) => {}
        }
    }

    /// A press on a node: a hub lights its PRs, the view's own pick; with a link being drawn, the PR it ends at; else the PR, picked.
    fn pick_node(&mut self, id: String, cx: &mut Context<Self>) {
        if id.starts_with("hub:") {
            self.focus = Some(id);
            if self.ws.read(cx).route.pr.is_some() {
                self.ws.update(cx, |w, cx| w.patch(|r| r.pr = None, cx));
            }
            cx.notify();
            return;
        }
        if let Some(from) = self.connecting.clone().filter(|c| *c != id) {
            let path = format!("/api/links?{}", of(&self.ws.read(cx).name));
            let body = PrLink { from, to: id, note: None };
            let server = self.ws.read(cx).server.clone();
            let job = cx.background_spawn(async move { server.post::<_, PrLink>(&path, &body) });
            self.tasks.push(cx.spawn(async move |this, cx| {
                let r = job.await;
                this.update(cx, |this, cx| match r {
                    Ok(_) => {
                        this.connecting = None;
                        this.ws.update(cx, |w, cx| w.load_prs(false, cx));
                    }
                    Err(e) => this.ws.update(cx, |w, cx| w.toast(e, cx)),
                })
                .ok();
            }));
            return;
        }
        self.pick(id, false, cx);
    }

    /// Picks a PR, and the view glides to it, as you made the pick: from the atlas as it is, from the side closer.
    pub fn pick(&mut self, id: String, side: bool, cx: &mut Context<Self>) {
        if self.ws.read(cx).route.pr.as_deref() == Some(&id) {
            return;
        }
        self.stage.update(cx, |s, cx| s.center(&id, side, cx));
        self.ws.update(cx, |w, cx| w.patch(|r| r.pr = Some(id), cx));
    }

    /// Lets the pick go; a step back brings it again.
    fn drop_pick(&mut self, cx: &mut Context<Self>) {
        self.focus = None;
        if self.ws.read(cx).route.pr.is_some() {
            self.ws.update(cx, |w, cx| w.patch(|r| r.pr = None, cx));
        }
    }

    fn flip(&mut self, s: &str, cx: &mut Context<Self>) {
        if !self.states.remove(s) {
            self.states.insert(s.to_string());
        }
        let kept: Vec<String> = STATES.iter().filter(|x| self.states.contains(**x)).map(|x| x.to_string()).collect();
        theme::set(cx, |p| p.pr_states = Some(kept));
        self.shown_for = None;
        self.rebuild(cx);
        cx.notify();
    }

    fn unlink(&mut self, l: PrLink, cx: &mut Context<Self>) {
        let path = format!("/api/links?{}&from={}&to={}", of(&self.ws.read(cx).name), enc(&l.from), enc(&l.to));
        let server = self.ws.read(cx).server.clone();
        let job = cx.background_spawn(async move { server.send::<()>("DELETE", &path, None) });
        self.tasks.push(cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                this.ws.update(cx, |w, cx| match r {
                    Ok(()) => w.load_prs(false, cx),
                    Err(e) => w.toast(e, cx),
                })
            })
            .ok();
        }));
    }

    fn dismiss(&mut self, _: &Dismiss, _: &mut Window, cx: &mut Context<Self>) {
        // Esc lets the pick go, or the link being drawn, once nothing over the page takes it first
        let w = self.ws.read(cx);
        if w.palette || w.help || w.settings || w.session_open || w.asking.is_some() {
            return cx.propagate();
        }
        if self.connecting.take().is_some() {
            return cx.notify();
        }
        if w.route.pr.is_some() || self.focus.is_some() {
            self.drop_pick(cx);
            return cx.notify();
        }
        cx.propagate();
    }

    fn side(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let w = self.ws.read(cx);
        let Some(g) = w.prs.clone() else {
            return div()
                .p(u(16.))
                .text_color(t.fg2)
                .text_size(u(BASE))
                .child("Reading the PRs…")
                .into_any_element();
        };
        let name = w.name.clone();
        let sel = w.route.pr.clone();
        let me = cx.entity();
        let numbered = g.prs.iter().filter(|p| p.number.is_some()).count();
        let merged: HashSet<&str> = g
            .prs
            .iter()
            .filter(|p| p.state == "merged" && p.entry.is_some())
            .map(|p| p.head.as_str())
            .collect();
        let merged = merged.len();
        let branches = |n: usize| format!("{n} {}", if n == 1 { "branch" } else { "branches" });
        let q = self.find.read(cx).text().trim().to_string();
        let mut list: Vec<Pr> = g
            .prs
            .iter()
            .filter(|p| {
                self.states.contains(&p.state)
                    && (q.is_empty()
                        || fuzzy(
                            &q,
                            &format!(
                                "{} {} {} {}",
                                p.number.map(|n| n.to_string()).unwrap_or_default(),
                                p.title,
                                p.head,
                                p.author.clone().unwrap_or_default()
                            ),
                        )
                        .is_some())
            })
            .cloned()
            .collect();
        let rank = |s: &str| STATES.iter().position(|x| *x == s).unwrap_or(9);
        list.sort_by(|a, b| {
            rank(&a.state).cmp(&rank(&b.state)).then_with(|| {
                graph::iso_ms(&b.created)
                    .unwrap_or(f64::NAN)
                    .partial_cmp(&graph::iso_ms(&a.created).unwrap_or(f64::NAN))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
        });
        let news: Arc<Vec<bool>> = Arc::new(list.iter().map(|p| self.looked.news(&name, &g, p)).collect());
        let head = div()
            .p(u(16.))
            .flex()
            .flex_col()
            .gap(u(12.))
            .border_b_1()
            .border_color(t.border)
            .child(div().child(div().font_weight(FontWeight::SEMIBOLD).child("PR atlas")).child(
                div().text_color(t.fg2).text_size(u(MD)).child(words(
                    &[
                        (
                            format!(
                                "{} from {}, {} with none, into ",
                                ui::plural(numbered, "PR"),
                                if g.source == "github" { "GitHub" } else { "no GitHub here" },
                                branches(g.prs.len() - numbered)
                            ),
                            false,
                        ),
                        (g.base.clone(), true),
                    ],
                    t.fg2,
                )),
            ))
            .child(div().flex().flex_wrap().gap(u(4.)).children(STATES.iter().map(|&s| {
                let on = self.states.contains(s);
                let n = g.prs.iter().filter(|p| p.state == s).count();
                let me = me.clone();
                let (edge, ink) = if on { (t.border2, t.fg) } else { (t.border, t.fg3) };
                btn(ElementId::Name(format!("pstate-{s}").into()), Kind::Ghost)
                    .on(on)
                    .with(move |d| {
                        d.h(u(24.))
                            .px(u(8.))
                            .gap(u(4.))
                            .rounded_full()
                            .border_1()
                            .text_size(u(SM))
                            .border_color(edge)
                            .text_color(ink)
                    })
                    .child(pdot(s, t).with_spring(
                        ElementId::Name(format!("pstate-dot-{s}").into()),
                        gpui::SpringAnimation::new(theme::SPRING).to(gpui::AnimationPhase(if on { 1. } else { 0. })),
                        |el, p| el.opacity(0.55 + 0.45 * p.0.clamp(0., 1.)).size(u(9. * (0.6 + 0.4 * p.0))),
                    ))
                    .child(s)
                    .child(div().text_color(t.fg3).child(ui::fmt(n)))
                    .click(move |_, _, cx| me.update(cx, |v, cx| v.flip(s, cx)))
            })))
            .child(field(&self.find, t, window, cx))
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(u(8.))
                    .child({
                        let ws = self.ws.clone();
                        btn("prs-again", Kind::Ghost)
                            .small()
                            .tip("Read the PRs from GitHub again")
                            .child("Read again")
                            .click(move |_, _, cx| ws.update(cx, |w, cx| w.load_prs(true, cx)))
                    })
                    .when(merged > 0, |d| {
                        let ws = self.ws.clone();
                        d.child(
                            btn("prs-clean", Kind::Ghost)
                                .small()
                                .tip("Delete the branches here whose PRs merged, and their worktrees, after a look at exactly what goes")
                                .child(broom_icon(14., t.fg2))
                                .child("Clean up")
                                .child(div().text_color(t.fg3).child(ui::fmt(merged)))
                                .click(move |_, window, cx| actions::ask(Action::Cleanup, "", &ws, window, cx)),
                        )
                    }),
            );
        let connecting = self.connecting.clone().map(|c| {
            let me = me.clone();
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap(u(8.))
                .px(u(16.))
                .py(u(8.))
                .bg(t.accent_soft)
                .text_size(u(MD))
                .child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(u(4.))
                        .child("Press the PR to connect")
                        .child(div().font_weight(FontWeight::BOLD).child(word(&g, &c)))
                        .child("to."),
                )
                .child(btn("pconnect-cancel", Kind::Ghost).small().child("Cancel").click(move |_, _, cx| {
                    me.update(cx, |v, cx| {
                        v.connecting = None;
                        cx.notify()
                    })
                }))
        });
        let card = sel
            .as_ref()
            .and_then(|id| g.prs.iter().find(|p| &p.id == id).cloned())
            .map(|p| self.card(&p, &g, t, cx));
        // The list, drawn as it scrolls
        let rows = Arc::new(list);
        let count = rows.len();
        let empty = if g.prs.is_empty() {
            "No PRs, and no branches with work of their own."
        } else {
            "None in the states shown."
        };
        let (rows2, news2, sel2, me2) = (rows.clone(), news.clone(), sel.clone(), me.clone());
        let list = uniform_list("prs-list", count, move |range, window, cx| {
            let t = theme::current(window, cx);
            range
                .map(|i| {
                    let p = &rows2[i];
                    let (me, id) = (me2.clone(), p.id.clone());
                    let on = sel2.as_deref() == Some(&p.id);
                    let fresh = news2[i];
                    let tags: Vec<AnyElement> = {
                        let mut v = vec![];
                        let tag = |text: String, fg: Hsla, bg: Hsla| {
                            div()
                                .h(u(16.))
                                .ml(u(4.))
                                .px(u(4.))
                                .flex()
                                .items_center()
                                .rounded_full()
                                .bg(bg)
                                .text_color(fg)
                                .text_size(u(XS))
                                .font_family(theme::SANS)
                                .font_weight(FontWeight::MEDIUM)
                                .child(text)
                                .into_any_element()
                        };
                        match &p.conflicts {
                            Some(c) if !c.is_empty() => v.push(tag(
                                if c.len() > 1 {
                                    format!("{} conflicts", c.len())
                                } else {
                                    format!("conflicts with {}", c[0].with)
                                },
                                t.red,
                                t.red_soft,
                            )),
                            _ if p.merge.as_deref() == Some("conflicts") => v.push(tag("conflicts".into(), t.red, t.red_soft)),
                            _ => {}
                        }
                        if p.merge.as_deref() == Some("behind") {
                            v.push(tag("behind".into(), t.amber, t.amber_soft));
                        }
                        if p.restack {
                            v.push(tag("restack".into(), t.amber, t.amber_soft));
                        }
                        v
                    };
                    btn(ElementId::Name(format!("pitem-{}", p.id).into()), Kind::Row)
                        .on(on)
                        .tip(if fresh { "New since you looked" } else { "" })
                        .with(move |d| {
                            d.w_full()
                                .h(u(54.))
                                .items_start()
                                .gap(u(12.))
                                .px(u(16.))
                                .py(u(8.))
                                .rounded(px(0.))
                                .text_size(u(BASE))
                                .text_color(if on { t.fg } else { t.fg2 })
                                .when(fresh, |d| d.border_l(u(3.)).border_color(t.accent_fill).pl(u(13.)))
                        })
                        .child(pdot(&p.state, &t).mt(u(5.)))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .flex()
                                .flex_col()
                                .child(
                                    div()
                                        .truncate()
                                        .when(fresh, |d| d.font_weight(FontWeight::SEMIBOLD).text_color(t.fg))
                                        .child(match p.number {
                                            Some(n) => format!("#{n} {}", p.title),
                                            None => p.title.clone(),
                                        }),
                                )
                                .child(
                                    div()
                                        .flex()
                                        .items_center()
                                        .gap(u(4.))
                                        .overflow_hidden()
                                        .whitespace_nowrap()
                                        .text_color(t.fg3)
                                        .font_family(theme::MONO)
                                        .text_size(u(SM))
                                        .when(p.parent.is_some(), |d| d.child(icon("branch", 11., t.fg3)))
                                        .child(format!(
                                            "{}{}",
                                            p.head,
                                            p.author.as_ref().map(|a| format!(" · {a}")).unwrap_or_default()
                                        ))
                                        .children(tags),
                                ),
                        )
                        .when_some(p.checks.as_ref(), |b, c| b.child(check_dot(c, p.id.clone(), &t)))
                        .click(move |_, _, cx| {
                            let id = id.clone();
                            me.update(cx, |v, cx| v.pick(id, true, cx))
                        })
                        .into_any_element()
                })
                .collect()
        })
        .flex_1()
        .min_h_0()
        .py(u(8.));
        div()
            .flex()
            .flex_col()
            .size_full()
            .min_h_0()
            .child(head)
            .children(connecting)
            .children(card)
            .child(if count == 0 {
                div()
                    .px(u(16.))
                    .py(u(12.))
                    .text_color(t.fg3)
                    .text_size(u(MD))
                    .child(empty)
                    .into_any_element()
            } else {
                list.into_any_element()
            })
            .into_any_element()
    }

    /// The picked PR's card: its state, its review and merging on GitHub, its branches, checks, conflicts, when, how big, its flows, its
    /// stack, what it names and what names it, your links, and what to do with it.
    fn card(&mut self, pr: &Pr, g: &PrGraph, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let ws = self.ws.clone();
        let name = self.ws.read(cx).name.clone();
        // Picking a PR is looking at it: what was new about it no longer is
        if self.looked.news(&name, g, pr) {
            self.looked.look(&name, g, pr);
        }
        let live = pr.state == "open" || pr.state == "draft";
        let row = || div().flex().flex_wrap().items_center().gap(u(8.)).text_size(u(MD));
        let faint = |s: &str| div().text_color(t.fg3).child(s.to_string());
        let pick = |id: String, label: String, key: String| {
            let me = me.clone();
            linkish(ElementId::Name(key.into()), label, t, move |_, cx| {
                let id = id.clone();
                me.update(cx, |v, cx| v.pick(id, true, cx))
            })
        };
        let mut el = div()
            .p(u(16.))
            .flex()
            .flex_col()
            .gap(u(8.))
            .border_b_1()
            .border_color(t.border)
            .text_size(u(MD))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .child(pdot(&pr.state, t))
                    .child(div().flex_1().min_w_0().font_weight(FontWeight::BOLD).child(match pr.number {
                        Some(n) => format!("#{n} {}", pr.title),
                        None => pr.title.clone(),
                    }))
                    .child({
                        let ws = ws.clone();
                        btn("pclose", Kind::Icon)
                            .tip("Close the card (Esc)")
                            .with(|d| d.size(u(28.)))
                            .child(icon("x", 14., t.fg2))
                            .click(move |_, _, cx| ws.update(cx, |w, cx| w.patch(|r| r.pr = None, cx)))
                    }),
            )
            .child(
                row()
                    .text_size(u(SM))
                    .child(badge(word_of(&pr.state), state_tone(&pr.state), t))
                    .when_some(pr.review.as_deref().filter(|_| live).map(review_badge), |d, (w, tn)| {
                        d.child(badge(w, tn, t))
                    })
                    .when_some(pr.merge.as_deref().filter(|_| live).map(merge_badge), |d, (w, tn)| {
                        d.child(badge(w, tn, t))
                    })
                    .child(div().font_family(theme::MONO).child(format!("{} ← {}", pr.base, pr.head))),
            );
        if let Some(c) = &pr.checks {
            let said = if c.state == "pass" {
                format!("all {} passing", c.pass)
            } else {
                [
                    (c.pass > 0).then(|| format!("{} passing", c.pass)),
                    (c.fail > 0).then(|| format!("{} failing", c.fail)),
                    (c.pending > 0).then(|| format!("{} running", c.pending)),
                ]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(", ")
            };
            el = el.child(
                row()
                    .child(faint("Checks"))
                    .child(check_dot(c, format!("card-{}", pr.id), t))
                    .child(said)
                    .children(c.failing.iter().enumerate().map(|(i, f)| {
                        let url = f.url.clone();
                        let red = t.red;
                        div()
                            .id(ElementId::NamedInteger("pfail".into(), i as u64))
                            .flex()
                            .items_center()
                            .gap(u(4.))
                            .text_color(red)
                            .when(url.is_some(), |d| {
                                d.cursor_pointer()
                                    .border_b_1()
                                    .border_color(theme::fade(red, 0.35))
                                    .hover(move |s| s.border_color(red))
                                    .child(f.name.clone())
                                    .child(icon("external", 11., red))
                                    .on_click(move |_, _, cx| {
                                        if let Some(u) = &url {
                                            cx.open_url(u)
                                        }
                                    })
                            })
                            .when(f.url.is_none(), |d| d.child(f.name.clone()))
                    })),
            );
        }
        for c in pr.conflicts.iter().flatten() {
            let other = g.prs.iter().find(|p| p.head == c.with && p.tip.is_some() && p.id != pr.id);
            el = el.child(ui::opening(
                ElementId::Name(format!("pclash-{}", c.with).into()),
                row()
                    .child(faint("Conflicts with"))
                    .child(match other {
                        Some(o) => pick(o.id.clone(), c.with.clone(), format!("pclash-to-{}", c.with)).into_any_element(),
                        None => div().font_family(theme::MONO).child(c.with.clone()).into_any_element(),
                    })
                    .child(faint("in"))
                    .children(c.files.iter().take(6).map(|f| chip(f.clone(), t.red, t.red_soft, true)))
                    .when(c.files.len() > 6, |d| d.child(faint(&format!("and {} more", c.files.len() - 6)))),
            ));
        }
        el = el.child(
            row()
                .text_size(u(SM))
                .text_color(t.fg3)
                .when_some(pr.author.clone(), |d, a| d.child(a))
                .child(format!("opened {}", ago(&pr.created)))
                .when_some(pr.closed.clone(), |d, c| {
                    d.child(format!("{} {}", if pr.state == "merged" { "merged" } else { "closed" }, ago(&c)))
                })
                .child(
                    div()
                        .flex()
                        .gap(u(4.))
                        .child(div().text_color(t.green).child(format!("+{}", pr.additions)))
                        .child(div().text_color(t.red).child(format!("−{}", pr.deletions)))
                        .child(format!("in {}", ui::plural(pr.files.len(), "file"))),
                ),
        );
        let flows: Vec<(String, String)> = {
            let by = self.flows.as_ref().map(|f| &f.1);
            let mut out: Vec<(String, String)> = vec![];
            for f in &pr.files {
                for x in by.and_then(|b| b.get(f)).into_iter().flatten() {
                    if !out.iter().any(|o| o.0 == x.0) {
                        out.push(x.clone());
                    }
                }
            }
            out
        };
        if !flows.is_empty() {
            el = el.child(row().child(faint("Flows")).children(flows.into_iter().map(|(path, title)| {
                let ws = ws.clone();
                let (fg, bg) = (t.accent, t.accent_soft);
                div()
                    .id(ElementId::Name(format!("pflow-{path}").into()))
                    .cursor_pointer()
                    .child(chip(title, fg, bg, false).hover(move |s| s.border_color(theme::fade(fg, 0.5))))
                    .on_click(move |_, _, cx| {
                        let doc = path.clone();
                        ws.update(cx, |w, cx| {
                            w.go(
                                Route {
                                    view: View::Docs,
                                    doc: Some(doc),
                                    ..Default::default()
                                },
                                cx,
                            )
                        })
                    })
            })));
        }
        if let Some(up) = &pr.parent {
            el = el.child(
                row()
                    .child(faint("Stacked on"))
                    .child(pick(up.clone(), word(g, up), format!("pup-{up}"))),
            );
        }
        let under: Vec<&Pr> = g.prs.iter().filter(|p| p.parent.as_deref() == Some(&pr.id)).collect();
        if !under.is_empty() {
            el = el.child(
                row()
                    .child(faint("Under it"))
                    .children(under.iter().map(|p| pick(p.id.clone(), word(g, &p.id), format!("punder-{}", p.id)))),
            );
        }
        let named: Vec<String> = pr
            .mentions
            .iter()
            .cloned()
            .chain(g.prs.iter().filter(|p| p.mentions.contains(&pr.id)).map(|p| p.id.clone()))
            .collect();
        if !named.is_empty() {
            el = el.child(
                row().child(faint("Names")).children(
                    named
                        .iter()
                        .enumerate()
                        .map(|(i, m)| pick(m.clone(), word(g, m), format!("pname-{i}-{m}"))),
                ),
            );
        }
        let mine: Vec<PrLink> = self.links.iter().filter(|l| l.from == pr.id || l.to == pr.id).cloned().collect();
        if !mine.is_empty() {
            el = el.child(row().child(faint("Your links")).children(mine.into_iter().map(|l| {
                let other = if l.from == pr.id { l.to.clone() } else { l.from.clone() };
                let me = me.clone();
                div()
                    .flex()
                    .items_center()
                    .gap(px(2.))
                    .child(pick(other.clone(), word(g, &other), format!("plink-{}-{}", l.from, l.to)))
                    .child(
                        btn(ElementId::Name(format!("punlink-{}-{}", l.from, l.to).into()), Kind::Icon)
                            .tip("Remove the link")
                            .with(|d| d.size(u(28.)))
                            .child(icon("x", 12., t.fg2))
                            .click(move |_, _, cx| {
                                let l = l.clone();
                                me.update(cx, |v, cx| v.unlink(l, cx))
                            }),
                    )
            })));
        }
        if pr.restack {
            el = el.child(ui::opening(
                "prestack-row",
                div()
                    .flex()
                    .items_start()
                    .gap(u(8.))
                    .text_color(t.amber)
                    .child(div().mt(px(2.)).child(restack_icon(13., t.amber)))
                    .child(div().flex_1().min_w_0().child(format!(
                        "{} moved on since this was built on it: a restack rebases it, and what's on it, onto the new commits",
                        pr.base
                    ))),
            ));
        }
        if pr.state == "merged" && pr.entry.is_some() {
            el = el.child(
                row()
                    .text_color(t.fg3)
                    .child("Merged; its branch is still here")
                    .when_some(pr.worktree.clone(), |d, w| {
                        d.child(", in").child(div().font_family(theme::MONO).child(w))
                    }),
            );
        }
        if let Some(a) = &pr.auto {
            el = el.child(ui::opening(
                "pauto-row",
                div()
                    .flex()
                    .items_start()
                    .gap(u(8.))
                    .text_color(t.purple)
                    .child(div().mt(px(2.)).child(merge_icon(13., t.purple)))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .child(format!("GitHub merges it with {} once its checks and reviews allow", way(a))),
                    ),
            ));
        }
        // Reviewed: approved on GitHub, or every change of its branch marked here at GitHub's head
        let facts = self.facts.as_ref().filter(|f| Some(&f.0) == pr.entry.as_ref()).map(|f| f.2.clone());
        let marks = pr
            .entry
            .as_ref()
            .and_then(|e| self.ws.read(cx).reviewed.get(e))
            .map(|r| r.marks.clone())
            .unwrap_or_default();
        let marked = facts
            .as_ref()
            .is_some_and(|f| !f.units.is_empty() && f.units.iter().all(|k| marks.contains(k)));
        let reviewed = pr.review.as_deref() == Some("approved")
            || (marked && pr.sha.is_some() && facts.as_ref().and_then(|f| f.head.clone()) == pr.sha);
        let id = pr.id.clone();
        let mut acts = div().flex().flex_wrap().gap(u(8.)).pt(px(2.));
        if let Some(e) = pr.entry.clone() {
            let ws = ws.clone();
            acts = acts.child(
                btn("pact-review", Kind::Plain)
                    .small()
                    .child(icon("code", 14., t.fg))
                    .child("Review it")
                    .click(move |_, _, cx| {
                        let e = e.clone();
                        ws.update(cx, |w, cx| {
                            w.go(
                                Route {
                                    view: View::Review,
                                    entry: Some(e),
                                    ..Default::default()
                                },
                                cx,
                            )
                        })
                    }),
            );
        }
        if pr.entry.is_none() && pr.number.is_some() && live {
            let (ws, id) = (ws.clone(), id.clone());
            acts = acts.child(
                btn("pact-worktree", Kind::Plain)
                    .small()
                    .tip("Check it out with gh pr checkout in a worktree of its own, then review it like a branch here")
                    .child(icon("code", 14., t.fg))
                    .child("Review in a worktree")
                    .click(move |_, window, cx| actions::ask(Action::Checkout, &id, &ws, window, cx)),
            );
        }
        if pr.restack {
            let (ws, id) = (ws.clone(), id.clone());
            let amber = t.amber;
            let amber_edge = theme::mix(amber, t.border, 0.55);
            acts = acts.child(
                btn("pact-restack", Kind::Plain)
                    .small()
                    .tip(format!(
                        "Rebase it onto {}'s new commits, after a look at exactly what moves",
                        pr.base
                    ))
                    .with(move |d| d.text_color(amber).border_color(amber_edge))
                    .child(restack_icon(14., amber))
                    .child("Restack")
                    .click(move |_, window, cx| actions::ask(Action::Restack, &id, &ws, window, cx)),
            );
        }
        if pr.state == "merged" && pr.entry.is_some() {
            let (ws, id) = (ws.clone(), id.clone());
            acts = acts.child(
                btn("pact-clean", Kind::Ghost)
                    .small()
                    .tip("Delete its branch here, and its worktree, after a look at exactly what goes")
                    .child(broom_icon(14., t.fg2))
                    .child(if pr.worktree.is_some() {
                        "Remove its worktree"
                    } else {
                        "Delete its branch"
                    })
                    .click(move |_, window, cx| actions::ask(Action::Cleanup, &id, &ws, window, cx)),
            );
        }
        if pr.state == "open"
            && pr.number.is_some()
            && let (Some(sha), Some(method)) = (pr.sha.clone(), g.method.clone())
            && pr.auto.is_none()
        {
            let (ws, id) = (ws.clone(), id.clone());
            let purple = t.purple;
            let purple_edge = theme::mix(purple, t.border, 0.4);
            let tip = if reviewed {
                format!("GitHub merges it with {} once its checks and reviews allow", way(&method))
            } else if marked {
                format!(
                    "GitHub's head {} isn't the one reviewed here: fetch it, then look again",
                    &sha[..sha.len().min(7)]
                )
            } else {
                "Mark every change of it reviewed here, or approve it on GitHub, first".into()
            };
            acts = acts.child(
                btn("pact-merge", Kind::Plain)
                    .small()
                    .disabled(!reviewed)
                    .tip(tip)
                    .when(reviewed, move |b| b.with(move |d| d.text_color(purple).border_color(purple_edge)))
                    .child(merge_icon(14., if reviewed { purple } else { t.fg }))
                    .child("Merge when ready")
                    .click(move |_, window, cx| actions::ask(Action::Merge, &id, &ws, window, cx)),
            );
        }
        if let Some(url) = pr.url.clone() {
            acts = acts.child(
                btn("pact-github", Kind::Ghost)
                    .small()
                    .child(icon("external", 14., t.fg2))
                    .child("GitHub")
                    .click(move |_, _, cx| cx.open_url(&url)),
            );
        }
        {
            let (ws, id) = (ws.clone(), id.clone());
            acts = acts.child(
                btn("pact-note", Kind::Ghost)
                    .small()
                    .child(icon("message", 14., t.fg2))
                    .child("Note")
                    .click(move |_, _, cx| {
                        let a = Anchor {
                            pr: Some(id.clone()),
                            ..Default::default()
                        };
                        ws.update(cx, |w, cx| w.pin(a, cx))
                    }),
            );
        }
        {
            let (me, id) = (me.clone(), id.clone());
            acts = acts.child(
                btn("pact-link", Kind::Ghost)
                    .small()
                    .tip("Draw a link from it to another PR")
                    .child(icon("link", 14., t.fg2))
                    .child("Link to…")
                    .click(move |_, _, cx| {
                        let id = id.clone();
                        me.update(cx, |v, cx| {
                            v.connecting = Some(id);
                            cx.notify()
                        })
                    }),
            );
        }
        el.child(acts).into_any_element()
    }
}

/// A scripted look at the PR atlas (TREEFY_BENCH=tour), through the handlers a pointer runs, each step announced on stderr for a
/// screenshot: hover a PR, pick it, ask an action on it (TREEFY_TOUR_ACT: merge, restack, cleanup, checkout; TREEFY_TOUR_PRESS=1 runs
/// it), drop a node elsewhere, then each shape.
fn tour(stage: gpui::WeakEntity<Stage>, view: gpui::WeakEntity<PrsView>, window: &mut Window, cx: &mut Context<PrsView>) -> Task<()> {
    cx.spawn_in(window, async move |_, cx| {
        let slow: u64 = std::env::var("TREEFY_TOUR_SLOW").ok().and_then(|v| v.parse().ok()).unwrap_or(1);
        let pause = move |ms: u64| Duration::from_millis(if ms > 100 { ms * slow } else { ms });
        let still = async |cx: &mut gpui::AsyncWindowContext| {
            for _ in 0..600 {
                if stage.read_with(cx, |s, _| s.still_since.is_some()).unwrap_or(true) {
                    break;
                }
                cx.background_executor().timer(pause(16)).await;
            }
        };
        still(cx).await;
        eprintln!("tour start");
        cx.background_executor().timer(pause(2500)).await;
        let want = std::env::var("TREEFY_TOUR_PR").ok();
        let Ok(Some(id)) = stage.read_with(cx, |s, _| {
            want.filter(|w| s.shown.index.contains_key(w))
                .or_else(|| s.shown.nodes.iter().find(|n| n.id.starts_with("pr:")).map(|n| n.id.clone()))
                .or_else(|| s.shown.nodes.iter().find(|n| n.state != "hub").map(|n| n.id.clone()))
        }) else {
            return;
        };
        let at = stage.read_with(cx, |s, _| s.on_window(&id)).ok().flatten().unwrap_or_default();
        let _ = stage.update(cx, |s, cx| s.poke(at, 1, cx));
        eprintln!("tour hover {id}");
        cx.background_executor().timer(pause(1800)).await;
        let _ = stage.update(cx, |s, cx| {
            s.poke(at, 0, cx);
            s.poke(at, 2, cx)
        });
        eprintln!("tour pick {id}");
        cx.background_executor().timer(pause(2500)).await;
        if let Ok(act) = std::env::var("TREEFY_TOUR_ACT") {
            let action = match act.as_str() {
                "merge" => Action::Merge,
                "restack" => Action::Restack,
                "checkout" => Action::Checkout,
                _ => Action::Cleanup,
            };
            let target = if act == "cleanup-all" { String::new() } else { id.clone() };
            let _ = view.update_in(cx, |v, window, cx| actions::ask(action, &target, &v.ws, window, cx));
            eprintln!("tour ask {act}");
            cx.background_executor().timer(pause(4000)).await;
            if std::env::var("TREEFY_TOUR_PRESS").is_ok_and(|v| v == "1") {
                let _ = view.update(cx, |v, cx| {
                    if let Some(a) = v.ws.read(cx).asking.clone().and_then(|a| a.downcast::<actions::Confirm>().ok()) {
                        a.update(cx, |c, cx| c.press(cx));
                    }
                });
                eprintln!("tour pressed");
                cx.background_executor().timer(pause(5000)).await;
            }
            let _ = view.update(cx, |v, cx| {
                v.ws.update(cx, |w, cx| {
                    w.asking = None;
                    cx.notify()
                })
            });
        }
        // A node dropped elsewhere: it stays there, pinned
        let other = stage
            .read_with(cx, |s, _| {
                s.shown
                    .nodes
                    .iter()
                    .rev()
                    .find(|n| n.id != id && n.state != "hub")
                    .map(|n| n.id.clone())
            })
            .ok()
            .flatten();
        if let Some(o) = other
            && let Ok(Some(p)) = stage.read_with(cx, |s, _| s.on_window(&o))
        {
            let _ = stage.update(cx, |s, cx| s.poke(p, 0, cx));
            for i in 1..=20 {
                let q = point(p.x + px(8. * i as f32), p.y + px(5. * i as f32));
                let _ = stage.update(cx, |s, cx| s.poke(q, 1, cx));
                cx.background_executor().timer(pause(16)).await;
            }
            let _ = stage.update(cx, |s, cx| s.poke(point(p.x + px(160.), p.y + px(100.)), 2, cx));
            eprintln!("tour pinned {o}");
            cx.background_executor().timer(pause(2500)).await;
        }
        for shape in [
            graph::Shape::Force,
            graph::Shape::Radial,
            graph::Shape::Islands,
            graph::Shape::Lanes,
            graph::Shape::Metro,
        ] {
            let _ = stage.update(cx, |s, cx| s.set_shape(shape, cx));
            cx.background_executor().timer(pause(300)).await;
            still(cx).await;
            eprintln!("tour shape {}", shape.key());
            cx.background_executor().timer(pause(2500)).await;
        }
        eprintln!("tour end");
        let _ = cx.update(|_, cx| cx.quit());
    })
}

/// An empty stage's card: what's missing and how to get some, its glyph bobbing.
pub fn empty_card(id: &str, glyph: AnyElement, title: &str, body: AnyElement, act: Option<AnyElement>, t: &Theme) -> impl IntoElement {
    div()
        .absolute()
        .inset_0()
        .flex()
        .items_center()
        .justify_center()
        .p(u(24.))
        .child(ui::opening(
            ElementId::Name(format!("{id}-in").into()),
            div()
                .id(ElementId::Name(id.to_string().into()))
                .occlude()
                .max_w(u(440.))
                .flex()
                .flex_col()
                .items_center()
                .gap(u(12.))
                .pt(u(28.))
                .px(u(28.))
                .pb(u(24.))
                .rounded(u(RADIUS_L))
                .border_1()
                .border_color(t.border)
                .bg(theme::mix(t.surface, t.bg, 0.9))
                .shadow(vec![BoxShadow {
                    color: t.shadow2,
                    offset: point(px(0.), u(4.)),
                    blur_radius: u(12.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .text_size(u(BASE))
                .child(
                    div()
                        .size(u(48.))
                        .flex()
                        .items_center()
                        .justify_center()
                        .rounded(u(RADIUS_L))
                        .border_1()
                        .border_color(t.border)
                        .bg(t.bg2)
                        .child(glyph)
                        .with_animation(
                            ElementId::Name(format!("{id}-bob").into()),
                            Animation::new(Duration::from_millis(3600)).repeat(),
                            |el, p| el.mt(u(-3. * (0.5 - 0.5 * (p * std::f32::consts::TAU).cos()))),
                        ),
                )
                .child(
                    div()
                        .text_size(u(theme::LG))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(t.fg)
                        .child(title.to_string()),
                )
                .child(body)
                .children(act),
        ))
}

impl Focusable for PrsView {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus_handle.clone()
    }
}

impl Render for PrsView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        // The view takes the keys as it opens, so Esc reaches it
        if self.want_focus {
            self.want_focus = false;
            if !window
                .focused(cx)
                .is_some_and(|f| f != self.focus_handle && self.focus_handle.contains(&f, window))
            {
                window.focus(&self.focus_handle, cx);
            }
        }
        // What's picked keeps its stack, what it names and what names it, its hub and its links bright; a hub its PRs
        let (sel, near, news) = {
            let w = self.ws.read(cx);
            let at = w.route.pr.clone().or_else(|| self.focus.clone());
            let shown = self.stage.read(cx).shown.clone();
            let near = at.as_ref().map(|at| {
                let mut keep: HashSet<String> = HashSet::from([at.clone()]);
                for e in &shown.edges {
                    if &e.from == at || &e.to == at {
                        keep.insert(e.from.clone());
                        keep.insert(e.to.clone());
                    }
                }
                keep
            });
            let mut news = HashSet::new();
            if let Some(g) = w.prs.clone() {
                let name = w.name.clone();
                for p in &g.prs {
                    if Some(&p.id) != w.route.pr.as_ref() && self.looked.news(&name, &g, p) {
                        news.insert(p.id.clone());
                    }
                }
            }
            (at, near, news)
        };
        self.stage.update(cx, |s, cx| s.set_focus(sel, near, news, cx));
        // A timing run, once the graph shows
        if self.bench.is_none() && std::env::var("TREEFY_BENCH").is_ok_and(|v| v == "tour") && self.stage.read(cx).plan.is_some() {
            window.activate_window();
            self.bench = Some(tour(self.stage.downgrade(), cx.entity().downgrade(), window, cx));
        }
        if self.bench.is_none() && std::env::var("TREEFY_BENCH").is_ok() && self.stage.read(cx).plan.is_some() {
            let t0 = std::env::var("TREEFY_T0")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .map(|ns| std::time::UNIX_EPOCH + Duration::from_nanos(ns));
            let stage = self.stage.downgrade();
            eprintln!("bench window active: {}", window.is_window_active());
            window.activate_window();
            self.bench = Some(cx.spawn(async move |_, cx| super::atlas::bench(stage, t0, cx).await));
        }
        let side = self.side(&t, window, cx);
        let w = self.ws.read(cx);
        let g = w.prs.clone();
        let none = g.as_ref().is_some_and(|g| g.prs.is_empty());
        let hidden = g.as_ref().is_some_and(|g| !g.prs.is_empty()) && self.stage.read(cx).is_empty();
        let overlay: Option<AnyElement> = if none {
            let ws = self.ws.clone();
            let local = g.as_ref().is_some_and(|g| g.source == "local");
            Some(
                empty_card(
                    "prs-empty",
                    icon("branch", 18., t.fg2).into_any_element(),
                    "No PRs or branches yet",
                    div()
                        .flex()
                        .flex_col()
                        .gap(u(12.))
                        .text_center()
                        .child(div().text_color(t.fg2).child(
                            "Each pull request shows here on the branch it merges into, and each branch here with commits of its own. Open a PR, or push a branch, then read again.",
                        ))
                        .when(local, |d| {
                            d.child(div().text_color(t.fg3).child(
                                "gh can't list this repo's PRs here: sign in with gh auth login, in a clone whose remote is on GitHub.",
                            ))
                        })
                        .into_any_element(),
                    Some(
                        btn("prs-empty-again", Kind::Plain)
                            .small()
                            .child("Read again")
                            .click(move |_, _, cx| ws.update(cx, |w, cx| w.load_prs(true, cx)))
                            .into_any_element(),
                    ),
                    &t,
                )
                .into_any_element(),
            )
        } else if hidden {
            let me = cx.entity();
            Some(
                empty_card(
                    "prs-hidden",
                    icon("eye", 18., t.fg2).into_any_element(),
                    "None in the states shown",
                    div()
                        .text_center()
                        .text_color(t.fg2)
                        .child("Every PR here is in a state the side hides. Turn one on there, or show them all.")
                        .into_any_element(),
                    Some(
                        btn("prs-show-all", Kind::Plain)
                            .small()
                            .child("Show every state")
                            .click(move |_, _, cx| {
                                me.update(cx, |v, cx| {
                                    v.states = STATES.iter().map(|s| s.to_string()).collect();
                                    theme::set(cx, |p| p.pr_states = Some(STATES.iter().map(|s| s.to_string()).collect()));
                                    v.shown_for = None;
                                    v.rebuild(cx);
                                    cx.notify();
                                })
                            })
                            .into_any_element(),
                    ),
                    &t,
                )
                .into_any_element(),
            )
        } else {
            None
        };
        let _ = Instant::now();
        div()
            .id("prs-view")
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
                    .children(overlay),
            )
            .child(
                div()
                    .w(u(320.))
                    .flex_none()
                    .h_full()
                    .border_l_1()
                    .border_color(t.border)
                    .bg(t.bg)
                    .flex()
                    .flex_col()
                    .min_h_0()
                    .child(side),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fuzzy_matches_as_the_web_app_does() {
        assert!(fuzzy("", "x").is_some());
        assert!(fuzzy("send", "Send the batch").unwrap() > fuzzy("sb", "Send the batch").unwrap());
        assert!(fuzzy("stb", "Send the batch").is_some());
        assert!(fuzzy("zz", "Send").is_none());
        // A match at a word's start beats one inside a word
        assert!(fuzzy("bat", "the batch").unwrap() > fuzzy("atc", "the batch").unwrap());
    }

    #[test]
    fn says_how_long_ago_as_the_web_apps_cards_do() {
        assert_eq!(ago(&crate::store::now_iso()), "just now");
        assert_eq!(ago("2001-02-03T04:05:06Z"), "Feb 3, 2001");
        assert_eq!(ago("nope"), "");
    }

    #[test]
    fn a_prs_stamp_changes_with_what_makes_it_news() {
        let p: Pr = serde_json::from_str(
            r#"{"id":"pr:1","title":"t","state":"open","base":"main","head":"x","created":"2026-11-20T10:00:00Z","tip":"a"}"#,
        )
        .unwrap();
        let q = Pr {
            tip: Some("b".into()),
            ..p.clone()
        };
        assert_eq!(stamp(&p), "a|||||");
        assert_ne!(stamp(&p), stamp(&q));
    }
}

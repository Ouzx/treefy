//! The Wizard, as the web app's (apps/local/app/ui/Wizard.tsx, apps/local/app/lib/weigh.ts): a change walked a step at a time, by the
//! tour its agent wrote, else every node with something to review by weight; the steps down the side, each one's words, its node in
//! its flow and its card, then the changes to review in a bare changes pane that the step leads.

use crate::store::{Mode, Route, View, Workspace, now_iso};
use crate::theme::{self, BASE, GLIDE, LG, MD, RADIUS, SM, XL, XXL, u};
use crate::types::{Anchor, Note, Review, Target, Tour};
use crate::ui::{self, Kind, btn, icon};
use crate::views::changes::{self, Change, ChangesEvent, ChangesPane, Names};
use crate::views::moves::respaced;
use crate::views::noise::is_test;
use crate::views::review::derive::{DocView, Scope, Units, changes_for, state_of};
use crate::views::review::{Derived, ReviewView, empty, loading, md, verdict, what};
use crate::views::session::{note_id, put_note, session_id};
use crate::views::tree::{self, Decor, FlowTree, Place};
use gpui::{
    Animation, AnimationExt, AnyElement, App, AppContext, Bounds, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, InteractiveElement,
    IntoElement, KeyBinding, ParentElement, Pixels, Render, StatefulInteractiveElement, Styled, Window, actions, div,
    prelude::FluentBuilder, px,
};
use gpui::{AnimationPhase, SpringAnimation};
use regex::Regex;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

actions!(wizard, [Next, Prev, Finish, Comment]);

/// The Wizard's keys, as the web app's: → or l the next step, ← or h the one before, x marks it reviewed and goes on, c adds it to the
/// review session; never while typing.
pub fn bind_keys(cx: &mut App) {
    let c = Some("Wizard && !TextInput");
    cx.bind_keys([
        KeyBinding::new("right", Next, c),
        KeyBinding::new("l", Next, c),
        KeyBinding::new("left", Prev, c),
        KeyBinding::new("h", Prev, c),
        KeyBinding::new("x", Finish, c),
        KeyBinding::new("c", Comment, c),
    ]);
}

// A step's weight (weigh.ts)

/// What a step of a walk is: the core of the change, a node changed in its doc alone, wiring (imports, config), or tests.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Weight {
    Core,
    Doc,
    Wiring,
    Tests,
}

impl Weight {
    fn rank(self) -> u8 {
        match self {
            Weight::Core => 0,
            Weight::Doc => 1,
            Weight::Wiring => 2,
            Weight::Tests => 3,
        }
    }

    /// The chapter a step of its weight reads under.
    fn group(self) -> &'static str {
        match self {
            Weight::Core => "The core, most changed first",
            Weight::Doc => "Docs alone",
            Weight::Wiring => "Wiring and whitespace",
            Weight::Tests => "Tests",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Weighed {
    pub kind: Weight,
    pub weight: usize,
    pub why: String,
}

fn re(cell: &'static OnceLock<Regex>, src: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(src).expect("a fixed pattern"))
}

/// A line that only wires code together: blank, an import, an export from elsewhere, a require, an include or a use.
fn glue(line: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    re(
        &R,
        r"^\s*$|^\s*(import\b|export\s+(type\s+)?(\*|\{[^}]*\})\s+from\b|from\s+\S+\s+import\b|(const|let|var)\s+.+=\s*require\(|#include\b|use\s+[\w:{}, ]+;?\s*$)",
    )
    .is_match(line)
}

/// A file that configures, not code: JSON, YAML, TOML, lockfiles and the like.
fn config(path: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    re(
        &R,
        r"(?i)\.(json|ya?ml|toml|lock|ini|cfg|conf)$|(^|/)(\.gitattributes|\.gitignore|\.editorconfig|Dockerfile|Makefile)$",
    )
    .is_match(path)
}

/// A step's weight, from the changes it covers (each a file's path and a hunk's lines): its kind, the lines of code it adds and removes,
/// imports, blank lines, lines only re-indented, config and tests aside, and a line that says why it sits where it does.
pub fn weigh(changes: &[(&str, &[String])], doc_only: bool) -> Weighed {
    if changes.is_empty() || doc_only {
        return Weighed {
            kind: Weight::Doc,
            weight: 0,
            why: "Its doc changed with no code behind it, so it comes after the code it frames.".into(),
        };
    }
    if changes.iter().all(|(p, _)| is_test(p)) {
        return Weighed {
            kind: Weight::Tests,
            weight: 0,
            why: "Tests: they check the steps before them, so they come last.".into(),
        };
    }
    let (mut add, mut del, mut space) = (0, 0, 0);
    for (path, lines) in changes {
        if is_test(path) || config(path) {
            continue;
        }
        // A line only re-indented, and the line it was, weigh nothing
        let same = respaced(lines);
        let quiet: HashSet<usize> = same.keys().chain(same.values()).copied().collect();
        for (k, l) in lines.iter().enumerate() {
            let sign = l.chars().next();
            if !matches!(sign, Some('+' | '-')) || glue(&l[1..]) {
                continue;
            }
            if quiet.contains(&k) {
                space += 1;
            } else if sign == Some('+') {
                add += 1;
            } else {
                del += 1;
            }
        }
    }
    if add == 0 && del == 0 {
        return Weighed {
            kind: Weight::Wiring,
            weight: 0,
            why: if space > 0 {
                "Whitespace alone, so it comes late.".into()
            } else {
                "Wiring: imports, exports and config alone, so it comes late.".into()
            },
        };
    }
    Weighed {
        kind: Weight::Core,
        weight: add + del,
        why: format!("Core: +{add} −{del} in {}.", ui::plural(changes.len(), "change")),
    }
}

/// The order of a walk: the core first, the step that changed most code first among it, then docs alone, wiring and tests; ties keep
/// their order (a stable sort).
pub fn by_weight(a: &Weighed, b: &Weighed) -> std::cmp::Ordering {
    a.kind.rank().cmp(&b.kind.rank()).then(b.weight.cmp(&a.weight))
}

// The steps (Wizard.tsx)

/// One stop of a walk through a change: the words for it, the node it is about, the changes to read, and the marks that review it.
#[derive(Clone)]
struct Step {
    title: String,
    text: String,
    at: Anchor,
    v: Option<Arc<DocView>>,
    node: Option<String>,
    items: Vec<Change>,
    keys: Vec<String>,
    /// Code the step names that the change leaves alone.
    place: Option<Place>,
    /// The chapter it reads under, when it's not its flow's: in a walk by weight, the core, docs alone, wiring or tests.
    group: Option<&'static str>,
}

/// The hunks a step's changes hold, each with its file's path.
fn hunks_of<'a>(r: &'a Review, items: &[Change]) -> Vec<(&'a str, &'a [String])> {
    items
        .iter()
        .filter_map(|c| {
            let f = &r.files[c.file];
            Some((f.path.as_str(), f.hunks.get(c.hunk?)?.lines.as_slice()))
        })
        .collect()
}

fn marks_of(u: &Units, items: &[Change]) -> Vec<String> {
    items.iter().filter_map(|c| u.mark(*c).cloned()).collect()
}

/// A tour's steps against the review: each one's node and changes, found by the node's label and the file's lines.
fn from_tour(t: &Tour, r: &Review, views: &[Arc<DocView>], u: &Units) -> Vec<Step> {
    t.steps
        .iter()
        .map(|s| {
            let v = s.at.doc.as_ref().and_then(|d| views.iter().find(|x| &x.doc.path == d)).cloned();
            let node = v
                .as_ref()
                .zip(s.at.node.as_ref())
                .and_then(|(v, n)| v.m.order.iter().find(|id| v.m.names.get(*id) == Some(n)).cloned());
            let items = match (&v, &node, &s.at.file) {
                (Some(v), Some(n), _) => changes_for(Scope::Node, r, u, Some(v), Some(n), None),
                (_, _, Some(file)) => {
                    let (a, b) = s.at.lines.unwrap_or((0, u32::MAX));
                    changes_for(Scope::File, r, u, None, None, Some(file))
                        .into_iter()
                        .filter(|c| {
                            c.hunk.and_then(|h| r.files[c.file].hunks.get(h)).is_none_or(|h| {
                                h.new <= b && (h.new + h.new_lines.max(1)).saturating_sub(1) >= a
                            })
                        })
                        .collect()
                }
                _ => vec![],
            };
            let keys = match (&v, &node) {
                (Some(v), Some(n)) => u.node.get(&format!("{}#{n}", v.doc.path)).cloned().unwrap_or_default(),
                _ => marks_of(u, &items),
            };
            let place = s.at.file.as_ref().filter(|_| items.is_empty()).map(|f| Place {
                path: f.clone(),
                line: s.at.lines.map(|l| l.0),
                symbol: s.at.symbol.clone(),
                text: String::new(),
            });
            Step {
                title: s.title.clone(),
                text: s.text.clone(),
                at: s.at.clone(),
                v,
                node,
                items,
                keys,
                place,
                group: None,
            }
        })
        .collect()
}

/// With no tour written: every node with something to review, and the code no node explains by file, walked by weight: the core first,
/// the step whose code changed most first among it, then nodes changed in their docs alone, wiring and tests; each step says why it
/// sits where it does. Ties keep the flows' order, as the root tree draws them.
fn auto_tour(d: &Derived) -> Vec<Step> {
    let (r, u) = (&*d.review, &*d.u);
    let rank: HashMap<&str, usize> = d.rows.iter().enumerate().map(|(i, x)| (x.path.as_str(), i)).collect();
    let mut views: Vec<&Arc<DocView>> = d.views.iter().collect();
    views.sort_by_key(|v| rank.get(v.doc.path.as_str()).copied().unwrap_or(usize::MAX));
    let mut out: Vec<(Step, Weighed)> = vec![];
    for v in views {
        for id in &v.m.order {
            let Some(keys) = u.node.get(&format!("{}#{id}", v.doc.path)) else {
                continue;
            };
            let label = v.m.name(id).to_string();
            let items = changes_for(Scope::Node, r, u, Some(v), Some(id), None);
            let w = weigh(&hunks_of(r, &items), items.is_empty());
            out.push((
                Step {
                    title: changes::short(&label),
                    text: w.why.clone(),
                    at: Anchor {
                        doc: Some(v.doc.path.clone()),
                        node: Some(label),
                        ..Default::default()
                    },
                    v: Some(v.clone()),
                    node: Some(id.clone()),
                    items,
                    keys: keys.clone(),
                    place: None,
                    group: Some(w.kind.group()),
                },
                w,
            ));
        }
    }
    // The code no node explains, a step a file, in the review's order
    let mut files: Vec<(String, Vec<Change>)> = vec![];
    for c in changes_for(Scope::Loose, r, u, None, None, None) {
        let path = &r.files[c.file].path;
        match files.iter_mut().find(|x| &x.0 == path) {
            Some(x) => x.1.push(c),
            None => files.push((path.clone(), vec![c])),
        }
    }
    for (path, items) in files {
        let w = weigh(&hunks_of(r, &items), false);
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        out.push((
            Step {
                title: format!("{name}: code no node explains"),
                text: format!(
                    "{} No tree doc names this code: decide whether a node should, or answer its flag in the review.",
                    w.why
                ),
                at: Anchor {
                    file: Some(path.clone()),
                    ..Default::default()
                },
                v: None,
                node: None,
                keys: marks_of(u, &items),
                items,
                place: None,
                group: Some(if w.kind == Weight::Doc { Weight::Wiring } else { w.kind }.group()),
            },
            w,
        ));
    }
    out.sort_by(|a, b| by_weight(&a.1, &b.1));
    out.into_iter().map(|x| x.0).collect()
}

const ASK: &str = "Write a review tour for this change with `treefy tour --write <tour.md>`, as the treefy skill says: one step per node or change worth reading, in flow order, each saying why it is there and what to check.";

/// The walk worked out for a review and its tour, made again only when either changes.
struct Walk {
    key: (String, usize, usize),
    d: Arc<Derived>,
    tour: Option<Arc<Tour>>,
    steps: Rc<Vec<Step>>,
}

pub struct WizardView {
    ws: Entity<Workspace>,
    focus: FocusHandle,
    /// A Review of its own, never drawn: it reads the change's trees and draws a node's card as the Review does
    reader: Entity<ReviewView>,
    pane: Entity<ChangesPane>,
    walk: Option<Walk>,
    /// What the pane was set to last: the entry, the step, and the walk it was of
    shown: Option<(String, usize, usize)>,
    /// Where each step of the list was drawn last, for the pill behind the open one
    rows: Rc<RefCell<Vec<Bounds<Pixels>>>>,
}

impl Focusable for WizardView {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl WizardView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |_, _, cx| cx.notify()).detach();
        let reader = cx.new(|cx| ReviewView::new(ws.clone(), cx));
        cx.observe(&reader, |_, _, cx| cx.notify()).detach();
        let me = cx.entity().downgrade();
        let pane = cx.new(|cx| {
            let mut p = ChangesPane::new(ws.clone(), cx);
            p.bare = true;
            p.lead = Some(Rc::new(move |window: &mut Window, cx: &mut App| {
                me.update(cx, |w, cx| w.step_card(window, cx))
                    .unwrap_or_else(|_| div().into_any_element())
            }));
            p
        });
        // A node chip pressed opens the node in the Review (Wizard.tsx#onNode)
        cx.subscribe(&pane, |this: &mut Self, _, e: &ChangesEvent, cx| {
            if let ChangesEvent::Node { doc, node } = e {
                this.open_node(doc.clone(), node.clone(), cx);
            }
        })
        .detach();
        WizardView {
            ws,
            focus: cx.focus_handle(),
            reader,
            pane,
            walk: None,
            shown: None,
            rows: Rc::default(),
        }
    }

    fn open_node(&mut self, doc: String, node: String, cx: &mut Context<Self>) {
        let entry = self.ws.read(cx).active();
        self.ws.update(cx, |w, cx| {
            w.go(
                Route {
                    view: View::Review,
                    mode: Mode::Split,
                    entry,
                    doc: Some(doc),
                    node: Some(node),
                    ..Default::default()
                },
                cx,
            )
        });
    }

    fn steps(&self) -> Rc<Vec<Step>> {
        self.walk.as_ref().map(|w| w.steps.clone()).unwrap_or_default()
    }

    /// The step open: the route's, kept within the walk.
    fn at(&self, cx: &App) -> usize {
        let n = self.steps().len();
        self.ws.read(cx).route.step.unwrap_or(0).min(n.saturating_sub(1))
    }

    fn seen_key(&self, cx: &App) -> Option<String> {
        let ws = self.ws.read(cx);
        Some(format!("treefy:seen:{}:{}", ws.name, ws.active()?))
    }

    /// The steps with nothing to mark that were read: kept as the web app keeps them, by project and change.
    fn seen(&self, cx: &App) -> HashSet<usize> {
        self.seen_key(cx)
            .and_then(|k| theme::prefs(cx).kept.get(&k).cloned())
            .and_then(|v| serde_json::from_value::<Vec<usize>>(v).ok())
            .map(|v| v.into_iter().collect())
            .unwrap_or_default()
    }

    fn see(&mut self, k: usize, cx: &mut Context<Self>) {
        let Some(key) = self.seen_key(cx) else { return };
        let mut seen: Vec<usize> = self.seen(cx).into_iter().collect();
        if !seen.contains(&k) {
            seen.push(k);
            seen.sort_unstable();
            theme::set(cx, move |s| {
                s.kept.insert(key, serde_json::json!(seen));
            });
        }
    }

    fn marks(&self, cx: &App) -> HashSet<String> {
        let ws = self.ws.read(cx);
        ws.active()
            .and_then(|e| ws.reviewed.get(&e))
            .map(|r| r.marks.iter().cloned().collect())
            .unwrap_or_default()
    }

    fn done_at(&self, k: usize, marks: &HashSet<String>, seen: &HashSet<usize>) -> bool {
        let steps = self.steps();
        let Some(s) = steps.get(k) else { return false };
        if s.keys.is_empty() {
            seen.contains(&k)
        } else {
            s.keys.iter().all(|x| marks.contains(x))
        }
    }

    fn to(&mut self, k: isize, cx: &mut Context<Self>) {
        let n = self.steps().len();
        if n == 0 {
            return;
        }
        let k = k.clamp(0, n as isize - 1) as usize;
        self.ws.update(cx, |w, cx| w.patch(|r| r.step = Some(k), cx));
    }

    fn next(&mut self, cx: &mut Context<Self>) {
        let i = self.at(cx);
        let steps = self.steps();
        if steps.get(i).is_some_and(|s| s.keys.is_empty()) {
            self.see(i, cx);
        }
        if i + 1 < steps.len() {
            self.to(i as isize + 1, cx);
        }
    }

    /// Marks the step reviewed, if it wasn't, and goes on.
    fn finish(&mut self, cx: &mut Context<Self>) {
        let i = self.at(cx);
        let steps = self.steps();
        let (Some(s), Some(w)) = (steps.get(i), self.walk.as_ref()) else { return };
        let marks = self.marks(cx);
        if !s.keys.is_empty() && !s.keys.iter().all(|x| marks.contains(x)) {
            let entry = self.ws.read(cx).active().unwrap_or_default();
            let kind = if s.v.is_some() { crate::sound::Kind::Tree } else { crate::sound::Kind::Code };
            changes::check(
                &self.ws,
                &entry,
                &w.d.u,
                &verdict::rev_of(&w.d.review),
                &s.keys,
                true,
                kind,
                &w.d.titles,
                cx,
            );
        }
        self.next(cx);
    }

    fn comment(&mut self, cx: &mut Context<Self>) {
        let i = self.at(cx);
        if let Some(s) = self.steps().get(i) {
            let at = s.at.clone();
            self.ws.update(cx, |w, cx| w.pin(at, cx));
        }
    }

    /// Asks the agent for a tour in the review session, as a note of its own (store.ts#askAgent).
    fn ask(&mut self, cx: &mut Context<Self>) {
        self.ws.update(cx, |w, cx| {
            let session = w.sessions.as_ref().and_then(|s| s.active.clone()).unwrap_or_else(session_id);
            let note = Note {
                id: note_id(),
                session,
                entry: w.route.entry.clone(),
                at: Anchor::default(),
                refs: None,
                text: ASK.into(),
                created: now_iso(),
                resolved: None,
                reply: None,
                kind: None,
                suggest: None,
            };
            w.session_open = true;
            put_note(w, note, cx, |w, r, cx| {
                if let Err(e) = r {
                    w.toast(format!("The ask wasn't saved: {e}"), cx);
                }
            });
        });
    }

    /// Where a step is, as a chapter: its group, its flow's title, or its file.
    fn chapter(s: &Step, d: &Derived) -> String {
        if let Some(g) = s.group {
            return g.into();
        }
        if let Some(doc) = &s.at.doc {
            return d.title(doc).to_string();
        }
        match &s.at.file {
            Some(f) => f.rsplit('/').next().unwrap_or(f).to_string(),
            None => "The whole change".into(),
        }
    }

    /// Each child of a step's card rises in, a beat after the one before (.wcard > *).
    fn rise(el: impl IntoElement + Styled + 'static, step: usize, k: usize) -> AnyElement {
        let delay = 40. * k.min(3) as f32;
        div()
            .relative()
            .child(el)
            .with_animation(
                ElementId::NamedInteger(format!("wrise{k}").into(), step as u64),
                Animation::new(Duration::from_millis(260 + delay as u64)),
                move |el, p| {
                    let x = ((p * (260. + delay) - delay) / 260.).clamp(0., 1.);
                    let e = 1. - (1. - x).powi(3);
                    el.opacity(e).top(u(8. * (1. - e)))
                },
            )
            .into_any_element()
    }

    /// The step open, leading the changes pane: where it is, its title and words, its node in its flow and its card (.wcard).
    fn step_card(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let t = theme::current(window, cx);
        let Some(w) = self.walk.as_ref() else {
            return div().into_any_element();
        };
        let (d, steps) = (w.d.clone(), w.steps.clone());
        let i = self.at(cx);
        let Some(s) = steps.get(i) else {
            return div().into_any_element();
        };
        let (marks, seen) = (self.marks(cx), self.seen(cx));
        let done = self.done_at(i, &marks, &seen);
        let n = steps.len();
        let me = cx.entity();
        let mut kids: Vec<AnyElement> = vec![];
        let (m1, m2) = (me.clone(), me.clone());
        kids.push(
            div()
                .flex()
                .flex_wrap()
                .items_center()
                .gap(u(8.))
                .text_size(u(MD))
                .text_color(t.fg3)
                .child(format!("Step {} of {n} · {}", i + 1, Self::chapter(s, &d)))
                .when(done, |e| {
                    e.child(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(4.))
                            .text_color(t.green)
                            .font_weight(FontWeight::MEDIUM)
                            .child(icon("check", 12., t.green))
                            .child("done"),
                    )
                })
                .child(
                    div()
                        .ml_auto()
                        .flex()
                        .gap(px(2.))
                        .child(
                            btn("wtop-prev", Kind::Icon)
                                .small()
                                .disabled(i == 0)
                                .tip("Previous step (←)")
                                .child(icon("arrow-left", 14., t.fg2))
                                .click(move |_, _, cx| m1.update(cx, |w, cx| w.to(i as isize - 1, cx))),
                        )
                        .child(
                            btn("wtop-next", Kind::Icon)
                                .small()
                                .disabled(i + 1 == n)
                                .tip("Next step (→)")
                                .child(icon("arrow", 14., t.fg2))
                                .click(move |_, _, cx| m2.update(cx, |w, cx| w.to(i as isize + 1, cx))),
                        ),
                )
                .into_any_element(),
        );
        kids.push(
            div()
                .text_size(u(XXL))
                .font_weight(FontWeight::SEMIBOLD)
                .line_height(gpui::relative(1.2))
                .child(s.title.clone())
                .into_any_element(),
        );
        if !s.text.is_empty() {
            kids.push(
                div()
                    .text_size(u(LG))
                    .child(md::prose(&ElementId::NamedInteger("wtext".into(), i as u64), &s.text, &t))
                    .into_any_element(),
            );
        }
        if let (Some(doc), None, Some(name)) = (&s.at.doc, &s.node, &s.at.node) {
            kids.push(
                div()
                    .px(u(12.))
                    .py(u(8.))
                    .rounded(u(RADIUS))
                    .bg(t.amber_soft)
                    .text_color(t.fg)
                    .text_size(u(MD))
                    .child(format!("This step names {name} in {doc}, which this change doesn't have."))
                    .into_any_element(),
            );
        }
        if let (Some(v), Some(id)) = (&s.v, &s.node) {
            kids.push(self.context(v, id, &d.u, &marks, &t, window, cx));
            let (v, id, has) = (v.clone(), id.clone(), !s.items.is_empty());
            if let Some(card) = self.reader.update(cx, |r, cx| r.node_card(&v, &id, has, &t, window, cx)) {
                // The card as the Review draws it, without its own margins
                kids.push(div().mx(u(-16.)).mt(u(-16.)).child(card).into_any_element());
            }
        }
        if let Some(p) = &s.place {
            let p = p.clone();
            kids.push(self.reader.update(cx, |r, cx| r.named_code(&p, &t, cx)));
        }
        let wide = theme::prefs(cx).centered;
        div()
            .w_full()
            .px(u(16.))
            .flex()
            .justify_center()
            .child(
                div()
                    .w_full()
                    .when(wide, |d| d.max_w(u(1040. - 26.)))
                    .pt(u(32. - 13.))
                    .pb(u(16.))
                    .flex()
                    .flex_col()
                    .gap(u(16.))
                    .children(kids.into_iter().enumerate().map(|(k, el)| Self::rise(div().child(el), i, k))),
            )
            .into_any_element()
    }

    /// The node in its flow: the nodes above it and its children, as the flow draws them; a press opens one in the Review.
    #[allow(clippy::too_many_arguments)]
    fn context(
        &self,
        v: &Arc<DocView>,
        id: &str,
        units: &Arc<Units>,
        marks: &HashSet<String>,
        t: &theme::Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let mut keep: HashSet<String> = tree::ancestors(id).into_iter().collect();
        keep.insert(id.to_string());
        let under = format!("{id}.");
        for x in &v.m.order {
            if x.strip_prefix(&under).is_some_and(|rest| !rest.contains('.')) {
                keep.insert(x.clone());
            }
        }
        let mut codes: HashMap<String, HashSet<(String, i64)>> = HashMap::new();
        for l in &v.links {
            codes.entry(l.node.clone()).or_default().insert((l.file.clone(), l.hunk));
        }
        let (doc, units, marks, changed) = (v.doc.path.clone(), units.clone(), marks.clone(), v.changed.clone());
        let decor = Rc::new(move |x: &str| Decor {
            state: state_of(units.node.get(&format!("{doc}#{x}")).map(|k| k.as_slice()), &marks),
            changed: changed.iter().any(|c| c == x),
            codes: codes.get(x).map_or(0, |s| s.len()),
            ..Default::default()
        });
        let keep_fn = |x: &str| keep.contains(x);
        let groups = tree::groups(&v.m.tree, &HashSet::new(), Some(&keep_fn));
        let mut ft = FlowTree::new(format!("wctx·{}", v.doc.path), groups);
        ft.sel = Some(id.to_string());
        ft.decor = Some(decor);
        ft.dense = true;
        let (me, doc) = (cx.entity(), v.doc.path.clone());
        ft.on_press = Some(Rc::new(move |n, _, cx| {
            let (doc, n) = (doc.clone(), n.to_string());
            me.update(cx, |w, cx| w.open_node(doc, n, cx))
        }));
        div()
            .border_1()
            .border_color(t.border)
            .rounded(u(RADIUS))
            .bg(t.surface)
            .overflow_hidden()
            .child(
                div()
                    .flex()
                    .items_baseline()
                    .gap(u(12.))
                    .px(u(12.))
                    .py(u(8.))
                    .border_b_1()
                    .border_color(t.border)
                    .bg(t.bg2)
                    .text_size(u(MD))
                    .font_weight(FontWeight::MEDIUM)
                    .child(v.doc.title.clone())
                    .child(
                        div()
                            .font_family(theme::MONO)
                            .text_size(u(SM))
                            .font_weight(FontWeight::NORMAL)
                            .text_color(t.fg3)
                            .child(v.doc.path.clone()),
                    ),
            )
            .child(div().py(u(4.)).child(ft.render(window, cx)))
            .into_any_element()
    }

    /// The steps down the side: the tour's title, whose it is, its intro or the offer to ask for one, the progress, then each step by
    /// chapter, a pill sliding behind the open one (.wside).
    fn side(&self, review: &Review, tour: Option<&Tour>, t: &theme::Theme, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let ws = self.ws.read(cx);
        let entry = ws
            .active()
            .and_then(|id| ws.project.as_ref()?.entries.iter().find(|e| e.id == id).cloned());
        let label = entry.as_ref().map_or_else(|| what(review), |e| e.label.clone());
        let glyph = match entry.as_ref().map(|e| &e.target) {
            Some(Target::Worktree { .. }) => "worktree",
            Some(Target::Commit { .. }) => "commit",
            _ => "branch",
        };
        let Some(w) = self.walk.as_ref() else {
            return div().into_any_element();
        };
        let steps = w.steps.clone();
        let (marks, seen) = (self.marks(cx), self.seen(cx));
        let i = self.at(cx);
        let done = (0..steps.len()).filter(|&k| self.done_at(k, &marks, &seen)).count();
        let me = cx.entity();
        let mut head = div()
            .px(u(20.))
            .pt(u(20.))
            .pb(u(16.))
            .flex()
            .flex_col()
            .gap(u(12.))
            .border_b_1()
            .border_color(t.border)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .text_size(u(SM))
                    .text_color(t.purple)
                    .font_weight(FontWeight::MEDIUM)
                    .child(icon("wand", 14., t.purple))
                    .child(if tour.is_some() {
                        "A tour from your agent"
                    } else {
                        "A walk through the changed nodes"
                    }),
            )
            .child(
                div()
                    .text_size(u(XL))
                    .font_weight(FontWeight::SEMIBOLD)
                    .line_height(gpui::relative(1.25))
                    .child(tour.map_or_else(|| label.clone(), |t| t.title.clone())),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .min_w_0()
                    .text_size(u(SM))
                    .text_color(t.fg2)
                    .child(icon(glyph, 13., t.fg2))
                    .child(div().font_family(theme::MONO).truncate().child(label)),
            );
        if let Some(intro) = tour.and_then(|t| t.intro.as_ref()) {
            head = head.child(
                div()
                    .text_size(u(MD))
                    .child(md::prose(&ElementId::Name("wintro".into()), intro, t)),
            );
        }
        if tour.is_none() {
            let m = me.clone();
            head = head.child(
                div()
                    .p(u(12.))
                    .flex()
                    .flex_col()
                    .items_start()
                    .gap(u(8.))
                    .rounded(u(RADIUS))
                    .border_1()
                    .border_dashed()
                    .border_color(t.border2)
                    .bg(t.surface)
                    .text_size(u(MD))
                    .text_color(t.fg2)
                    .line_height(gpui::relative(1.5))
                    .child(
                        "No agent wrote a tour for this change yet, so this one walks every node with something to review by \
                         weight: the core first, the most changed first, then docs alone, wiring and tests.",
                    )
                    .child(
                        btn("wask", Kind::Plain)
                            .small()
                            .child(icon("message", 13., t.fg2))
                            .child("Ask for a tour")
                            .click(move |_, _, cx| m.update(cx, |w, cx| w.ask(cx))),
                    ),
            );
        }
        head = head.child(
            div()
                .flex()
                .items_center()
                .gap(u(12.))
                .text_size(u(MD))
                .text_color(t.fg2)
                .child(tree::ring(if steps.is_empty() { 0. } else { done as f32 / steps.len() as f32 }, 18., t))
                .child(format!("{done}/{} steps done", steps.len())),
        );
        // The rows: a chapter's head where it changes, then each step
        let mut rows: Vec<AnyElement> = vec![];
        let mut items: Vec<usize> = vec![];
        let mut last = String::new();
        for (k, s) in steps.iter().enumerate() {
            let ch = Self::chapter(s, &w.d);
            if ch != last {
                rows.push(
                    div()
                        .px(u(12.))
                        .pt(u(if rows.is_empty() { 4. } else { 12. }))
                        .pb(u(4.))
                        .text_size(u(SM))
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(t.fg3)
                        .truncate()
                        .child(ch.clone())
                        .into_any_element(),
                );
                last = ch;
            }
            items.push(rows.len());
            let (on, ok) = (k == i, self.done_at(k, &marks, &seen));
            let m = me.clone();
            let (fg, fg2, surface) = (t.fg, t.fg2, t.surface);
            let num = div()
                .size(u(24.))
                .flex_none()
                .rounded_full()
                .flex()
                .items_center()
                .justify_center()
                .border_1()
                .text_size(u(SM))
                .font_weight(FontWeight::SEMIBOLD)
                .map(|e| match (ok, on) {
                    (true, _) => e.bg(t.green_fill).border_color(t.green_fill).child(icon("check", 11., gpui::white())),
                    (false, true) => e.bg(t.fg).border_color(t.fg).text_color(t.bg).child((k + 1).to_string()),
                    _ => e.bg(t.surface).border_color(t.border2).text_color(t.fg2).child((k + 1).to_string()),
                });
            rows.push(
                btn(ElementId::NamedInteger("wi".into(), k as u64), Kind::Row)
                    .with(move |d| {
                        d.w_full()
                            .flex()
                            .items_start()
                            .gap(u(12.))
                            .px(u(12.))
                            .py(u(8.))
                            .rounded(u(RADIUS))
                            .text_size(u(BASE))
                            .text_color(if on { fg } else { fg2 })
                            .when(on, |d| d.bg(theme::fade(surface, 0.)))
                    })
                    .child(num)
                    .child(div().flex_1().min_w_0().pt(px(2.)).line_height(gpui::relative(1.35)).child(s.title.clone()))
                    .click(move |_, _, cx| m.update(cx, |w, cx| w.to(k as isize, cx)))
                    .into_any_element(),
            );
        }
        let cell = self.rows.clone();
        let drawn = items.get(i).and_then(|&r| self.rows.borrow().get(r).copied());
        let top0 = self.rows.borrow().first().map(|b| b.origin.y);
        let pill = drawn.zip(top0).map(|(b, y0)| {
            let (top, h, w) = (b.origin.y - y0 + u(8.), b.size.height, b.size.width);
            div()
                .absolute()
                .left(u(8.))
                .rounded(u(RADIUS))
                .bg(t.surface)
                .border_1()
                .border_color(t.border)
                .shadow(vec![gpui::BoxShadow {
                    color: t.shadow2,
                    offset: gpui::point(px(0.), u(2.)),
                    blur_radius: u(6.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .with_spring(
                    "wpill",
                    SpringAnimation::new(GLIDE).to(AnimationPhase(1.)),
                    move |el, _| el.top(top).h(h).w(w),
                )
        });
        let _ = window;
        div()
            .id("wside")
            .w(u(if window.viewport_size().width < u(1180.) { 280. } else { 336. }))
            .flex_none()
            .h_full()
            .border_r_1()
            .border_color(t.border)
            .bg(t.bg2)
            .overflow_y_scroll()
            .child(head)
            .child(
                div()
                    .relative()
                    .p(u(8.))
                    .flex()
                    .flex_col()
                    .gap(px(2.))
                    .on_children_prepainted(move |bounds, window, _| {
                        // The pill follows the rows as drawn: a change of their places draws again
                        let rows: Vec<_> = bounds.into_iter().skip(1).collect();
                        if *cell.borrow() != rows {
                            *cell.borrow_mut() = rows;
                            window.refresh();
                        }
                    })
                    .child(pill.map_or_else(|| div().into_any_element(), |p| p.into_any_element()))
                    .children(rows),
            )
            .into_any_element()
    }

    /// The buttons under the step, kept in view: Back, Note, Skip, and the one that marks it reviewed and goes on (.wnav).
    fn nav(&self, t: &theme::Theme, cx: &mut Context<Self>) -> AnyElement {
        let steps = self.steps();
        let i = self.at(cx);
        let Some(s) = steps.get(i) else {
            return div().into_any_element();
        };
        let (marks, seen) = (self.marks(cx), self.seen(cx));
        let done = self.done_at(i, &marks, &seen);
        let last = i + 1 == steps.len();
        let me = cx.entity();
        let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me.clone());
        let word = match (s.keys.is_empty(), done) {
            (true, _) => "Read",
            (false, true) => "Reviewed",
            (false, false) => "Mark reviewed",
        };
        div()
            .flex_none()
            .flex()
            .items_center()
            .gap(u(8.))
            .pl(u(32.))
            .pr(u(96.))
            .py(u(12.))
            .border_t_1()
            .border_color(t.border)
            .bg(theme::fade(t.bg, 0.92))
            .child(
                btn("wback", Kind::Plain)
                    .disabled(i == 0)
                    .child(icon("arrow-left", 15., t.fg2))
                    .child("Back")
                    .click(move |_, _, cx| m1.update(cx, |w, cx| w.to(i as isize - 1, cx))),
            )
            .child(
                btn("wnote", Kind::Ghost)
                    .tip("Add this step to the review session (c)")
                    .child(icon("message", 15., t.fg2))
                    .child("Note")
                    .click(move |_, _, cx| m2.update(cx, |w, cx| w.comment(cx))),
            )
            .child(div().flex_1())
            .when(!last, |d| {
                d.child(
                    btn("wskip", Kind::Ghost)
                        .tip("Next step (→)")
                        .child("Skip")
                        .click(move |_, _, cx| m3.update(cx, |w, cx| w.next(cx))),
                )
            })
            .child(
                btn("wfinish", Kind::Primary)
                    .tip("Mark it reviewed and go on (x)")
                    .child(icon("check", 14., t.bg))
                    .child(if last { word.to_string() } else { format!("{word}, next") })
                    .when(!last, |b| b.child(icon("arrow", 14., t.bg)))
                    .click(move |_, _, cx| m4.update(cx, |w, cx| w.finish(cx))),
            )
            .into_any_element()
    }

    /// Works the walk out again when the review, its trees or its tour changed; sets the pane to the step open.
    fn sync(&mut self, id: &str, d: Arc<Derived>, tour: Option<Arc<Tour>>, cx: &mut Context<Self>) {
        let key = (
            id.to_string(),
            Arc::as_ptr(&d) as usize,
            tour.as_ref().map_or(0, |t| Arc::as_ptr(t) as usize),
        );
        if self.walk.as_ref().is_none_or(|w| w.key != key) {
            let steps = match &tour {
                Some(t) => from_tour(t, &d.review, &d.views, &d.u),
                None => auto_tour(&d),
            };
            let names = Names {
                names: d.views.iter().map(|v| (v.doc.path.clone(), v.m.names.clone())).collect(),
                removed: d
                    .views
                    .iter()
                    .flat_map(|v| {
                        v.m.by_id
                            .iter()
                            .filter(|(_, n)| n.diff == Some(tree::Diff::Del))
                            .map(|(id, _)| format!("{}#{id}", v.doc.path))
                    })
                    .collect(),
                titles: d.titles.clone(),
                cur: None,
            };
            let u = d.u.clone();
            self.pane.update(cx, |p, cx| {
                p.set_units(u, cx);
                p.set_names(names, cx);
            });
            self.walk = Some(Walk {
                key,
                d,
                tour,
                steps: Rc::new(steps),
            });
            self.shown = None;
        }
        let i = self.at(cx);
        let walk = self.walk.as_ref().map_or(0, |w| Rc::as_ptr(&w.steps) as usize);
        let shown = (id.to_string(), i, walk);
        if self.shown.as_ref() != Some(&shown) {
            self.shown = Some(shown);
            let steps = self.steps();
            let s = steps.get(i);
            let items = s.map(|s| s.items.clone()).unwrap_or_default();
            let names_cur = s.and_then(|s| s.v.as_ref().map(|v| v.doc.path.clone()));
            let title = format!("{}·{i}", s.map_or("", |s| s.title.as_str()));
            let entry = id.to_string();
            self.pane.update(cx, |p, cx| {
                if p.names.cur != names_cur {
                    let mut n = (*p.names).clone();
                    n.cur = names_cur;
                    p.set_names(n, cx);
                }
                p.set(entry, items, title, cx);
            });
        }
    }
}

impl Render for WizardView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        // The keys are the Wizard's while nothing below the window's own focus holds them
        if !self.focus.contains_focused(window, cx) && window.focused(cx).is_none_or(|f| f.contains(&self.focus, window)) {
            window.focus(&self.focus, cx);
        }
        let base = div()
            .size_full()
            .flex()
            .key_context("Wizard")
            .track_focus(&self.focus)
            .on_action(cx.listener(|this, _: &Next, _, cx| this.next(cx)))
            .on_action(cx.listener(|this, _: &Prev, _, cx| {
                let i = this.at(cx) as isize;
                this.to(i - 1, cx)
            }))
            .on_action(cx.listener(|this, _: &Finish, _, cx| this.finish(cx)))
            .on_action(cx.listener(|this, _: &Comment, _, cx| this.comment(cx)));
        if self.ws.read(cx).project.is_none() {
            return base.child(loading("Reading the tour…", &t));
        }
        let Some(id) = self.ws.read(cx).active() else {
            return base.child(empty(
                "wand",
                "Nothing to walk through",
                Some(div().child("This repo has no branch, worktree or commit to review yet.").into_any_element()),
                &t,
            ));
        };
        if self.ws.read(cx).route.entry.is_none() {
            let e = id.clone();
            self.ws.update(cx, |w, cx| w.fill(|r| r.entry = Some(e), cx));
        }
        self.ws.update(cx, |w, cx| {
            w.load_review(&id, cx);
            w.load_tour(&id, false, cx);
        });
        let (review, err, tour) = {
            let ws = self.ws.read(cx);
            (ws.reviews.get(&id).cloned(), ws.errors.get(&id).cloned(), ws.tours.get(&id).cloned())
        };
        let Some(review) = review else {
            return base.child(match err {
                Some(e) => empty("alert", "This change can't be read", Some(div().child(e).into_any_element()), &t),
                None => loading("Reading the tour…", &t),
            });
        };
        let Some(tour) = tour else {
            return base.child(loading("Reading the tour…", &t));
        };
        self.reader.update(cx, |r, cx| r.ensure(&id, &review, cx));
        let Some(d) = self
            .reader
            .read(cx)
            .derived()
            .filter(|d| d.key == id && Arc::ptr_eq(&d.review, &review))
        else {
            return base.child(loading("Reading the tour…", &t));
        };
        self.sync(&id, d, tour.clone(), cx);
        if self.steps().is_empty() {
            return base.child(self.side(&review, tour.as_deref(), &t, window, cx)).child(empty(
                "check",
                "Nothing to walk through",
                Some(div().child("This change has no node and no code to review.").into_any_element()),
                &t,
            ));
        }
        base.child(self.side(&review, tour.as_deref(), &t, window, cx)).child(
            div()
                .flex_1()
                .min_w_0()
                .h_full()
                .flex()
                .flex_col()
                .child(div().flex_1().min_h_0().flex().child(self.pane.clone()))
                .child(self.nav(&t, cx)),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c<'a>(path: &'a str, lines: &'a [String]) -> (&'a str, &'a [String]) {
        (path, lines)
    }
    fn l(x: &[&str]) -> Vec<String> {
        x.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn core_the_lines_it_adds_and_removes_imports_and_blank_lines_aside() {
        let a = l(&["+import { a } from './a'", "+", "+  if (busy) retry()", "-  send()", " keep"]);
        assert_eq!(
            weigh(&[c("src/pay.ts", &a)], false),
            Weighed {
                kind: Weight::Core,
                weight: 2,
                why: "Core: +1 −1 in 1 change.".into()
            }
        );
    }

    #[test]
    fn wiring_tests_and_docs_alone() {
        let a = l(&["+export { pay } from './pay'", "-import x from 'y'"]);
        assert_eq!(weigh(&[c("src/index.ts", &a)], false).kind, Weight::Wiring);
        let (p, x) = (l(&["+  \"a\": 1"]), l(&["+import { b } from './b'"]));
        assert_eq!(weigh(&[c("package.json", &p), c("src/x.ts", &x)], false).kind, Weight::Wiring);
        let (t1, t2) = (l(&["+expect(1)"]), l(&["+x"]));
        assert_eq!(weigh(&[c("test/pay.test.ts", &t1), c("src/pay.spec.ts", &t2)], false).kind, Weight::Tests);
        assert_eq!(weigh(&[], true).kind, Weight::Doc);
        // Lines only re-indented weigh nothing: whitespace alone comes late, as wiring does
        let s = l(&["-  send()", "+    send()"]);
        assert_eq!(
            weigh(&[c("src/mail.ts", &s)], false),
            Weighed {
                kind: Weight::Wiring,
                weight: 0,
                why: "Whitespace alone, so it comes late.".into()
            }
        );
    }

    #[test]
    fn by_weight_the_core_by_most_code_first_then_docs_wiring_tests_ties_keep_their_order() {
        let x = l(&["+x"]);
        let big = l(&["+x", "+y", "-z"]);
        let small2 = l(&["-x"]);
        let mut steps = vec![
            ("tests", weigh(&[c("a.test.ts", &x)], false)),
            ("small", weigh(&[c("a.ts", &x)], false)),
            ("wiring", weigh(&[c("a.json", &x)], false)),
            ("big", weigh(&[c("b.ts", &big)], false)),
            ("doc", weigh(&[], true)),
            ("small2", weigh(&[c("c.ts", &small2)], false)),
        ];
        steps.sort_by(|a, b| by_weight(&a.1, &b.1));
        assert_eq!(
            steps.iter().map(|s| s.0).collect::<Vec<_>>(),
            ["big", "small", "small2", "doc", "wiring", "tests"]
        );
    }
}

//! The Review view, as the web app's (apps/local/app/ui/Review.tsx#ReviewView, #Workspace): the change, its progress, and three ways to
//! read it. Its header: the entry, base → head, the counts, the turn and the verdict, the progress, the Flows / Map / Flags switch; a
//! stacked branch's stack over it. Flows: four panels, the flow driving the changes (rootpane.rs, flowpane.rs, the ChangesPane,
//! filespane.rs); the Map (map.rs); the Flags and the PR body (flags.rs). Trees come parsed from the server (POST /api/parse), so
//! they're read as the core reads them; what the web app derives from them is ported in derive.rs, tested against the web's own.

mod body;
mod commits;
pub mod derive;
pub mod filespane;
mod flags;
pub mod flowpane;
mod map;
pub mod md;
mod rootpane;
mod rounds;
mod stack;
pub mod verdict;

use crate::api::of;
use crate::store::{Mode, Route, View, Workspace, now_iso};
use crate::theme::{self, BASE, GLIDE, LG, MD, RADIUS, RADIUS_S, SM, Theme, u};
use crate::types::{Anchor, Commit, DocChange, Interdiff, Marked, Review, ReviewChange, Target};
use crate::ui::{self, Kind, btn, icon};
use crate::views::changes::{Change, ChangesEvent, ChangesPane, Names};
use crate::views::tree::{self, OutlineRow, State, Tree};
use derive::{DocView, Scope, Stats, Units, changes_for, count, state_of};
use gpui::{
    AnimationExt, AnyElement, App, AppContext, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, InteractiveElement,
    IntoElement, KeyBinding, ParentElement, Render, ScrollHandle, SharedString, SpringAnimation, StatefulInteractiveElement, Styled,
    Window, actions, div, prelude::FluentBuilder, px,
};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

actions!(
    review,
    [
        ModeSplit,
        ModeMap,
        ModeFlags,
        NextFlag,
        PickCommits,
        Approve,
        AskChanges,
        NextNode,
        PrevNode,
        NextChange,
        PrevChange,
        Check,
        OpenSection,
        Comment,
        NextFlow,
        PrevFlow,
        Unpick,
        StackUp,
        StackDown,
        FlipSide,
        FlipSpace
    ]
);

/// The Review's keys, as the web app's (Review.tsx's listeners): in the Review, never while typing.
pub fn bind_keys(cx: &mut App) {
    let c = Some("Review && !TextInput");
    cx.bind_keys([
        KeyBinding::new("s", ModeSplit, c),
        KeyBinding::new("m", ModeMap, c),
        KeyBinding::new("f", ModeFlags, c),
        KeyBinding::new("u", NextFlag, c),
        KeyBinding::new("shift-c", PickCommits, c),
        KeyBinding::new("r a", Approve, c),
        KeyBinding::new("r n", AskChanges, c),
        KeyBinding::new("j", NextNode, c),
        KeyBinding::new("k", PrevNode, c),
        KeyBinding::new("n", NextChange, c),
        KeyBinding::new("p", PrevChange, c),
        KeyBinding::new("x", Check, c),
        KeyBinding::new("o", OpenSection, c),
        KeyBinding::new("c", Comment, c),
        KeyBinding::new("]", NextFlow, c),
        KeyBinding::new("[", PrevFlow, c),
        KeyBinding::new("escape", Unpick, c),
        KeyBinding::new("shift-j", StackUp, c),
        KeyBinding::new("shift-k", StackDown, c),
        KeyBinding::new("v", FlipSide, c),
        KeyBinding::new("w", FlipSpace, c),
    ]);
}

/// The place the code no node explains is listed, as if it were a doc.
pub const LOOSE: &str = "∅";

/// A node's name short enough for a chip or a title: a root's sentence is cut at its colon, anything else at 60 characters.
pub fn short(name: &str) -> String {
    if name.chars().count() <= 60 {
        return name.to_string();
    }
    match name.find(": ") {
        Some(i) if i > 0 && name[..i].chars().count() <= 60 => name[..i].to_string(),
        _ => format!("{}…", name.chars().take(57).collect::<String>().trim_end()),
    }
}

/// A review, as the panes read it: each tree doc's view, what there is to review as marks, the root tree's rows with each doc's marks
/// and those under it, each doc's title, and the docs with something to review in the root tree's order.
pub struct Derived {
    pub key: String,
    pub review: Arc<Review>,
    pub views: Vec<Arc<DocView>>,
    pub u: Arc<Units>,
    pub st: Stats,
    pub rows: Vec<OutlineRow>,
    pub sub: HashMap<String, Vec<String>>,
    pub titles: HashMap<String, String>,
    pub order: Vec<String>,
}

impl Derived {
    pub fn view(&self, path: &str) -> Option<&Arc<DocView>> {
        self.views.iter().find(|v| v.doc.path == path)
    }
    pub fn title<'a>(&'a self, path: &'a str) -> &'a str {
        self.titles.get(path).map_or(path, String::as_str)
    }
    /// A change's file and hunk.
    pub fn hunk(&self, c: Change) -> (&crate::types::FileChange, Option<&crate::types::Hunk>) {
        let f = &self.review.files[c.file];
        (f, c.hunk.and_then(|h| f.hunks.get(h)))
    }
}

/// Every tree doc as the root tree attaches them, then the ones only the review has (Review.tsx#docRows).
fn doc_rows(cat: &crate::types::Catalog, r: &Review) -> Vec<OutlineRow> {
    let mut rows = tree::outline(cat);
    let have: HashSet<String> = rows.iter().map(|x| x.path.clone()).collect();
    for d in &r.docs {
        if !have.contains(&d.path) {
            rows.push(OutlineRow {
                path: d.path.clone(),
                title: d.title.clone(),
                rails: String::new(),
                depth: 0,
                loose: false,
            });
        }
    }
    rows
}

/// Each doc's marks with those of the docs it attaches under it, so a tree is reviewed when everything below it is (Review.tsx#subtree).
fn subtree(rows: &[OutlineRow], u: &Units) -> HashMap<String, Vec<String>> {
    let mut out = HashMap::new();
    for (i, row) in rows.iter().enumerate() {
        let mut keys: Vec<String> = u.doc.get(&row.path).cloned().unwrap_or_default();
        let mut seen: HashSet<String> = keys.iter().cloned().collect();
        for r in rows[i + 1..].iter().take_while(|r| r.depth > row.depth) {
            for k in u.doc.get(&r.path).into_iter().flatten() {
                if seen.insert(k.clone()) {
                    keys.push(k.clone());
                }
            }
        }
        out.insert(row.path.clone(), keys);
    }
    out
}

/// A review's views and marks, its trees parsed (on the background executor).
fn derive(key: String, review: Arc<Review>, cat: &crate::types::Catalog, parsed: &HashMap<String, Arc<Tree>>) -> Derived {
    let views: Vec<Arc<DocView>> = review
        .docs
        .iter()
        .map(|d| {
            Arc::new(derive::doc_view(
                &review,
                d.clone(),
                parsed.get(&d.tree).cloned().unwrap_or_default(),
            ))
        })
        .collect();
    let u = derive::units(&review, &views);
    let rows = doc_rows(cat, &review);
    let sub = subtree(&rows, &u);
    let mut titles: HashMap<String, String> = cat.flows.iter().map(|f| (f.path.clone(), f.title.clone())).collect();
    titles.extend(review.docs.iter().map(|d| (d.path.clone(), d.title.clone())));
    titles.insert(LOOSE.into(), "Code no node explains".into());
    let order = rows
        .iter()
        .map(|x| x.path.clone())
        .filter(|x| u.doc.get(x).is_some_and(|k| !k.is_empty()))
        .collect();
    Derived {
        st: derive::stats(&review),
        key,
        review,
        views,
        u: Arc::new(u),
        rows,
        sub,
        titles,
        order,
    }
}

/// What was picked last, for x and c: a node, or a change.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Pick {
    Node,
    Change,
}

/// A doc the change leaves alone, opened from the root tree: its tree from the catalog, its sections once its text is read.
struct Other {
    path: String,
    view: Option<Arc<DocView>>,
}

pub struct ReviewView {
    pub ws: Entity<Workspace>,
    pub changes: Entity<ChangesPane>,
    focus: FocusHandle,
    d: Option<Arc<Derived>>,
    deriving: Option<(String, usize)>,
    parsed: HashMap<String, Arc<Tree>>,
    other: Option<Other>,
    // The panels' own state (Review.tsx#Panels)
    show_root: bool,
    show_files: bool,
    wide: bool,
    picked: Option<String>,
    flow_fr: f32,
    closed: HashSet<String>,
    opened: HashSet<String>,
    opened_for: Option<String>,
    last_pick: Pick,
    seen_change: Option<(String, Option<usize>)>,
    grew: Option<(String, u64)>,
    folds: u64,
    dragging: bool,
    /// The panes' places as drawn last: the flow's left edge and the changes' right one, for the splitter.
    edges: (f32, f32),
    set_last: Option<(String, Vec<Change>, String)>,
    /// The review and doc the changes pane last had its names and marks for
    names_for: Option<(String, Option<String>)>,
    scrolled_to: Option<Change>,
    quiet_pick: bool,
    // The header
    picker: bool,
    picks: HashMap<String, (String, Vec<Commit>)>,
    anchor: Option<usize>,
    pair: Option<(String, String)>,
    first: Option<String>,
    interdiff: Option<Result<Interdiff, String>>,
    looked: Option<(String, String, String)>,
    // Flags
    answers: HashMap<String, Entity<crate::input::TextInput>>,
    last_flag: String,
    flash: Option<(String, u64)>,
    // Scrolls
    flow_scroll: ScrollHandle,
    root_scroll: ScrollHandle,
    map_scroll: ScrollHandle,
    flags_scroll: ScrollHandle,
    files_scroll: ScrollHandle,
    node_scroll: ScrollHandle,
    /// The node to bring into view once drawn.
    reveal: Option<String>,
    named: HashMap<String, Option<NamedText>>,
    files_open: HashSet<String>,
    files_grew: Option<(String, u64)>,
    prs_asked: bool,
    driving: bool,
}

/// A file a node names, as read at the change's head, and where its symbol is.
#[derive(Clone)]
struct NamedText {
    lines: Arc<Vec<String>>,
    range: Option<(usize, usize)>,
    colors: Option<Arc<Vec<crate::highlight::Spans>>>,
}

impl Focusable for ReviewView {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl ReviewView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |this: &mut Self, ws, cx| {
            // Leaving the Review: when you looked at its change is now
            if ws.read(cx).route.view != View::Review {
                this.look(None, cx);
            }
            cx.notify()
        })
        .detach();
        let changes = cx.new(|cx| ChangesPane::new(ws.clone(), cx));
        // A node chip pressed opens its node; nothing left in the list after a check goes on to the next node (Review.tsx#onNode)
        cx.subscribe(&changes, |this: &mut Self, _, e: &ChangesEvent, cx| match e {
            ChangesEvent::Node { doc, node } => {
                if this.ctx(cx).is_some_and(|c| c.path.as_ref() == Some(doc)) {
                    this.press_node(node.clone(), cx);
                } else {
                    let (doc, node) = (doc.clone(), node.clone());
                    this.picked = None;
                    this.reveal = Some(node.clone());
                    this.ws.update(cx, |w, cx| {
                        w.patch(
                            |r| {
                                r.doc = Some(doc);
                                r.node = Some(node);
                                r.file = None;
                                r.hunk = None;
                            },
                            cx,
                        )
                    });
                }
            }
            ChangesEvent::Done => {
                if let Some(c) = this.ctx(cx).filter(|c| c.scope == Scope::Node) {
                    this.advance_from(c.sel_node.as_deref(), cx);
                }
            }
        })
        .detach();
        let s = theme::prefs(cx);
        let show_root = s.kept.get("treefy:root").and_then(|v| v.as_bool()).unwrap_or(true);
        let flow_fr = s.kept.get("treefy:flow-fr").and_then(|v| v.as_f64()).unwrap_or(0.85) as f32;
        let show_files = s.files;
        ReviewView {
            ws,
            changes,
            focus: cx.focus_handle(),
            d: None,
            deriving: None,
            parsed: HashMap::new(),
            other: None,
            show_root,
            show_files,
            wide: false,
            picked: None,
            flow_fr,
            closed: HashSet::new(),
            opened: HashSet::new(),
            opened_for: None,
            last_pick: Pick::Node,
            seen_change: None,
            grew: None,
            folds: 0,
            dragging: false,
            edges: (0., 0.),
            set_last: None,
            names_for: None,
            scrolled_to: None,
            quiet_pick: false,
            picker: false,
            picks: HashMap::new(),
            anchor: None,
            pair: None,
            first: None,
            interdiff: None,
            looked: None,
            answers: HashMap::new(),
            last_flag: String::new(),
            flash: None,
            flow_scroll: ScrollHandle::new(),
            root_scroll: ScrollHandle::new(),
            map_scroll: ScrollHandle::new(),
            flags_scroll: ScrollHandle::new(),
            files_scroll: ScrollHandle::new(),
            node_scroll: ScrollHandle::new(),
            reveal: None,
            named: HashMap::new(),
            files_open: HashSet::new(),
            files_grew: None,
            prs_asked: false,
            driving: false,
        }
    }

    /// Keeps a value the web app keeps in the browser (treefy:root, treefy:flow-fr, treefy:help:<id>) in the settings.
    fn keep(key: &str, v: serde_json::Value, cx: &mut App) {
        let key = key.to_string();
        theme::set(cx, move |s| {
            s.kept.insert(key, v);
        });
    }

    /// The entry shown, the commits of it picked, and the reviews of both: the branch's for its verdict, turn and marks.
    fn ids(&self, cx: &App) -> (Option<String>, Option<String>) {
        let ws = self.ws.read(cx);
        let id = ws.active();
        let view = match &ws.route.commits {
            Some(c) => Some(format!("commit:{c}")),
            None => id.clone(),
        };
        (id, view)
    }

    /// The review's trees and marks as derived last, for the Wizard, which reads them through a Review of its own.
    pub(crate) fn derived(&self) -> Option<Arc<Derived>> {
        self.d.clone()
    }

    /// Starts reading a review's trees and marks when the one drawn isn't it.
    pub(crate) fn ensure(&mut self, key: &str, review: &Arc<Review>, cx: &mut Context<Self>) {
        let ptr = Arc::as_ptr(review) as usize;
        if self.d.as_ref().is_some_and(|d| d.key == key && Arc::ptr_eq(&d.review, review))
            || self.deriving.as_ref().is_some_and(|x| x.0 == key && x.1 == ptr)
        {
            return;
        }
        let ws = self.ws.read(cx);
        let (server, name) = (ws.server.clone(), ws.name.clone());
        let Some(project) = ws.project.clone() else { return };
        self.deriving = Some((key.to_string(), ptr));
        let mut missing: Vec<String> = vec![];
        for d in &review.docs {
            if !self.parsed.contains_key(&d.tree) && !missing.contains(&d.tree) {
                missing.push(d.tree.clone());
            }
        }
        let mut parsed = self.parsed.clone();
        let (key, review) = (key.to_string(), review.clone());
        let job = cx.background_spawn(async move {
            if !missing.is_empty() {
                #[derive(serde::Deserialize)]
                struct Out {
                    trees: Vec<Tree>,
                }
                let out: Out = server.post(&format!("/api/parse?{}", of(&name)), &serde_json::json!({ "trees": missing }))?;
                for (t, p) in missing.into_iter().zip(out.trees) {
                    parsed.insert(t, Arc::new(p));
                }
            }
            Ok::<_, String>((derive(key, review, &project.catalog, &parsed), parsed))
        });
        cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                this.deriving = None;
                match r {
                    Ok((d, mut parsed)) => {
                        if parsed.len() > 2000 {
                            parsed.clear();
                        }
                        this.parsed = parsed;
                        this.d = Some(Arc::new(d));
                    }
                    Err(e) => this.ws.update(cx, |w, cx| w.toast(format!("The trees weren't read: {e}"), cx)),
                }
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// The doc opened that the change leaves alone: its tree parsed at once, its sections once its text is read.
    fn ensure_other(&mut self, path: &str, cx: &mut Context<Self>) {
        if self.other.as_ref().is_some_and(|o| o.path == path) {
            return;
        }
        self.other = Some(Other {
            path: path.to_string(),
            view: None,
        });
        let ws = self.ws.read(cx);
        let Some(flow) = ws
            .project
            .as_ref()
            .and_then(|p| p.catalog.flows.iter().find(|f| f.path == path))
            .cloned()
        else {
            return;
        };
        let (server, name) = (ws.server.clone(), ws.name.clone());
        let review = self.d.as_ref().map(|d| d.review.clone());
        let p = path.to_string();
        let job = cx.background_spawn(async move {
            #[derive(serde::Deserialize)]
            struct Doc {
                tree: String,
                sections: Vec<crate::types::SectionChange>,
                parsed: Tree,
            }
            #[derive(serde::Deserialize)]
            struct Out {
                trees: Vec<Tree>,
                docs: Vec<Option<Doc>>,
            }
            let text = server.text(&format!("/api/file?{}&path={}", of(&name), crate::api::enc(&flow.path)))?;
            let out: Out = server.post(
                &format!("/api/parse?{}", of(&name)),
                &serde_json::json!({ "trees": [flow.tree], "docs": text.into_iter().collect::<Vec<_>>() }),
            )?;
            let (tree, sections, parsed) = match out.docs.into_iter().next().flatten() {
                Some(d) => (d.tree, d.sections, d.parsed),
                None => (flow.tree.clone(), vec![], out.trees.into_iter().next().unwrap_or_default()),
            };
            let doc = DocChange {
                path: flow.path.clone(),
                from: None,
                status: "unchanged".into(),
                title: flow.title.clone(),
                tree,
                sections,
                attach: flow.attach.clone(),
            };
            let empty = Review {
                target: Target::Branch { name: String::new() },
                repos: vec![],
                docs: vec![],
                files: vec![],
                files_hash: String::new(),
                links: vec![],
                flags: vec![],
                root: None,
                variants: vec![],
                flows: vec![],
            };
            Ok::<_, String>(Arc::new(derive::doc_view(
                review.as_deref().unwrap_or(&empty),
                doc,
                Arc::new(parsed),
            )))
        });
        cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                if let Some(o) = this.other.as_mut().filter(|o| o.path == p) {
                    match r {
                        Ok(v) => o.view = Some(v),
                        Err(e) => this.ws.update(cx, |w, cx| w.toast(e, cx)),
                    }
                }
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// What is marked reviewed of the entry: the branch's, whatever commits of it are picked.
    fn marks(&self, cx: &App) -> HashSet<String> {
        let ws = self.ws.read(cx);
        ws.active()
            .and_then(|e| ws.reviewed.get(&e))
            .map(|r| r.marks.iter().cloned().collect())
            .unwrap_or_default()
    }

    /// The revision marks made now remember: the branch's, whatever commits of it are picked.
    fn rev_now(&self, cx: &App) -> String {
        let ws = self.ws.read(cx);
        let (id, _) = self.ids(cx);
        id.and_then(|id| ws.reviews.get(&id).cloned())
            .or_else(|| self.d.as_ref().map(|d| d.review.clone()))
            .map(|r| verdict::rev_of(&r))
            .unwrap_or_default()
    }

    /// Marks these reviewed or not, a step ⌘Z takes back; a check rings, a tree's unlike code's, and brighter when it finishes a flow or
    /// the whole change (Review.tsx#check).
    fn check(&mut self, keys: Vec<String>, on: bool, kind: &'static str, cx: &mut Context<Self>) {
        let Some(d) = self.d.clone() else { return };
        let Some(entry) = self.ids(cx).0 else { return };
        let before = self.marks(cx);
        let (rev, at) = (self.rev_now(cx), now_iso());
        let marked = |ks: &[String]| -> BTreeMap<String, Marked> {
            ks.iter()
                .map(|k| {
                    let w = d.u.lines.get(k);
                    (
                        k.clone(),
                        Marked {
                            rev: rev.clone(),
                            at: at.clone(),
                            file: w.map(|x| x.0.clone()),
                            lines: w.map(|x| x.1.clone()),
                        },
                    )
                })
                .collect()
        };
        let c = if on {
            ReviewChange {
                entry: entry.clone(),
                mark: Some(marked(&keys)),
                ..Default::default()
            }
        } else {
            ReviewChange {
                entry: entry.clone(),
                unmark: Some(keys.clone()),
                ..Default::default()
            }
        };
        let mut after = before.clone();
        for k in &keys {
            if on {
                after.insert(k.clone());
            } else {
                after.remove(k);
            }
        }
        let all = on && !d.u.all.is_empty() && d.u.all.iter().all(|k| after.contains(k)) && !d.u.all.iter().all(|k| before.contains(k));
        let flow = if on {
            d.views.iter().map(|v| v.doc.path.clone()).find(|p| {
                let ks = d.u.doc.get(p).cloned().unwrap_or_default();
                !ks.is_empty()
                    && ks.iter().any(|k| keys.contains(k))
                    && ks.iter().all(|k| after.contains(k))
                    && !ks.iter().all(|k| before.contains(k))
            })
        } else {
            None
        };
        // Undone, each mark is as it was: what was marked before stays so
        let back = ReviewChange {
            entry: entry.clone(),
            mark: Some(marked(&keys.iter().filter(|k| before.contains(*k)).cloned().collect::<Vec<_>>())),
            ..Default::default()
        };
        let off = ReviewChange {
            entry,
            unmark: Some(keys.iter().filter(|k| !before.contains(*k)).cloned().collect()),
            ..Default::default()
        };
        let text = if all {
            "Everything in this change is reviewed".to_string()
        } else if let Some(f) = &flow {
            format!("Flow reviewed: {}", d.title(f))
        } else {
            format!(
                "{} {} reviewed",
                if on { "Marked" } else { "Unmarked" },
                ui::plural(keys.len(), if kind == "code" { "change" } else { "mark" })
            )
        };
        self.ws.update(cx, |w, cx| {
            w.change_review(c, cx);
            w.step(text, move |w, cx| {
                w.change_review(back, cx);
                w.change_review(off, cx);
            });
        });
        let s = theme::prefs(cx);
        if on && s.sound {
            ring(
                if all {
                    "all"
                } else if flow.is_some() {
                    "flow"
                } else {
                    kind
                },
                s.volume,
            );
        }
    }

    /// Remembers that you looked at a change now, at its revision, as you leave it (Verdict.tsx#useLooked).
    fn look(&mut self, now: Option<(String, String, String)>, cx: &mut Context<Self>) {
        if self.looked == now {
            return;
        }
        if let Some((project, entry, rev)) = self.looked.take() {
            self.ws.update(cx, |w, cx| {
                // Left as another project opens: that one has no say in this entry
                if w.name == project {
                    w.change_review(
                        ReviewChange {
                            entry,
                            seen: Some(crate::types::Seen { rev, at: now_iso() }),
                            ..Default::default()
                        },
                        cx,
                    );
                }
            });
        }
        self.looked = now;
    }
}

/// Rings a check's chime: glass for code, wood for a node or a flow, a chord once a flow or the whole change is done
/// (apps/local/app/lib/sound.ts#chime).
fn ring(kind: &'static str, volume: f32) {
    use crate::sound::{Kind, chime};
    chime(
        match kind {
            "all" => Kind::All,
            "flow" => Kind::Flow,
            "code" => Kind::Code,
            _ => Kind::Tree,
        },
        volume,
    );
}

/// Opens the next branch or worktree whose turn is yours, after the one open, each review read first if it wasn't; else says none is
/// (Verdict.tsx#nextYours): y, anywhere.
pub fn next_yours(ws: &Entity<Workspace>, cx: &mut App) {
    let list: Vec<String> = ws
        .read(cx)
        .project
        .iter()
        .flat_map(|p| p.entries.iter())
        .filter(|e| !matches!(e.target, Target::Commit { .. }))
        .map(|e| e.id.clone())
        .collect();
    ws.update(cx, |w, cx| {
        for e in &list {
            w.load_review(e, cx);
        }
    });
    let ws = ws.clone();
    cx.spawn(async move |cx| {
        // Each review read first: at most ten seconds
        for _ in 0..200 {
            let busy = cx.update(|cx| list.iter().any(|e| ws.read(cx).loading.contains(e)));
            if !busy {
                break;
            }
            cx.background_executor().timer(std::time::Duration::from_millis(50)).await;
        }
        let _ = cx.update(|cx| {
            ws.update(cx, |w, cx| {
                let at = list.iter().position(|e| Some(e) == w.route.entry.as_ref());
                let order: Vec<&String> = match at {
                    Some(i) => list[i + 1..].iter().chain(list[..i].iter()).collect(),
                    None => list.iter().collect(),
                };
                let mine = order.into_iter().find_map(|e| {
                    let r = w.reviews.get(e)?;
                    let t = verdict::turn_in(w, e, r);
                    (t.turn == verdict::Whose::Yours).then(|| (e.clone(), t.why))
                });
                match mine {
                    None => w.toast("No other change waits on you", cx),
                    Some((e, why)) => {
                        let label = w.entry(&e).map(|x| x.label.clone()).unwrap_or_else(|| e.clone());
                        w.go(
                            Route {
                                view: View::Review,
                                entry: Some(e),
                                ..Default::default()
                            },
                            cx,
                        );
                        w.toast(format!("Your turn: {label}, {why}"), cx);
                    }
                }
            })
        });
    })
    .detach();
}

/// A control in colours of its own (a verdict, a stack's PR, a round, a map's count): it eases its fill and edge on hover and gives a
/// little under a press, springing back, as ui::btn does in the app's own colours.
#[derive(IntoElement)]
pub struct Tint {
    id: ElementId,
    rest: gpui::Hsla,
    over: gpui::Hsla,
    edge: Option<(gpui::Hsla, gpui::Hsla)>,
    fg: gpui::Hsla,
    tip: Option<SharedString>,
    click: Option<std::rc::Rc<dyn Fn(&gpui::ClickEvent, &mut Window, &mut App)>>,
    children: Vec<AnyElement>,
    style: Option<Box<dyn FnOnce(gpui::Stateful<gpui::Div>) -> gpui::Stateful<gpui::Div>>>,
}

pub fn tint(id: impl Into<ElementId>, rest: gpui::Hsla, over: gpui::Hsla, fg: gpui::Hsla) -> Tint {
    Tint {
        id: id.into(),
        rest,
        over,
        edge: None,
        fg,
        tip: None,
        click: None,
        children: vec![],
        style: None,
    }
}

impl Tint {
    pub fn edge(mut self, rest: gpui::Hsla, over: gpui::Hsla) -> Self {
        self.edge = Some((rest, over));
        self
    }
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self {
        self.tip = Some(t.into());
        self
    }
    pub fn click(mut self, f: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.click = Some(std::rc::Rc::new(f));
        self
    }
    pub fn child(mut self, c: impl IntoElement) -> Self {
        self.children.push(c.into_any_element());
        self
    }
    pub fn with(mut self, f: impl FnOnce(gpui::Stateful<gpui::Div>) -> gpui::Stateful<gpui::Div> + 'static) -> Self {
        self.style = Some(Box::new(f));
        self
    }
}

#[derive(Default)]
struct Touch {
    hover: bool,
    press: bool,
}

impl gpui::RenderOnce for Tint {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let touch = window.use_keyed_state(self.id.clone(), cx, |_, _| Touch::default());
        let (hover, press) = {
            let s = touch.read(cx);
            (s.hover, s.press)
        };
        let (h1, h2, h3) = (touch.clone(), touch.clone(), touch.clone());
        let mut el = div()
            .id(self.id.clone())
            .relative()
            .flex()
            .flex_none()
            .items_center()
            .gap(u(8.))
            .text_color(self.fg)
            .when(self.click.is_some(), |e| e.cursor_pointer())
            .when(self.edge.is_some(), |e| e.border_1())
            .children(self.children);
        if let Some(f) = self.style {
            el = f(el);
        }
        let (rest, over, edge) = (self.rest, self.over, self.edge);
        el.on_hover(move |on, _, cx| {
            h1.update(cx, |s, cx| {
                s.hover = *on;
                if !on {
                    s.press = false
                }
                cx.notify()
            })
        })
        .on_mouse_down(gpui::MouseButton::Left, move |_, _, cx| {
            h2.update(cx, |s, cx| {
                s.press = true;
                cx.notify()
            })
        })
        .on_mouse_up(gpui::MouseButton::Left, move |_, _, cx| {
            h3.update(cx, |s, cx| {
                s.press = false;
                cx.notify()
            })
        })
        .when_some(self.click, |e, f| e.on_click(move |ev, w, cx| f(ev, w, cx)))
        .when_some(self.tip, |e, tip| e.tooltip(move |_, cx| ui::tooltip(tip.clone(), cx)))
        .with_spring(
            ElementId::Name(format!("{:?}·tint", self.id).into()),
            SpringAnimation::new(theme::SNAP).to(gpui::AnimationPhase(if press {
                2.
            } else if hover {
                1.
            } else {
                0.
            })),
            move |el, p| {
                let h = p.interpolate_clamped(rest, over);
                el.bg(h)
                    .when_some(edge, |e, (a, b)| e.border_color(p.interpolate_clamped(a, b)))
                    .top(px(p.interpolate_between_clamped(1.0..=2.0, 0., 1.)))
            },
        )
    }
}

/// Where the panels stand: the review drawn, the doc open and its view, what is picked, the scope of the changes and what it lists
/// (Review.tsx#Panels).
#[derive(Clone)]
pub struct Ctx {
    pub d: Arc<Derived>,
    pub path: Option<String>,
    pub cur: Option<Arc<DocView>>,
    pub sel_node: Option<String>,
    pub sel_change: Option<Change>,
    pub scope: Scope,
    pub items: Vec<Change>,
    pub linked: HashSet<String>,
    pub marks: HashSet<String>,
    /// The doc with something to review where the page opens: the first not done, in the root tree's order.
    pub start: Option<String>,
}

impl ReviewView {
    /// The review drawn, when it is the one the route shows.
    fn drawn(&self, cx: &App) -> Option<Arc<Derived>> {
        let (_, view) = self.ids(cx);
        self.d.clone().filter(|d| Some(&d.key) == view.as_ref())
    }

    fn ctx(&self, cx: &App) -> Option<Ctx> {
        let d = self.drawn(cx)?;
        let marks = self.marks(cx);
        let ws = self.ws.read(cx);
        let r = &ws.route;
        let start = d
            .order
            .iter()
            .find(|x| state_of(d.u.doc.get(*x).map(|v| v.as_slice()), &marks) != Some(State::Done))
            .or(d.order.first())
            .cloned()
            .or_else(|| d.views.iter().find(|v| v.doc.status != "unchanged").map(|v| v.doc.path.clone()))
            .or_else(|| (!d.u.loose.is_empty()).then(|| LOOSE.to_string()))
            .or_else(|| d.views.first().map(|v| v.doc.path.clone()))
            .or_else(|| ws.project.as_ref().and_then(|p| p.catalog.root.clone()));
        let path = r.doc.clone().or_else(|| start.clone());
        let cur = match path.as_deref() {
            None | Some(LOOSE) => None,
            Some(p) => d
                .view(p)
                .cloned()
                .or_else(|| self.other.as_ref().filter(|o| o.path == p).and_then(|o| o.view.clone())),
        };
        let sel_node = r.node.clone().filter(|n| cur.as_ref().is_some_and(|c| c.m.by_id.contains_key(n)));
        let sel_change = r
            .file
            .as_ref()
            .and_then(|f| d.u.index.get(f))
            .map(|&file| Change { file, hunk: r.hunk });
        let base = if path.as_deref() == Some(LOOSE) {
            Scope::Loose
        } else if self.wide {
            Scope::All
        } else if self.picked.is_some() {
            Scope::File
        } else if sel_node.is_none() {
            Scope::Flow
        } else {
            Scope::Node
        };
        let base_items = changes_for(base, &d.review, &d.u, cur.as_deref(), sel_node.as_deref(), self.picked.as_deref());
        let stray = sel_change.is_some_and(|s| matches!(base, Scope::Node | Scope::Flow) && !base_items.contains(&s));
        let scope = if stray { Scope::File } else { base };
        let items = if stray {
            changes_for(Scope::File, &d.review, &d.u, cur.as_deref(), None, r.file.as_deref())
        } else {
            base_items
        };
        let mut linked = HashSet::new();
        if let Some(c) = &cur {
            if let Some(s) = sel_change {
                linked.extend(
                    c.links
                        .iter()
                        .filter(|l| d.u.of(&l.file, l.hunk) == Some(s))
                        .map(|l| l.node.clone()),
                );
            } else if scope == Scope::File {
                let f = self.picked.clone().or(r.file.clone());
                linked.extend(c.links.iter().filter(|l| Some(&l.file) == f.as_ref()).map(|l| l.node.clone()));
            }
        }
        Some(Ctx {
            d,
            path,
            cur,
            sel_node,
            sel_change,
            scope,
            items,
            linked,
            marks,
            start,
        })
    }

    // Picks, each a step back and forward retrace (Review.tsx#Panels)

    fn open_doc(&mut self, doc: String, cx: &mut Context<Self>) {
        self.picked = None;
        self.wide = false;
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.doc = Some(doc);
                    r.node = None;
                    r.file = None;
                    r.hunk = None;
                },
                cx,
            )
        });
    }

    fn press_node(&mut self, id: String, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        self.last_pick = Pick::Node;
        if c.sel_node.as_deref() == Some(id.as_str())
            && let Some(cur) = &c.cur
            && (cur.sections.contains_key(&id) || cur.flags.contains_key(&id))
            && !self.opened.remove(&id)
        {
            self.opened.insert(id.clone());
        }
        for a in tree::ancestors(&id) {
            self.closed.remove(&a);
        }
        self.picked = None;
        self.wide = false;
        self.reveal = Some(id.clone());
        let path = c.path.clone();
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.doc = path;
                    r.node = Some(id);
                    r.file = None;
                    r.hunk = None;
                },
                cx,
            )
        });
    }

    fn pick_change(&mut self, it: Change, d: &Derived, cx: &mut Context<Self>) {
        self.last_pick = Pick::Change;
        let file = d.review.files[it.file].path.clone();
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.file = Some(file);
                    r.hunk = it.hunk;
                },
                cx,
            )
        });
    }

    fn pick_file(&mut self, file: String, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        self.last_pick = Pick::Change;
        let first = changes_for(Scope::File, &c.d.review, &c.d.u, None, None, Some(&file))
            .into_iter()
            .next();
        self.picked = Some(file.clone());
        self.wide = false;
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.node = None;
                    r.file = first.map(|_| file);
                    r.hunk = first.and_then(|f| f.hunk);
                },
                cx,
            )
        });
    }

    /// The next node of this flow with something left to review, else the next flow's first.
    fn advance_from(&mut self, id: Option<&str>, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        let Some(cur) = &c.cur else { return };
        let marks = self.marks(cx);
        let left = |doc: &str, ids: &[String]| {
            ids.iter()
                .find(|x| {
                    matches!(
                        state_of(c.d.u.node.get(&format!("{doc}#{x}")).map(|v| v.as_slice()), &marks),
                        Some(State::Todo | State::Part)
                    )
                })
                .cloned()
        };
        let ids = &cur.m.order;
        let at = id.and_then(|i| ids.iter().position(|x| x == i));
        let mut rest: Vec<String> = ids[at.map_or(0, |a| a + 1)..].to_vec();
        rest.extend(ids[..at.unwrap_or(0)].iter().cloned());
        if let Some(here) = left(&cur.doc.path, &rest) {
            return self.press_node(here, cx);
        }
        let i = c.d.order.iter().position(|x| *x == cur.doc.path);
        let mut docs: Vec<String> = c.d.order[i.map_or(0, |i| i + 1)..].to_vec();
        docs.extend(c.d.order[..i.unwrap_or(0)].iter().cloned());
        for doc in docs {
            if let Some(v) = c.d.view(&doc)
                && let Some(next) = left(&doc, &v.m.order)
            {
                self.picked = None;
                self.reveal = Some(next.clone());
                self.ws.update(cx, |w, cx| {
                    w.patch(
                        |r| {
                            r.doc = Some(doc);
                            r.node = Some(next);
                            r.file = None;
                            r.hunk = None;
                        },
                        cx,
                    )
                });
                return;
            }
        }
    }

    fn check_node(&mut self, id: String, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        let Some(cur) = &c.cur else { return };
        let Some(keys) = c.d.u.node.get(&format!("{}#{id}", cur.doc.path)).cloned() else {
            return;
        };
        let on = state_of(Some(&keys), &c.marks) != Some(State::Done);
        self.check(keys, on, "tree", cx);
        if on && theme::prefs(cx).advance {
            self.advance_from(Some(&id), cx);
        }
    }

    fn check_change(&mut self, it: Change, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        let Some(key) = c.d.u.mark(it).cloned() else { return };
        let on = !c.marks.contains(&key);
        self.check(vec![key], on, "code", cx);
        if !on || !theme::prefs(cx).advance {
            return;
        }
        let marks = self.marks(cx);
        let i = c.items.iter().position(|x| *x == it).unwrap_or(0);
        let next = c.items[i + 1..]
            .iter()
            .chain(c.items[..i].iter())
            .find(|x| c.d.u.mark(**x).is_none_or(|m| !marks.contains(m)));
        if let Some(n) = next {
            self.pick_change(*n, &c.d, cx);
        } else if c.scope == Scope::Node {
            self.advance_from(c.sel_node.as_deref(), cx);
        }
    }

    /// Adds what was picked last to the review session: the change, else the node, else the flow (c).
    fn comment(&mut self, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        let at = if self.last_pick == Pick::Change
            && let Some(s) = c.sel_change.filter(|s| c.items.contains(s))
        {
            let (f, h) = c.d.hunk(s);
            Some(Anchor {
                file: Some(f.path.clone()),
                lines: derive::span(h),
                ..Default::default()
            })
        } else if let (Some(cur), Some(n)) = (&c.cur, &c.sel_node) {
            Some(Anchor {
                doc: Some(cur.doc.path.clone()),
                node: Some(cur.m.name(n).to_string()),
                ..Default::default()
            })
        } else {
            c.cur.as_ref().map(|cur| Anchor {
                doc: Some(cur.doc.path.clone()),
                ..Default::default()
            })
        };
        self.ws.update(cx, |w, cx| match at {
            Some(a) => w.pin(a, cx),
            None => {
                w.session_open = true;
                cx.notify()
            }
        });
    }

    // Keys

    fn walk_nodes(&mut self, by: isize, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        let Some(cur) = &c.cur else { return };
        let walk: Vec<String> = cur
            .m
            .order
            .iter()
            .filter(|id| c.d.u.node.contains_key(&format!("{}#{id}", cur.doc.path)))
            .cloned()
            .collect();
        let nodes = if walk.is_empty() { cur.m.order.clone() } else { walk };
        if nodes.is_empty() {
            return;
        }
        let i = c.sel_node.as_ref().and_then(|s| nodes.iter().position(|x| x == s));
        let next = match i {
            None => 0,
            Some(i) => (i as isize + by).rem_euclid(nodes.len() as isize) as usize,
        };
        self.press_node(nodes[next].clone(), cx);
    }

    fn walk_changes(&mut self, by: isize, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        if c.items.is_empty() {
            return;
        }
        let i = c.sel_change.and_then(|s| c.items.iter().position(|x| *x == s));
        let next = match i {
            None => 0,
            Some(i) => (i as isize + by).rem_euclid(c.items.len() as isize) as usize,
        };
        self.pick_change(c.items[next], &c.d, cx);
    }

    fn walk_flows(&mut self, by: isize, cx: &mut Context<Self>) {
        let Some(c) = self.ctx(cx) else { return };
        let list: Vec<String> = if c.d.order.is_empty() {
            c.d.rows.iter().map(|x| x.path.clone()).collect()
        } else {
            c.d.order.clone()
        };
        if list.is_empty() {
            return;
        }
        let i = c.path.as_ref().and_then(|p| list.iter().position(|x| x == p));
        let next = match i {
            None => 0,
            Some(i) => (i as isize + by).rem_euclid(list.len() as isize) as usize,
        };
        self.open_doc(list[next].clone(), cx);
    }

    fn set_mode(&mut self, m: Mode, cx: &mut Context<Self>) {
        self.ws.update(cx, |w, cx| w.patch(|r| r.mode = m, cx));
    }

    /// Whether an overlay is open over the page, which takes the keys instead (the web's .scrim, :popover-open).
    fn covered(&self, cx: &App) -> bool {
        let w = self.ws.read(cx);
        w.palette || w.help || w.settings || self.picker
    }

    fn judge_key(&mut self, approve: bool, cx: &mut Context<Self>) {
        let (Some(id), _) = self.ids(cx) else { return };
        let Some(whole) = self.ws.read(cx).reviews.get(&id).cloned() else {
            return;
        };
        let v = self.ws.read(cx).reviewed.get(&id).and_then(|r| r.verdict.clone());
        let kind = if approve {
            (!v.as_ref().is_some_and(|v| v.kind == "approved" && v.rev == verdict::rev_of(&whole))).then_some("approved")
        } else {
            (!v.as_ref().is_some_and(|v| v.kind == "changes")).then_some("changes")
        };
        verdict::judge(&self.ws, &id, &whole, kind, cx);
    }

    fn bind(&self, el: gpui::Div, cx: &mut Context<Self>) -> gpui::Div {
        el.key_context("Review")
            .track_focus(&self.focus)
            .on_action(cx.listener(|this, _: &ModeSplit, _, cx| this.set_mode(Mode::Split, cx)))
            .on_action(cx.listener(|this, _: &ModeMap, _, cx| this.set_mode(Mode::Map, cx)))
            .on_action(cx.listener(|this, _: &ModeFlags, _, cx| this.set_mode(Mode::Flags, cx)))
            .on_action(cx.listener(|this, _: &NextFlag, window, cx| this.next_flag(window, cx)))
            .on_action(cx.listener(|this, _: &PickCommits, _, cx| {
                let branch = this.ws.read(cx).active().is_some_and(|e| e.starts_with("branch:"));
                if branch {
                    this.picker = !this.picker;
                    cx.notify()
                }
            }))
            .on_action(cx.listener(|this, _: &Approve, _, cx| this.judge_key(true, cx)))
            .on_action(cx.listener(|this, _: &AskChanges, _, cx| this.judge_key(false, cx)))
            .on_action(cx.listener(|this, _: &NextNode, _, cx| this.split_only(cx, |t, cx| t.walk_nodes(1, cx))))
            .on_action(cx.listener(|this, _: &PrevNode, _, cx| this.split_only(cx, |t, cx| t.walk_nodes(-1, cx))))
            .on_action(cx.listener(|this, _: &NextChange, _, cx| this.split_only(cx, |t, cx| t.walk_changes(1, cx))))
            .on_action(cx.listener(|this, _: &PrevChange, _, cx| this.split_only(cx, |t, cx| t.walk_changes(-1, cx))))
            .on_action(cx.listener(|this, _: &Check, _, cx| {
                this.split_only(cx, |t, cx| {
                    let Some(c) = t.ctx(cx) else { return };
                    if t.last_pick == Pick::Change
                        && let Some(s) = c.sel_change.filter(|s| c.items.contains(s))
                    {
                        t.check_change(s, cx)
                    } else if let Some(n) = c.sel_node {
                        t.check_node(n, cx)
                    }
                })
            }))
            .on_action(cx.listener(|this, _: &OpenSection, _, cx| {
                this.split_only(cx, |t, cx| {
                    if let Some(n) = t.ctx(cx).and_then(|c| c.sel_node)
                        && !t.opened.remove(&n)
                    {
                        t.opened.insert(n);
                    }
                    cx.notify()
                })
            }))
            .on_action(cx.listener(|this, _: &Comment, _, cx| this.split_only(cx, |t, cx| t.comment(cx))))
            .on_action(cx.listener(|this, _: &NextFlow, _, cx| this.split_only(cx, |t, cx| t.walk_flows(1, cx))))
            .on_action(cx.listener(|this, _: &PrevFlow, _, cx| this.split_only(cx, |t, cx| t.walk_flows(-1, cx))))
            .on_action(cx.listener(|this, _: &Unpick, _, cx| {
                if this.covered(cx) || this.ws.read(cx).route.mode != Mode::Split {
                    this.picker = false;
                    return cx.propagate();
                }
                this.picked = None;
                this.wide = false;
                this.ws.update(cx, |w, cx| {
                    w.patch(
                        |r| {
                            r.node = None;
                            r.file = None;
                            r.hunk = None;
                        },
                        cx,
                    )
                });
            }))
            .on_action(cx.listener(|this, _: &StackUp, _, cx| this.stack_step(1, cx)))
            .on_action(cx.listener(|this, _: &StackDown, _, cx| this.stack_step(-1, cx)))
            .on_action(cx.listener(|this, _: &FlipSide, _, cx| {
                let p = this.changes.clone();
                this.split_only(cx, |_, cx| p.update(cx, |p, cx| p.flip_side(cx)))
            }))
            .on_action(cx.listener(|this, _: &FlipSpace, _, cx| {
                let p = this.changes.clone();
                this.split_only(cx, |_, cx| p.update(cx, |p, cx| p.flip_space(cx)))
            }))
    }

    /// A key of the flows' panels: only while they show.
    fn split_only(&mut self, cx: &mut Context<Self>, f: impl FnOnce(&mut Self, &mut Context<Self>)) {
        if self.ws.read(cx).route.mode == Mode::Split && !self.covered(cx) {
            f(self, cx)
        } else {
            cx.propagate()
        }
    }
}

/// A page with nothing to show yet: an icon, a title and why (bits.tsx#Empty).
pub fn empty(icon_name: &str, title: &str, words: Option<AnyElement>, t: &Theme) -> gpui::Div {
    div()
        .flex_1()
        .w_full()
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .gap(u(12.))
        .p(u(40.))
        .text_center()
        .child(
            div()
                .size(u(48.))
                .rounded(u(RADIUS + 4.))
                .border_1()
                .border_color(t.border)
                .bg(t.surface)
                .flex()
                .items_center()
                .justify_center()
                .child(icon(icon_name, 20., t.fg2)),
        )
        .child(
            div()
                .text_size(u(LG))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(t.fg)
                .child(title.to_string()),
        )
        .children(words.map(|w| div().max_w(u(46. * 7.5)).text_color(t.fg2).text_size(u(BASE)).child(w)))
}

/// What the review is of, in words (Review.tsx#what).
pub(crate) fn what(r: &Review) -> String {
    match &r.target {
        Target::Branch { name } => format!("the branch {name}"),
        Target::Worktree { path } => format!("the uncommitted changes in {path}"),
        Target::Commit { rev, .. } => format!("the commit {rev}"),
    }
}

impl Render for ReviewView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.draw(window, cx)
    }
}

impl ReviewView {
    fn draw(&mut self, window: &mut Window, cx: &mut Context<Self>) -> gpui::Div {
        let t = theme::current(window, cx);
        // The keys are the Review's while nothing below the window's own focus holds them
        if !self.focus.contains_focused(window, cx) && window.focused(cx).is_none_or(|f| f.contains(&self.focus, window)) {
            window.focus(&self.focus, cx);
        }
        // A review is read once the project is: its name says which repo the server reads it from
        if self.ws.read(cx).project.is_none() {
            return self.bind(div().size_full().flex(), cx).child(loading("Reading the change…", &t));
        }
        let (id, view) = self.ids(cx);
        let Some(id) = id else {
            return self.bind(div().size_full().flex(), cx).child(empty(
                "columns",
                "Nothing to review",
                Some(
                    div()
                        .child("This repo has no branch, worktree or commit to review yet.")
                        .into_any_element(),
                ),
                &t,
            ));
        };
        let view = view.unwrap_or_else(|| id.clone());
        if self.ws.read(cx).route.entry.is_none() {
            let e = id.clone();
            self.ws.update(cx, |w, cx| w.fill(|r| r.entry = Some(e), cx));
        }
        self.ws.update(cx, |w, cx| {
            w.load_review(&id, cx);
            if view != id {
                w.load_review(&view, cx);
            }
        });
        let (review, err, whole) = {
            let w = self.ws.read(cx);

            (
                w.reviews.get(&view).cloned(),
                w.errors.get(&view).cloned(),
                w.reviews.get(&id).cloned(),
            )
        };
        let Some(review) = review else {
            let body = match err {
                Some(e) => empty("alert", "This change can't be read", Some(div().child(e).into_any_element()), &t),
                None => loading("Reading the change…", &t),
            };
            return self.bind(div().size_full().flex(), cx).child(body);
        };
        self.ensure(&view, &review, cx);
        // When you looked: the branch's, whatever commits of it are picked; kept as you leave
        if let Some(w) = &whole {
            let name = self.ws.read(cx).name.clone();
            self.look(Some((name, id.clone(), verdict::rev_of(w))), cx);
        }
        if self.drawn(cx).is_none() {
            return self.bind(div().size_full().flex(), cx).child(loading("Reading the change…", &t));
        }
        self.drive(window, cx);
        let mode = self.ws.read(cx).route.mode;
        let stack = self.stack_bar(&id, &t, cx);
        let head = self.header(&id, &review, whole.as_ref(), &t, window, cx);
        let body = match mode {
            Mode::Map => self.map_view(&t, window, cx),
            Mode::Flags => self.flags_view(&t, window, cx),
            Mode::Split => self.panels(&t, window, cx),
        };
        let interdiff = self.interdiff_sheet(&t, cx);

        self.bind(div().size_full().flex().flex_col().relative(), cx)
            .children(stack)
            .child(head)
            .child(div().flex_1().min_h_0().flex().flex_col().child(body).with_spring(
                ElementId::Name(format!("review-body·{mode:?}").into()),
                SpringAnimation::new(GLIDE).to(true).from(false),
                |el, p| el.opacity(p.0.clamp(0., 1.)),
            ))
            .children(interdiff)
    }
}

/// A line that says what is being read, quietly (bits.tsx#Loading).
pub fn loading(text: &str, t: &Theme) -> gpui::Div {
    div()
        .flex_1()
        .flex()
        .items_center()
        .justify_center()
        .text_color(t.fg3)
        .text_size(u(MD))
        .child(text.to_string())
}

impl ReviewView {
    /// The review's head: the entry, base → head, the counts, the rounds; the verdict, the progress and the views (Review.tsx#Workspace).
    fn header(
        &mut self,
        id: &str,
        review: &Arc<Review>,
        whole: Option<&Arc<Review>>,
        t: &Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let Some(d) = self.drawn(cx) else { return div().into_any_element() };
        let (entry, mode, subject) = {
            let w = self.ws.read(cx);
            let e = w.entry(id).cloned();
            (e.clone(), w.route.mode, e.and_then(|e| e.subject))
        };
        let marks = self.marks(cx);
        let done = count(&d.u.all, &marks);
        let total = d.u.all.len();
        let glyph = match entry.as_ref().map(|e| &e.target) {
            Some(Target::Worktree { .. }) => "worktree",
            Some(Target::Commit { .. }) => "commit",
            _ => "branch",
        };
        let label = entry.as_ref().map_or_else(|| what(review), |e| e.label.clone());
        let repo = review.repos.first().cloned();
        let sha = |s: String| {
            div()
                .font_family(theme::MONO)
                .text_size(u(SM))
                .text_color(t.fg2)
                .bg(t.hover)
                .px(u(8.))
                .rounded(u(theme::RADIUS_XS))
                .child(s)
        };
        let is_branch = matches!(entry.as_ref().map(|e| &e.target), Some(Target::Branch { .. }));
        let commits = is_branch.then(|| self.commits_picker(id, t, window, cx));
        let rounds = self.rounds(review, t, cx);
        let l1 = div()
            .flex()
            .items_center()
            .gap(u(8.))
            .min_w_0()
            .child(icon(glyph, 16., t.fg2))
            .child(
                div()
                    .font_family(theme::MONO)
                    .font_weight(FontWeight::MEDIUM)
                    .text_size(u(BASE))
                    .truncate()
                    .child(label),
            )
            .when(matches!(review.target, Target::Worktree { .. }), |e| {
                e.child(ui::badge("uncommitted", t.amber, t.amber_soft))
            })
            .children(commits);
        let l2 = div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(u(12.))
            .text_color(t.fg2)
            .text_size(u(MD))
            .when_some(repo, |e, r| {
                e.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(u(4.))
                        .child(sha(r.base.chars().take(7).collect()))
                        .child("→")
                        .child(sha(if r.head.is_empty() {
                            "working tree".into()
                        } else {
                            r.head.chars().take(7).collect()
                        })),
                )
            })
            .child(format!("{} changed", ui::plural(d.st.flows, "flow")))
            .child(ui::plural(d.st.files, "file"))
            .child(
                div()
                    .flex()
                    .gap(u(4.))
                    .child(div().text_color(t.green).child(format!("+{}", ui::fmt(d.st.added))))
                    .child(div().text_color(t.red).child(format!("−{}", ui::fmt(d.st.removed)))),
            )
            .when_some(subject, |e, s| e.child(div().text_color(t.fg3).truncate().max_w(u(520.)).child(s)))
            .children(rounds);
        let verdict = whole.map(|w| self.verdict_bar(id, w, t, cx));
        let flags = d.review.flags.len();
        let tools = div()
            .ml_auto()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(u(8.))
            .children(verdict)
            .child(
                div()
                    .id("progress")
                    .flex()
                    .items_center()
                    .gap(u(12.))
                    .text_size(u(MD))
                    .text_color(t.fg2)
                    .tooltip(|_, cx| {
                        ui::tooltip(
                            "What you marked reviewed: each code change, and each doc change no code backs".into(),
                            cx,
                        )
                    })
                    .child(tree::ring(if total > 0 { done as f32 / total as f32 } else { 0. }, 26., t))
                    .child(format!("{done}/{total} reviewed")),
            )
            .child(self.mode_switch(mode, flags, t, cx));
        div()
            .flex_none()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(u(16.))
            .px(u(16.))
            .py(u(12.))
            .border_b_1()
            .border_color(t.border)
            .bg(t.bg)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(u(4.))
                    .min_w_0()
                    .child(l1.text_size(u(LG)).font_weight(FontWeight::SEMIBOLD))
                    .child(l2),
            )
            .child(tools)
            .into_any_element()
    }

    /// Flows, Map and Flags, a pill sliding to the one open; Flags with its count (Review.tsx's Seg).
    fn mode_switch(&self, mode: Mode, flags: usize, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let opts: [(Mode, &str, &str, f32); 3] = [
            (Mode::Split, "columns", "Flows", 84.),
            (Mode::Map, "grid", "Map", 76.),
            (Mode::Flags, "flag", "Flags", if flags > 0 { 104. } else { 80. }),
        ];
        let at = opts.iter().position(|o| o.0 == mode).unwrap_or(0);
        let left: f32 = 2. + opts[..at].iter().map(|o| o.3).sum::<f32>();
        let width = opts[at].3;
        let (surface, border, shadow) = (t.surface, t.border, t.shadow1);
        let entity = cx.entity();
        div()
            .relative()
            .flex()
            .p(u(2.))
            .rounded(u(RADIUS_S + 2.))
            .bg(t.hover)
            .child(
                div()
                    .absolute()
                    .top(u(2.))
                    .h(u(28.))
                    .child(
                        div()
                            .h_full()
                            .rounded(u(RADIUS_S))
                            .bg(surface)
                            .border_1()
                            .border_color(border)
                            .shadow(vec![gpui::BoxShadow {
                                color: shadow,
                                offset: gpui::point(px(0.), px(1.)),
                                blur_radius: px(2.),
                                spread_radius: px(0.),
                                inset: false,
                            }])
                            .with_spring("mode-pill-w", SpringAnimation::new(GLIDE).to(u(width)), |el, w| el.w(w)),
                    )
                    .with_spring("mode-pill", SpringAnimation::new(GLIDE).to(u(left)), |el, x| el.left(x)),
            )
            .children(opts.iter().map(|&(m, glyph, label, w)| {
                let on = m == mode;
                let e = entity.clone();
                div()
                    .id(ElementId::Name(format!("mode-{label}").into()))
                    .relative()
                    .w(u(w))
                    .h(u(28.))
                    .flex()
                    .items_center()
                    .justify_center()
                    .gap(u(6.))
                    .text_size(u(MD))
                    .text_color(if on { t.fg } else { t.fg2 })
                    .font_weight(if on { FontWeight::MEDIUM } else { FontWeight::NORMAL })
                    .cursor_pointer()
                    .hover(|s| s.text_color(t.fg))
                    .tooltip(move |_, cx| {
                        ui::tooltip(
                            match m {
                                Mode::Split => "The flows, the changes they explain (s)",
                                Mode::Map => "Each flow against the changed files (m)",
                                Mode::Flags => "The flags and the PR body (f)",
                            }
                            .into(),
                            cx,
                        )
                    })
                    .on_click(move |_, _, cx| e.update(cx, |this, cx| this.set_mode(m, cx)))
                    .child(icon(glyph, 14., if on { t.fg } else { t.fg2 }))
                    .child(label)
                    .when(m == Mode::Flags && flags > 0, |e| {
                        e.child(ui::badge(flags.to_string(), t.amber, t.amber_soft).h(u(20.)))
                    })
            }))
            .into_any_element()
    }

    /// The verdict: the turn, and Approve and Request changes (r a, r n), each pressed again to take it back (Verdict.tsx#VerdictBar).
    fn verdict_bar(&self, id: &str, r: &Arc<Review>, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let w = self.ws.read(cx);
        let turn = verdict::turn_in(w, id, r);
        let v = w.reviewed.get(id).and_then(|x| x.verdict.clone());
        let approved = v.as_ref().is_some_and(|v| v.kind == "approved" && v.rev == verdict::rev_of(r));
        let asked = v.as_ref().is_some_and(|v| v.kind == "changes");
        let (ws1, ws2) = (self.ws.clone(), self.ws.clone());
        let (r1, r2) = (r.clone(), r.clone());
        let (id1, id2) = (id.to_string(), id.to_string());
        let ok = tint(
            "vbtn-ok",
            if approved { t.green_fill } else { t.surface },
            if approved { t.green_fill } else { t.hover },
            if approved { gpui::white() } else { t.fg },
        )
        .edge(
            if approved { t.green_fill } else { t.border },
            if approved { t.green_fill } else { t.border2 },
        )
        .tip(if approved {
            "Approved: press to take it back (r a)"
        } else {
            "Approve this change (r a)"
        })
        .with(|d| {
            d.h(u(28.))
                .px(u(12.))
                .rounded(u(RADIUS_S))
                .text_size(u(MD))
                .font_weight(FontWeight::MEDIUM)
        })
        .child(icon("check", 13., if approved { gpui::white() } else { t.fg }))
        .child(if approved { "Approved" } else { "Approve" })
        .click(move |_, _, cx| verdict::judge(&ws1, &id1, &r1, (!approved).then_some("approved"), cx));
        let ask = tint(
            "vbtn-ask",
            if asked { t.red_soft } else { t.surface },
            if asked { t.red_soft } else { t.hover },
            if asked { t.red } else { t.fg },
        )
        .edge(
            if asked { theme::fade(t.red, 0.4) } else { t.border },
            if asked { theme::fade(t.red, 0.6) } else { t.border2 },
        )
        .tip(if asked {
            "Changes requested: press to take it back (r n)"
        } else {
            "Request changes: write each must-fix in the session (r n)"
        })
        .with(|d| {
            d.h(u(28.))
                .px(u(12.))
                .rounded(u(RADIUS_S))
                .text_size(u(MD))
                .font_weight(FontWeight::MEDIUM)
        })
        .child(icon("message", 13., if asked { t.red } else { t.fg }))
        .child(if asked { "Changes requested" } else { "Request changes" })
        .click(move |_, _, cx| verdict::judge(&ws2, &id2, &r2, (!asked).then_some("changes"), cx));
        div()
            .flex()
            .items_center()
            .gap(u(8.))
            .child(verdict::turn_pill("review", &turn, false, t))
            .child(ok)
            .child(ask)
            .into_any_element()
    }
}

impl ReviewView {
    /// The four panels: the root tree, the flow, the changes for what is picked in it, and the files (off until asked for); the line
    /// between the flow and the changes drags (Review.tsx#Panels).
    fn panels(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(c) = self.ctx(cx) else {
            return loading("Reading the change…", t).into_any_element();
        };
        // The flow it opens on stays put: a check that finishes it doesn't move the page to the next one
        if self.ws.read(cx).route.doc.is_none()
            && let Some(s) = c.start.clone()
        {
            self.ws.update(cx, |w, cx| w.fill(|r| r.doc = Some(s), cx));
        }
        if let Some(p) = c.path.clone().filter(|p| p != LOOSE && c.d.view(p).is_none()) {
            self.ensure_other(&p, cx);
        }
        // A new flow opens with its folds undone, and its changed sections open when the settings say so
        let cur_path = c.cur.as_ref().map(|v| v.doc.path.clone());
        if self.opened_for != cur_path {
            self.opened_for = cur_path;
            self.closed.clear();
            self.opened = match (&c.cur, theme::prefs(cx).sections) {
                (Some(v), true) => v
                    .sections
                    .iter()
                    .filter(|(_, s)| s.change.is_some())
                    .map(|(id, _)| id.clone())
                    .collect(),
                _ => HashSet::new(),
            };
            self.grew = None;
        }
        // Going back or forward to a place without the file picked lets go of it
        let route_file = self.ws.read(cx).route.file.clone();
        if self.picked.is_some() && route_file != self.picked {
            self.picked = None;
        }
        // A change picked anywhere (its card, a flag, the map) is what x and c act on next
        let now = route_file.clone().map(|f| (f, self.ws.read(cx).route.hunk));
        if now != self.seen_change {
            if now.is_some() {
                self.last_pick = Pick::Change;
            }
            self.seen_change = now;
        }
        // The changes pane lists what the route picks
        let (title, words) = self.scope_words(&c);
        let entry = self.ids(cx).1.unwrap_or_default();
        let names_for = (c.d.key.clone(), c.path.clone());
        if self.names_for.as_ref() != Some(&names_for) {
            self.names_for = Some(names_for);
            let names = Names {
                names: c.d.views.iter().map(|v| (v.doc.path.clone(), v.m.names.clone())).collect(),
                removed: c
                    .d
                    .views
                    .iter()
                    .flat_map(|v| {
                        v.m.by_id
                            .iter()
                            .filter(|(_, n)| n.diff == Some(tree::Diff::Del))
                            .map(|(id, _)| format!("{}#{id}", v.doc.path))
                    })
                    .collect(),
                titles: c.d.titles.clone(),
                cur: c.path.clone(),
            };
            let u = c.d.u.clone();
            self.changes.update(cx, |p, cx| {
                p.set_units(u, cx);
                p.set_names(names, cx);
            });
        }
        let set = (entry.clone(), c.items.clone(), title.clone());
        if self.set_last.as_ref() != Some(&set) {
            self.set_last = Some(set);
            let (items, title2) = (c.items.clone(), title.clone());
            self.changes.update(cx, |p, cx| p.set(entry, items, title2, cx));
        }
        if c.sel_change != self.scrolled_to {
            self.scrolled_to = c.sel_change;
            if let Some(s) = c.sel_change.filter(|_| !std::mem::take(&mut self.quiet_pick)) {
                self.changes.update(cx, |p, cx| p.scroll_to(s, cx));
            }
        }
        if let Some(n) = self.reveal.take() {
            self.reveal_node(&c, &n);
        }
        let root = self.show_root.then(|| {
            div()
                .w(u(264.))
                .flex_none()
                .h_full()
                .border_r_1()
                .border_color(t.border)
                .bg(t.bg2)
                .child(self.root_pane(&c, t, cx))
        });
        let flow = self.flow_pane(&c, t, window, cx);
        let changes = self.changes_column(&c, &title, &words, t, window, cx);
        let files = self.show_files.then(|| {
            div()
                .w(u(260.))
                .flex_none()
                .h_full()
                .border_l_1()
                .border_color(t.border)
                .bg(t.bg2)
                .child(self.files_pane(&c, t, cx))
        });
        let fr = self.flow_fr;
        let me = cx.entity();
        let m1 = me.clone();
        let dragging = self.dragging;
        let edges = self.edges;
        let splitter = div()
            .id("splitter")
            .w(px(7.))
            .flex_none()
            .h_full()
            .relative()
            .border_l_1()
            .border_color(t.border)
            .bg(t.bg)
            .cursor_col_resize()
            .group("splitter")
            .on_mouse_down(gpui::MouseButton::Left, move |_, _, cx| {
                m1.update(cx, |this, cx| {
                    this.dragging = true;
                    cx.notify()
                })
            })
            .child(
                div()
                    .absolute()
                    .top(gpui::relative(0.5))
                    .mt(px(-16.))
                    .left(px(1.))
                    .w(px(3.))
                    .h(px(32.))
                    .rounded(px(3.))
                    .bg(t.border2)
                    .opacity(if dragging { 1. } else { 0. })
                    .group_hover("splitter", |s| s.opacity(1.)),
            )
            .child(gpui::canvas(
                |_, _, _| (),
                move |_, _, window, _| {
                    if !dragging {
                        return;
                    }
                    let (m2, m3) = (me.clone(), me.clone());
                    window.on_mouse_event(move |e: &gpui::MouseMoveEvent, phase, _, cx| {
                        if phase == gpui::DispatchPhase::Bubble {
                            m2.update(cx, |this, cx| this.drag_to(f32::from(e.position.x), edges, cx))
                        }
                    });
                    window.on_mouse_event(move |_: &gpui::MouseUpEvent, phase, _, cx| {
                        if phase == gpui::DispatchPhase::Bubble {
                            m3.update(cx, |this, cx| {
                                this.dragging = false;
                                ReviewView::keep("treefy:flow-fr", serde_json::json!(this.flow_fr), cx);
                                cx.notify()
                            })
                        }
                    });
                },
            ));
        let me2 = cx.entity();
        div()
            .size_full()
            .flex()
            .min_h_0()
            .when(dragging, |e| e.cursor_col_resize())
            .on_children_prepainted(move |bounds, _, cx| {
                // Where the flow starts and the changes end, for the next drag
                let (flow, chg) = (bounds.len().saturating_sub(4), bounds.len().saturating_sub(2));
                let _ = chg;
                me2.update(cx, |this, _| {
                    let n = bounds.len();
                    let flow_i = if this.show_root { 1 } else { 0 };
                    let chg_i = flow_i + 2;
                    if let (Some(f), Some(c)) = (bounds.get(flow_i), bounds.get(chg_i.min(n.saturating_sub(1)))) {
                        this.edges = (f32::from(f.origin.x), f32::from(c.origin.x + c.size.width));
                    }
                    let _ = flow;
                })
            })
            .children(root)
            .child(div().h_full().min_w(u(240.)).flex_basis(px(0.)).flex_grow(fr).child(flow))
            .child(splitter)
            .child(
                div()
                    .h_full()
                    .min_w(u(300.))
                    .flex_basis(px(0.))
                    .flex_grow(1.)
                    .bg(t.bg2)
                    .child(changes),
            )
            .children(files)
            .into_any_element()
    }

    fn drag_to(&mut self, x: f32, edges: (f32, f32), cx: &mut Context<Self>) {
        let (a, b) = (x - edges.0, edges.1 - x);
        let z = theme::zoom();
        if a > 220. * z && b > 280. * z {
            self.flow_fr = (a / b).clamp(0.3, 3.);
            cx.notify();
        }
    }

    /// Brings a node picked into the flow pane's view: its block's place among the blocks, at the lines' height.
    fn reveal_node(&mut self, c: &Ctx, id: &str) {
        let Some(cur) = &c.cur else { return };
        let Some(i) = cur.m.order.iter().position(|x| x == id) else {
            return;
        };
        // The blocks drawn: each a child of the tree, after the doc's flags
        let at = i + cur.doc_flags.len();
        self.flow_scroll.scroll_to_item(at);
    }

    /// What the changes panel lists, in words: its title and what it is (Review.tsx#ChangesPane's head).
    fn scope_words(&self, c: &Ctx) -> (String, String) {
        let label = c
            .sel_node
            .as_ref()
            .map(|n| short(c.cur.as_ref().map_or(n.as_str(), |v| v.m.name(n))));
        match c.scope {
            Scope::Node => (label.unwrap_or_default(), "what this node explains".into()),
            Scope::Flow => (
                c.cur.as_ref().map_or_else(|| "This flow".into(), |v| v.doc.title.clone()),
                "everything this flow explains, in its order".into(),
            ),
            Scope::File => (
                self.picked
                    .clone()
                    .or_else(|| c.sel_change.map(|s| c.d.review.files[s.file].path.clone()))
                    .unwrap_or_default(),
                "every change in this file".into(),
            ),
            Scope::Loose => ("Code no node explains".into(), "changes no tree doc names".into()),
            Scope::All => ("All changes".into(), "every change, by file".into()),
        }
    }

    /// The changes column: its head (what is listed, Back, Picked | All, a check for all of it, the files' switch), the node picked's
    /// card, then the changes pane.
    fn changes_column(&mut self, c: &Ctx, title: &str, words: &str, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let keys: Vec<String> = c.items.iter().filter_map(|x| c.d.u.mark(*x).cloned()).collect();
        let done = count(&keys, &c.marks);
        let st = state_of(Some(&keys), &c.marks);
        let wide = self.wide;
        let mut right = div().flex().flex_none().items_center().gap(u(8.));
        if c.scope == Scope::File && !wide {
            let m = me.clone();
            right = right.child(
                btn("chg-back", Kind::Ghost)
                    .small()
                    .tip("Back to what the flow picked (esc)")
                    .child("Back")
                    .click(move |_, _, cx| {
                        m.update(cx, |this, cx| {
                            this.picked = None;
                            this.ws.update(cx, |w, cx| {
                                w.patch(
                                    |r| {
                                        r.file = None;
                                        r.hunk = None;
                                    },
                                    cx,
                                )
                            })
                        })
                    }),
            );
        }
        if c.scope != Scope::Loose {
            let m = me.clone();
            right = right.child(ui::segmented(
                "chg-seg",
                &["Picked", "All"],
                usize::from(wide),
                64.,
                t,
                move |i, _, cx| {
                    m.update(cx, |this, cx| {
                        this.wide = i == 1;
                        if this.wide {
                            this.picked = None;
                        }
                        cx.notify()
                    })
                },
            ));
        }
        if st.is_some_and(|s| s != State::Done) && c.items.len() > 1 {
            let m = me.clone();
            let ks = keys.clone();
            right = right.child(
                btn("chg-all", Kind::Ghost)
                    .small()
                    .tip("Mark every change listed here reviewed")
                    .child(icon("check", 13., t.fg2))
                    .child("All")
                    .click(move |_, _, cx| m.update(cx, |this, cx| this.check(ks.clone(), true, "code", cx))),
            );
        }
        right = right.child(self.changes.update(cx, |p, cx| p.filter(cx)));
        let m = me.clone();
        let show_files = self.show_files;
        right = right.child(
            btn("chg-files", Kind::Icon)
                .on(show_files)
                .tip(if show_files { "Hide the files" } else { "Show the files" })
                .child(icon("panel-right", 16., if show_files { t.fg } else { t.fg2 }))
                .click(move |_, _, cx| {
                    m.update(cx, |this, cx| {
                        this.show_files = !this.show_files;
                        cx.notify()
                    })
                }),
        );
        let head = div()
            .flex_none()
            .flex()
            .items_center()
            .gap(u(12.))
            .min_h(u(56.))
            .py(u(8.))
            .pr(u(12.))
            .pl(u(16.))
            .border_b_1()
            .border_color(t.border)
            .bg(t.bg2)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .id("chg-title")
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_size(u(BASE))
                            .truncate()
                            .when(c.scope == Scope::File, |e| e.font_family(theme::MONO))
                            .tooltip({
                                let tip: SharedString = title.to_string().into();
                                move |_, cx| ui::tooltip(tip.clone(), cx)
                            })
                            .child(title.to_string()),
                    )
                    .child(div().text_size(u(SM)).text_color(t.fg3).truncate().child(format!(
                        "{words}{}",
                        if c.items.is_empty() {
                            String::new()
                        } else {
                            format!(" · {done}/{} reviewed", c.items.len())
                        }
                    ))),
            )
            .child(right);
        let card = match (&c.cur, &c.sel_node, c.scope) {
            (Some(v), Some(n), Scope::Node) => self.node_card(v, n, !c.items.is_empty(), t, window, cx),
            _ => None,
        };
        let has = !c.items.is_empty();
        let card = card.map(|el| {
            div()
                .id("node-card")
                .flex_none()
                .when(has, |e| e.max_h(gpui::relative(0.45)))
                .when(!has, |e| e.flex_1())
                .overflow_y_scroll()
                .track_scroll(&self.node_scroll)
                .pb(u(if has { 4. } else { 40. }))
                .child(el)
        });
        let list: Option<AnyElement> = if has {
            Some(div().flex_1().min_h_0().flex().child(self.changes.clone()).into_any_element())
        } else if c.scope == Scope::Node {
            None
        } else {
            let (title, why) = match (c.scope, &c.cur) {
                (Scope::Flow, Some(v)) if !v.changed.is_empty() => (
                    "No code changes here",
                    "This flow changed in its doc only. Pick a node to read its section.",
                ),
                (Scope::Flow, Some(_)) => (
                    "No code changes here",
                    "No node of this flow explains a change. Pick a node to see the code it names.",
                ),
                _ if c.d.review.files.is_empty() => ("No code changed", "This change only touches tree docs."),
                _ => ("No code changes here", "Nothing to list for this pick."),
            };
            Some(empty("file-icon", title, Some(div().child(why).into_any_element()), t).into_any_element())
        };
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(head)
            .children(card)
            .children(list)
            .into_any_element()
    }
}

/// A run of moves a timing run makes, one at a time, each printed with its time to the frame that shows it: TREEFY_REVIEW_DRIVE holds
/// them, `;` apart (node:<id>, doc:<path>, file:<path>, mode:split|map|flags, key:j|k|n|p|x|o|c|[|]|esc|u, wide, root, files, wait),
/// TREEFY_REVIEW_GAP the milliseconds between them (1500). No pointer or keyboard reaches a hidden compositor; this runs what a press
/// or a key runs.
fn drive_steps() -> Option<(Vec<String>, u64)> {
    let steps = std::env::var("TREEFY_REVIEW_DRIVE").ok()?;
    let gap = std::env::var("TREEFY_REVIEW_GAP").ok().and_then(|g| g.parse().ok()).unwrap_or(1500);
    Some((steps.split(';').map(str::to_string).filter(|s| !s.is_empty()).collect(), gap))
}

impl ReviewView {
    /// Starts the timing run once the review shows.
    fn drive(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.driving || self.drawn(cx).is_none() {
            return;
        }
        let Some((steps, gap)) = drive_steps() else { return };
        self.driving = true;
        cx.spawn_in(window, async move |this, cx| {
            for step in steps {
                cx.background_executor().timer(std::time::Duration::from_millis(gap)).await;
                let ok = this.update_in(cx, |this, window, cx| {
                    // Timed from here to the start of the frame after the one that shows it: that one drawn and presented, within
                    // a frame's interval of its end
                    let t0 = std::time::Instant::now();
                    this.step(&step, window, cx);
                    cx.notify();
                    let s = step.clone();
                    window.on_next_frame(move |window, _| {
                        window.on_next_frame(move |_, _| eprintln!("move {s} {:.1} ms", t0.elapsed().as_secs_f64() * 1e3))
                    });
                });
                if ok.is_err() {
                    return;
                }
            }
            cx.background_executor().timer(std::time::Duration::from_millis(gap)).await;
            eprintln!("drive done");
        })
        .detach();
    }

    fn step(&mut self, step: &str, window: &mut Window, cx: &mut Context<Self>) {
        let (what, arg) = step.split_once(':').unwrap_or((step, ""));
        match what {
            "node" => self.press_node(arg.to_string(), cx),
            "doc" => self.open_doc(arg.to_string(), cx),
            "file" => self.pick_file(arg.to_string(), cx),
            "mode" => self.set_mode(
                match arg {
                    "map" => Mode::Map,
                    "flags" => Mode::Flags,
                    _ => Mode::Split,
                },
                cx,
            ),
            "wide" => {
                self.wide = !self.wide;
                cx.notify()
            }
            "root" => {
                self.show_root = !self.show_root;
                cx.notify()
            }
            "files" => {
                self.show_files = !self.show_files;
                cx.notify()
            }
            "check" => {
                if let Some(n) = self.ctx(cx).and_then(|c| c.sel_node) {
                    self.check_node(n, cx)
                }
            }
            "key" => {
                let a: Box<dyn gpui::Action> = match arg {
                    "j" => Box::new(NextNode),
                    "k" => Box::new(PrevNode),
                    "n" => Box::new(NextChange),
                    "p" => Box::new(PrevChange),
                    "x" => Box::new(Check),
                    "o" => Box::new(OpenSection),
                    "c" => Box::new(Comment),
                    "]" => Box::new(NextFlow),
                    "[" => Box::new(PrevFlow),
                    "u" => Box::new(NextFlag),
                    "C" => Box::new(PickCommits),
                    "ra" => Box::new(Approve),
                    "rn" => Box::new(AskChanges),
                    _ => Box::new(Unpick),
                };
                window.dispatch_action(a, cx);
            }
            _ => {}
        }
    }
}

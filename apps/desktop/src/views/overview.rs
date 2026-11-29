//! Overview, as the web app's (apps/local/app/ui/Overview.tsx): what's next. The project's name, where HEAD is and its root tree, with
//! the atlas and the review that waits on you a press away; the tree docs in numbers; then the inbox: every branch, worktree and PR by
//! whose move it waits on (your turn, the agent's, ready to merge, in progress, merged lately), each row saying why and offering what's
//! next, the empty sections folded into a line; where the work stands (views/lanes.rs); the recent commits; the repo's health; and a
//! place for the small atlas. The rules are the web app's own (views/inbox.rs); the numbers that need the trees parsed come from the
//! server (GET /api/facts, GET /api/units), as no tree is parsed here. The page is one list, so a repo with hundreds of branches scrolls
//! as one with five; a row the pointer rests on has its review read ahead (inbox::rest).

use crate::api::{enc, of};
use crate::store::{Route, View, Workspace};
use crate::theme::{self, BASE, LG, MD, RADIUS_L, RADIUS_S, SM, SNAP, SPRING, Theme, XS, XXL, XXXL, u};
use crate::types::{Entry, Pr, Project, Target};
use crate::ui;
use crate::views::actions::{self, Action};
use crate::views::bell::{Glyph, glyph, glyph_turned};
use crate::views::inbox::{self, Change, Kind, Next, SECTIONS, Section, Sorted, State, Stats, Turn};
use crate::views::lanes::{LaneGraph, Shared, chevron, tone};
use gpui::{
    Animation, AnimationExt, AnyElement, App, AppContext, BoxShadow, ClickEvent, Context, Div, ElementId, Entity, FontFeatures, FontWeight,
    Hsla, InteractiveElement, IntoElement, ListAlignment, ListState, MouseButton, ParentElement, Pixels, Render, RenderOnce, SharedString,
    SpringAnimation, StatefulInteractiveElement, Styled, Task, TextRun, Window, canvas, div, list, point, prelude::FluentBuilder, px,
    relative, size,
};
use serde::Deserialize;
use std::cell::RefCell;
use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How often what moves on its own (a beat, a pulse, a shimmer) is drawn: slow sways over a second or two, smooth enough at 12 frames a
/// second, so the window isn't drawn again at the display's rate for them.
pub const AMBIENT: f32 = 12.;

/// The tree docs in numbers, as the server works them out (GET /api/facts, derive.ts#factsOf).
#[derive(Clone, Debug, Default, Deserialize, Hash, PartialEq)]
struct Facts {
    nodes: usize,
    refs: usize,
    files: usize,
    #[serde(rename = "byFile")]
    by_file: BTreeMap<String, Vec<String>>,
    reached: usize,
    loose: Vec<String>,
    overlaps: Vec<Overlap>,
}

#[derive(Clone, Debug, Default, Deserialize, Hash, PartialEq)]
struct Overlap {
    path: String,
    variants: usize,
}

/// Each section's name, and what sorts a change into it.
fn section_words(s: Section) -> (&'static str, &'static str) {
    match s {
        Section::Yours => ("Your turn", "ready, or new since you looked"),
        Section::Agent => ("The agent's turn", "must-fixes open, or what keeps it from merging"),
        Section::Merge => ("Ready to merge", "reviewed or approved, checks green"),
        Section::Writing => ("In progress", "still being written"),
        Section::Merged => ("Merged lately", "merged; a branch still here offers to clean up"),
    }
}

/// A PR's state as a row says it (Overview.tsx#WORD).
fn state_word(s: &str) -> &'static str {
    match s {
        "open" => "open",
        "draft" => "draft",
        "local" => "no PR",
        "merged" => "merged",
        _ => "closed",
    }
}

/// What a review's numbers are, kept per review read: its stats, the titles of the docs it touches, its revision and the head it read.
#[derive(Clone)]
struct Derived {
    of: usize,
    stats: Stats,
    titles: Vec<String>,
    rev: String,
    head: Option<String>,
}

fn ptr<T>(a: &Arc<T>) -> usize {
    Arc::as_ptr(a) as *const () as usize
}

/// The glyph a row leads with.
#[derive(Clone, Copy, Debug, Hash, PartialEq)]
enum Icon {
    Branch,
    Worktree,
    Commit,
    Merged,
}

/// A PR's state beside a row: its dot and word, a tag for a conflict or a base that moved, a restack, its checks.
#[derive(Clone, Debug, Hash, PartialEq)]
struct PrBit {
    state: String,
    title: String,
    conflicts: bool,
    behind: bool,
    restack: bool,
    /// Its checks: state, and the words they say
    checks: Option<(String, String)>,
}

/// A row of the inbox, everything it draws.
#[derive(Clone, Debug, Hash, PartialEq)]
struct RowItem {
    id: String,
    section: Section,
    i: usize,
    last: bool,
    why: String,
    next: Option<Next>,
    icon: Icon,
    name: String,
    number: Option<u64>,
    subject: Option<String>,
    flows: Vec<String>,
    stats: Option<Stats>,
    failed: Option<String>,
    /// Its review being read: its skeleton brightens
    loading: Option<bool>,
    pr: Option<PrBit>,
    pr_id: Option<String>,
    worktree: bool,
    when: String,
    /// What pressing it opens: its review, else the PR's card in the PR atlas
    entry: Option<String>,
}

/// A recent commit's row.
#[derive(Clone, Debug, Hash, PartialEq)]
struct CommitItem {
    id: String,
    label: String,
    subject: String,
    author: Option<String>,
    stats: Option<Stats>,
    turn: Option<(Turn, Option<State>, String)>,
    failed: Option<String>,
    loading: Option<bool>,
    when: String,
    last: bool,
}

#[derive(Clone, Debug, Hash, PartialEq)]
struct HeroItem {
    name: String,
    branch: Option<String>,
    rev: String,
    dirty: bool,
    root: Option<String>,
    lead: Option<(String, String)>,
}

#[derive(Clone, Debug, Hash, PartialEq)]
struct StatsItem {
    docs: usize,
    reached: Option<usize>,
    facts: Option<(usize, usize, usize)>,
    open: usize,
    commits: usize,
}

#[derive(Clone, Debug, Hash, PartialEq)]
struct HealthItem {
    root: Option<String>,
    docs: usize,
    facts: Option<Facts>,
}

/// The page, item by item: the list draws each.
#[derive(Clone, Debug, Hash, PartialEq)]
enum Item {
    Hero(HeroItem),
    Stats(StatsItem),
    NextHead,
    Head {
        section: Section,
        n: usize,
        open: bool,
        first: bool,
    },
    Row(RowItem),
    Quiet,
    Empty(Vec<Section>),
    Lanes,
    CommitsHead(String),
    Commit(CommitItem),
    Health(HealthItem),
    Atlas(Option<String>),
    End,
}

impl Item {
    /// What it is, for matching an item to the one before it: its kind and its id.
    fn key(&self) -> (u8, String) {
        match self {
            Item::Hero(_) => (0, String::new()),
            Item::Stats(_) => (1, String::new()),
            Item::NextHead => (2, String::new()),
            Item::Head { section, .. } => (3, format!("{section:?}")),
            Item::Row(r) => (4, format!("{:?}{}", r.section, r.id)),
            Item::Quiet => (5, String::new()),
            Item::Empty(_) => (6, String::new()),
            Item::Lanes => (7, String::new()),
            Item::CommitsHead(_) => (8, String::new()),
            Item::Commit(c) => (9, c.id.clone()),
            Item::Health(_) => (10, String::new()),
            Item::Atlas(_) => (11, String::new()),
            Item::End => (12, String::new()),
        }
    }
    fn sign(&self) -> u64 {
        let mut h = DefaultHasher::new();
        self.hash(&mut h);
        h.finish()
    }
}

/// A section's column widths, as the web app's subgrid lines them up: what its rows say, when, and what they offer.
#[derive(Clone, Copy, Default)]
struct Cols {
    meta: f32,
    when: f32,
    next: f32,
}

/// What every item draws from, made each render.
struct Page {
    items: Vec<Item>,
    cols: HashMap<Section, Cols>,
    two: bool,
    health: HealthItem,
    lit: Option<String>,
    /// Each section folding or unfolding now: when, and whether it closes; its rows' heights as last drawn
    folding: HashMap<Section, (Instant, bool)>,
    row_h: HashMap<String, Pixels>,
    /// The small atlas, once its places are worked out
    mini: Option<Arc<crate::views::docs::Mini>>,
    t: Theme,
    ws: Entity<Workspace>,
    me: Entity<OverviewView>,
    lanes: Entity<LaneGraph>,
    method: bool,
    born: HashMap<String, Instant>,
    counts: HashMap<Section, Instant>,
    whys: HashMap<String, Instant>,
    landed: HashMap<String, Instant>,
}

pub struct OverviewView {
    pub ws: Entity<Workspace>,
    list: ListState,
    keys: Vec<((u8, String), u64)>,
    lanes: Entity<LaneGraph>,
    shared: Rc<RefCell<Shared>>,
    /// The project the reads below are of
    at: String,
    project: usize,
    facts: Option<Facts>,
    units: HashMap<String, (usize, Option<Vec<String>>)>,
    derived: HashMap<String, Derived>,
    queue: Vec<String>,
    reading: HashSet<String>,
    folded: HashSet<Section>,
    folding: HashMap<Section, (Instant, bool)>,
    row_h: HashMap<String, Pixels>,
    /// When each row first showed, its count, its why and its numbers last changed: what rises, pops and fades in then
    born: HashMap<String, Instant>,
    counts: HashMap<Section, (usize, Instant)>,
    whys: HashMap<String, (String, Instant)>,
    landed: HashMap<String, Instant>,
    /// Where the right column's top sits in the page, once its row was drawn
    head_y: Option<Pixels>,
    tries: u8,
    /// A timing or screenshot run's steps (TREEFY_BENCH_OVERVIEW), each taken once the page has what it needs
    bench: Vec<String>,
    until: Option<Instant>,
    /// The page as last made, and what it was made for (the theme's darkness, two columns, the size): made again only when the store,
    /// a fold, the theme or the width changes, never for a frame of motion
    made: Option<(Rc<Page>, (bool, bool, u32))>,
    dirty: bool,
    /// The small atlas, and what it was read for: the project, the change it's lit by, the repo's changes
    mini: Option<Arc<crate::views::docs::Mini>>,
    mini_for: Option<(String, Option<String>, u64)>,
    /// A drag of the scrollbar's thumb: where it started, and the scroll then
    drag: Option<(Pixels, Pixels)>,
    _tick: Task<()>,
    tasks: Vec<Task<()>>,
}

/// What the web app's Shell picks first: the first branch or worktree, else the first entry.
fn first_entry(entries: &[Entry]) -> Option<&Entry> {
    entries
        .iter()
        .find(|e| !matches!(e.target, Target::Commit { .. }))
        .or(entries.first())
}

impl OverviewView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |this, _, cx| this.sync(cx)).detach();
        let shared = Rc::new(RefCell::new(Shared::default()));
        let lanes = {
            let (ws, shared) = (ws.clone(), shared.clone());
            cx.new(|cx| LaneGraph::new(ws, shared, cx))
        };
        // A change stops being written a few minutes after its last commit: the inbox looks again every half minute
        let tick = cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(Duration::from_secs(30)).await;
                if this
                    .update(cx, |o, cx| {
                        o.dirty = true;
                        cx.notify()
                    })
                    .is_err()
                {
                    return;
                }
            }
        });
        let mut o = OverviewView {
            ws,
            list: ListState::new(0, ListAlignment::Top, px(900.)),
            keys: vec![],
            lanes,
            shared,
            at: String::new(),
            project: 0,
            mini: None,
            mini_for: None,
            facts: None,
            units: HashMap::new(),
            derived: HashMap::new(),
            queue: vec![],
            reading: HashSet::new(),
            folded: HashSet::new(),
            folding: HashMap::new(),
            row_h: HashMap::new(),
            born: HashMap::new(),
            counts: HashMap::new(),
            whys: HashMap::new(),
            landed: HashMap::new(),
            head_y: None,
            tries: 0,
            bench: std::env::var("TREEFY_BENCH_OVERVIEW")
                .map(|v| v.split(',').rev().map(str::to_string).collect())
                .unwrap_or_default(),
            until: None,
            made: None,
            dirty: true,
            drag: None,
            _tick: tick,
            tasks: vec![],
        };
        o.sync(cx);
        o
    }

    /// Follows the window's store: a new project starts over; the PRs and lanes are read once, then as the server tells a change (the
    /// store reads them again); the first sixteen changes' reviews are read, two at a time; each review's numbers, and the marks it asks
    /// for, are worked out once per read.
    fn sync(&mut self, cx: &mut Context<Self>) {
        self.dirty = true;
        let w = self.ws.read(cx);
        if w.name != self.at {
            self.at = w.name.clone();
            self.project = 0;
            self.facts = None;
            self.units.clear();
            self.derived.clear();
            self.queue.clear();
            self.reading.clear();
            self.born.clear();
            self.whys.clear();
            self.landed.clear();
        }
        let Some(p) = w.project.clone() else { return };
        let (need_prs, need_lanes) = (w.prs.is_none(), w.lanes.is_none());
        let fresh = ptr(&p) != self.project;
        if fresh {
            self.project = ptr(&p);
            self.queue = p.entries.iter().take(16).map(|e| e.id.clone()).collect();
            self.queue.reverse();
        }
        // Each review read: its numbers, and the marks it asks for
        let mut ask: Vec<String> = vec![];
        for (e, r) in &w.reviews {
            let at = ptr(r);
            if self.derived.get(e).is_none_or(|d| d.of != at) {
                self.landed.insert(e.clone(), Instant::now());
                self.derived.insert(
                    e.clone(),
                    Derived {
                        of: at,
                        stats: inbox::stats(r),
                        titles: r.docs.iter().map(|d| d.title.clone()).collect(),
                        rev: super::review::verdict::rev_of(r),
                        head: inbox::head_of(Some(r)).map(str::to_string),
                    },
                );
            }
            if !matches!(r.target, Target::Commit { .. }) && self.units.get(e).is_none_or(|u| u.0 != at) {
                self.units.insert(e.clone(), (at, self.units.get(e).and_then(|u| u.1.clone())));
                ask.push(e.clone());
            }
        }
        // Two reads at a time, as the web app's two workers
        self.reading.retain(|e| w.loading.contains(e));
        let mut start = vec![];
        while self.reading.len() < 2 {
            let Some(e) = self.queue.pop() else { break };
            if !w.reviews.contains_key(&e) && !w.errors.contains_key(&e) && !w.loading.contains(&e) {
                self.reading.insert(e.clone());
                start.push(e);
            }
        }
        let (server, name) = (w.server.clone(), w.name.clone());
        if need_prs || need_lanes || !start.is_empty() {
            self.ws.update(cx, |w, cx| {
                if need_prs {
                    w.load_prs(false, cx);
                }
                if need_lanes {
                    w.load_lanes(cx);
                }
                for e in &start {
                    w.load_review(e, cx);
                }
            });
        }
        if fresh {
            let (server, path) = (server.clone(), format!("/api/facts?{}", of(&name)));
            let at = name.clone();
            let task = cx.spawn(async move |this, cx| {
                let read = cx.background_spawn(async move { server.get::<Facts>(&path) }).await;
                let _ = this.update(cx, |o, cx| {
                    if let Ok(f) = read
                        && o.at == at
                    {
                        o.facts = Some(f);
                        o.dirty = true;
                        cx.notify();
                    }
                });
            });
            self.tasks.push(task);
        }
        for e in ask {
            let (server, path) = (server.clone(), format!("/api/units?{}&entry={}", of(&name), enc(&e)));
            let at = name.clone();
            let task = cx.spawn(async move |this, cx| {
                let read = cx.background_spawn(async move { server.get::<Vec<String>>(&path) }).await;
                let _ = this.update(cx, |o, cx| {
                    if let Ok(keys) = read
                        && o.at == at
                        && let Some(u) = o.units.get_mut(&e)
                    {
                        u.1 = Some(keys);
                        o.dirty = true;
                        cx.notify();
                    }
                });
            });
            self.tasks.push(task);
        }
        self.tasks.retain(|t| !t.is_ready());
        cx.notify();
    }

    /// Reads the docs' facts lit by the change the page leads with, and works the small atlas out from them off the main thread.
    fn want_mini(&mut self, page: &Page, cx: &mut Context<Self>) {
        let lead = page.items.iter().find_map(|i| match i {
            Item::Hero(h) => h.lead.clone().map(|l| l.0),
            _ => None,
        });
        let w = self.ws.read(cx);
        let Some(cat) = w.project.as_ref().map(|p| p.catalog.clone()) else { return };
        let key = (self.at.clone(), lead.clone(), w.changes);
        if self.mini_for.as_ref() == Some(&key) {
            return;
        }
        self.mini_for = Some(key.clone());
        let server = w.server.clone();
        let path = format!(
            "/api/atlas?{}{}",
            of(&key.0),
            lead.as_ref().map(|e| format!("&entry={}", enc(e))).unwrap_or_default()
        );
        self.tasks.push(cx.spawn(async move |this, cx| {
            let made = cx
                .background_spawn(async move {
                    server
                        .get::<crate::views::atlas::AtlasFacts>(&path)
                        .map(|f| Arc::new(crate::views::docs::mini(&cat, &f)))
                })
                .await;
            let _ = this.update(cx, |o, cx| {
                if let Ok(m) = made
                    && o.mini_for.as_ref() == Some(&key)
                {
                    o.mini = Some(m);
                    o.dirty = true;
                    cx.notify();
                }
            });
        }));
    }

    /// The page as items, from where the store stands now.
    fn page(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<Page> {
        let t = theme::current(window, cx);
        let now = inbox::now_ms();
        let (p, g, name): (Arc<Project>, _, String) = {
            let w = self.ws.read(cx);
            (w.project.clone()?, w.prs.clone(), w.name.clone())
        };
        let prs: &[Pr] = g.as_ref().map_or(&[], |g| &g.prs);
        let bases: HashSet<&str> = prs.iter().map(|q| q.base.as_str()).collect();
        let rows = inbox::rows_of(&p.entries, prs);
        // A PR whose branch isn't here: news when it changed since you looked
        let news: HashMap<String, bool> = rows
            .iter()
            .filter(|r| r.entry.is_none())
            .filter_map(|r| r.pr)
            .map(|q| (q.id.clone(), g.as_ref().is_some_and(|g| inbox::is_news(cx, &name, g, q))))
            .collect();
        let method = g.as_ref().is_some_and(|g| g.method.is_some());
        let me = cx.entity();
        let w = self.ws.read(cx);
        let reviewed = &w.reviewed;
        let notes = &w.notes;
        let loading = &w.loading;
        let errors = &w.errors;
        let has_review: HashSet<&String> = w.reviews.keys().collect();
        let mut sorted: Vec<(inbox::Row, Sorted, Option<String>)> = vec![];
        for row in rows {
            let id = row.entry.map(|e| e.id.as_str());
            let d = id.and_then(|i| self.derived.get(i));
            let mine = id.and_then(|i| reviewed.get(i));
            let marked = match (id, d) {
                (Some(i), Some(d)) => self.units.get(i).is_some_and(|(of, keys)| {
                    *of == d.of
                        && keys.as_ref().is_some_and(|k| {
                            let set: HashSet<&String> = mine.map(|m| m.marks.iter().collect()).unwrap_or_default();
                            !k.is_empty() && k.iter().all(|x| set.contains(x))
                        })
                }),
                _ => false,
            };
            let c = Change {
                kind: match row.entry.map(|e| &e.target) {
                    Some(Target::Worktree { .. }) => Kind::Worktree,
                    Some(_) => Kind::Branch,
                    None => Kind::Pr,
                },
                pr: row.pr,
                date: row.entry.and_then(|e| e.date.as_deref()),
                dirty: row.dirty,
                rev: d.map(|d| d.rev.clone()),
                head: d.and_then(|d| d.head.as_deref()),
                notes: id.map_or(vec![], |i| notes.iter().filter(|n| n.entry.as_deref() == Some(i)).collect()),
                seen: mine.and_then(|m| m.seen.as_ref()),
                verdict: mine.and_then(|m| m.verdict.as_ref()),
                marked,
                news: row.entry.is_none() && row.pr.is_some_and(|q| news.get(&q.id).copied().unwrap_or(false)),
                into: g.is_some()
                    && row
                        .pr
                        .is_some_and(|q| g.as_ref().is_some_and(|g| q.head == g.base) || bases.contains(q.head.as_str())),
            };
            let Some(s) = inbox::sort_of(&c, now) else { continue };
            let date = if s.section == Section::Merged {
                row.pr.and_then(|q| q.closed.clone())
            } else {
                row.entry
                    .and_then(|e| e.date.clone())
                    .or_else(|| row.pr.and_then(|q| q.updated.clone().or(Some(q.created.clone()))))
            };
            sorted.push((row, s, date));
        }
        let groups = inbox::group_of(sorted, |r| (r.1.section, r.2.as_deref()));
        let commits: Vec<&Entry> = p.entries.iter().filter(|e| matches!(e.target, Target::Commit { .. })).collect();
        let lead = groups
            .iter()
            .find(|(s, _)| *s == Section::Yours)
            .and_then(|(_, rows)| rows.iter().find_map(|r| r.0.entry))
            .or_else(|| first_entry(&p.entries));
        let flows_of = |row: &inbox::Row| -> Vec<String> {
            if let Some(e) = row.entry {
                if let Some(d) = self.derived.get(&e.id) {
                    return d.titles.clone();
                }
                return p
                    .catalog
                    .flows
                    .iter()
                    .filter(|f| f.variants.contains(&e.id))
                    .map(|f| f.title.clone())
                    .collect();
            }
            let mut out: Vec<String> = vec![];
            for f in row.pr.map_or(&[][..], |q| &q.files[..]) {
                for title in self.facts.as_ref().and_then(|x| x.by_file.get(f)).into_iter().flatten() {
                    if !out.contains(title) {
                        out.push(title.clone());
                    }
                }
            }
            out
        };

        // The motion's clocks: each row's first showing, a count that changed, a why that changed
        let at = Instant::now();
        let mut items = vec![
            Item::Hero(HeroItem {
                name: p.name.clone(),
                branch: p.head.branch.clone(),
                rev: p.head.rev.chars().take(7).collect(),
                dirty: p.head.dirty,
                root: p.catalog.root.clone(),
                lead: lead.map(|e| (e.id.clone(), e.label.clone())),
            }),
            Item::Stats(StatsItem {
                docs: p.catalog.flows.len(),
                reached: p.catalog.root.as_ref().and(self.facts.as_ref().map(|f| f.reached)),
                facts: self.facts.as_ref().map(|f| (f.nodes, f.refs, f.files)),
                open: p.entries.len() - commits.len(),
                commits: commits.len(),
            }),
            Item::NextHead,
        ];
        let mut cols = HashMap::new();
        for (k, (s, rows)) in groups.iter().enumerate() {
            let open = !self.folded.contains(s);
            // A section folding keeps its rows while they ease shut
            let closing = !open && self.folding.get(s).is_some_and(|f| f.1 && f.0.elapsed() < FOLD);
            let c = self.counts.entry(*s).or_insert((rows.len(), at));
            if c.0 != rows.len() {
                *c = (rows.len(), at);
            }
            items.push(Item::Head {
                section: *s,
                n: rows.len(),
                open,
                first: k == 0,
            });
            if !open && !closing {
                continue;
            }
            let mut list = vec![];
            for (i, (row, srt, date)) in rows.iter().enumerate() {
                let e = row.entry;
                let pr = row.pr;
                let d = e.and_then(|e| self.derived.get(&e.id));
                // A merged PR opens on its card in the PR atlas, where what merged and what's left to clean up are
                let entry = e
                    .map(|e| e.id.clone())
                    .or_else(|| pr.filter(|q| q.state != "merged").and_then(|q| q.entry.clone()));
                self.born.entry(row.id.clone()).or_insert(at);
                let why = self.whys.entry(row.id.clone()).or_insert((srt.why.clone(), at));
                if why.0 != srt.why {
                    *why = (srt.why.clone(), at);
                }
                list.push(RowItem {
                    id: row.id.clone(),
                    section: *s,
                    i,
                    last: i + 1 == rows.len(),
                    why: srt.why.clone(),
                    next: srt.next,
                    icon: match (e.map(|e| &e.target), pr) {
                        (Some(Target::Branch { .. }), _) => Icon::Branch,
                        (Some(Target::Worktree { .. }), _) => Icon::Worktree,
                        (Some(_), _) => Icon::Commit,
                        (None, Some(q)) if q.state == "merged" => Icon::Merged,
                        _ => Icon::Branch,
                    },
                    name: e.map_or_else(|| pr.map(|q| q.head.clone()).unwrap_or_default(), |e| e.label.clone()),
                    number: pr.and_then(|q| q.number),
                    subject: e
                        .and_then(|e| e.subject.clone())
                        .or_else(|| pr.map(|q| q.title.clone()))
                        .filter(|s| !s.is_empty()),
                    flows: flows_of(row),
                    stats: d.map(|d| d.stats.clone()),
                    failed: e.and_then(|e| errors.get(&e.id).cloned()),
                    loading: e.filter(|e| !has_review.contains(&e.id)).map(|e| loading.contains(&e.id)),
                    pr: pr.map(|q| PrBit {
                        state: q.state.clone(),
                        title: format!("{}: {}", q.number.map_or(q.head.clone(), |n| format!("#{n}")), state_word(&q.state)),
                        conflicts: q.merge.as_deref() == Some("conflicts")
                            || q.conflicts.iter().flatten().any(|c| g.as_ref().is_some_and(|g| c.with == g.base)),
                        behind: q.merge.as_deref() == Some("behind"),
                        restack: q.restack,
                        checks: q.checks.as_ref().map(|c| {
                            let all = inbox::plural((c.pass + c.fail + c.pending) as usize, "check", "checks");
                            let words = match c.state.as_str() {
                                "fail" => format!("{} of {all} failing", c.fail),
                                "pending" => format!("{} of {all} running", c.pending),
                                _ => format!("{all} passing"),
                            };
                            (c.state.clone(), words)
                        }),
                    }),
                    pr_id: pr.map(|q| q.id.clone()),
                    worktree: matches!(e.map(|e| &e.target), Some(Target::Worktree { .. })),
                    when: inbox::ago(date.as_deref(), now),
                    entry,
                });
            }
            cols.insert(*s, widths(&list, method, window));
            items.extend(list.into_iter().map(Item::Row));
        }
        let empty: Vec<Section> = SECTIONS.iter().copied().filter(|s| !groups.iter().any(|(x, _)| x == s)).collect();
        if groups.is_empty() {
            items.push(Item::Quiet);
        } else if !empty.is_empty() {
            items.push(Item::Empty(empty));
        }
        if w.lanes.is_some() {
            items.push(Item::Lanes);
        }
        if !commits.is_empty() {
            items.push(Item::CommitsHead(p.head.branch.clone().unwrap_or_else(|| "HEAD".into())));
            for (k, e) in commits.iter().enumerate() {
                let d = self.derived.get(&e.id);
                let r = w.reviews.get(&e.id);
                let mine = reviewed.get(&e.id);
                items.push(Item::Commit(CommitItem {
                    id: e.id.clone(),
                    label: e.label.clone(),
                    subject: e.subject.clone().unwrap_or_default(),
                    author: e.author.clone(),
                    stats: d.map(|d| d.stats.clone()),
                    turn: r.zip(d).map(|(_, d)| {
                        let ns: Vec<_> = notes.iter().filter(|n| n.entry.as_deref() == Some(e.id.as_str())).collect();
                        let x = inbox::turn_of(
                            &d.rev,
                            &ns,
                            mine.and_then(|m| m.seen.as_ref()),
                            mine.and_then(|m| m.verdict.as_ref()),
                        );
                        (x.turn, x.state, x.why)
                    }),
                    failed: errors.get(&e.id).cloned(),
                    loading: (!has_review.contains(&e.id)).then(|| loading.contains(&e.id)),
                    when: inbox::ago(e.date.as_deref(), now),
                    last: k + 1 == commits.len(),
                }));
            }
        }
        let two = window.viewport_size().width.as_f32() / theme::zoom() > 1180.;
        let health = HealthItem {
            root: p.catalog.root.clone(),
            docs: p.catalog.flows.len(),
            facts: self.facts.clone(),
        };
        let lit = lead.filter(|e| has_review.contains(&e.id)).map(|e| e.label.clone());
        // Beside the inbox when there's room, else under it
        if !two {
            items.push(Item::Health(health.clone()));
            items.push(Item::Atlas(lit.clone()));
        }
        items.push(Item::End);

        // The lanes' sections and dirty worktrees, for the graph
        {
            let mut sh = self.shared.borrow_mut();
            sh.sorted = groups
                .iter()
                .flat_map(|(_, rows)| rows.iter().map(|r| (r.0.id.clone(), r.1.clone())))
                .collect();
            sh.dirty = p
                .entries
                .iter()
                .filter_map(|e| match &e.target {
                    Target::Worktree { path } => Some(path.clone()),
                    _ => None,
                })
                .collect();
            sh.wip = p.head.dirty && w.lanes.as_ref().is_some_and(|l| p.head.branch.as_deref() == Some(l.base.as_str()));
        }
        Some(Page {
            items,
            cols,
            two,
            health,
            lit,
            folding: self.folding.clone(),
            row_h: self.row_h.clone(),
            mini: self.mini.clone(),
            t,
            ws: self.ws.clone(),
            me,
            lanes: self.lanes.clone(),
            method,
            born: self.born.clone(),
            counts: self.counts.iter().map(|(s, (_, at))| (*s, *at)).collect(),
            whys: self.whys.iter().map(|(k, (_, at))| (k.clone(), *at)).collect(),
            landed: self.landed.clone(),
        })
    }

    /// Tells the list which items changed since the last render: the ones added or gone are spliced, the ones whose words changed are
    /// measured again, so it scrolls on as it was.
    fn relist(&mut self, items: &[Item]) {
        let new: Vec<((u8, String), u64)> = items.iter().map(|i| (i.key(), i.sign())).collect();
        let old = std::mem::take(&mut self.keys);
        let same_keys = old.len() == new.len() && old.iter().zip(&new).all(|(a, b)| a.0 == b.0);
        if same_keys {
            for (k, (a, b)) in old.iter().zip(&new).enumerate() {
                if a.1 != b.1 {
                    self.list.remeasure_items(k..k + 1);
                }
            }
        } else {
            let pre = old.iter().zip(&new).take_while(|(a, b)| a.0 == b.0).count();
            let post = old[pre..]
                .iter()
                .rev()
                .zip(new[pre..].iter().rev())
                .take_while(|(a, b)| a.0 == b.0)
                .count();
            for k in 0..pre {
                if old[k].1 != new[k].1 {
                    self.list.remeasure_items(k..k + 1);
                }
            }
            self.list.splice(pre..old.len() - post, new.len() - post - pre);
            for k in 0..post {
                let (a, b) = (old.len() - 1 - k, new.len() - 1 - k);
                if old[a].1 != new[b].1 {
                    self.list.remeasure_items(b..b + 1);
                }
            }
        }
        self.keys = new;
    }

    /// A timing or screenshot run's next step, as a press or the pointer would take it: `wait` (for the lanes, PRs and reviews read),
    /// `sleep=<ms>`, `scroll=<px>`, `lane=<name>` (the pointer on its lane), `rest=<entry>`, `fold=<section>`, `open=<entry>` (its review opened, the
    /// time until that frame is painted printed), `bell` (pressed), `light`/`dark`.
    fn step(&mut self, page: &Page, window: &mut Window, cx: &mut Context<Self>) {
        let Some(next) = self.bench.last().cloned() else { return };
        let w = self.ws.read(cx);
        let ready = w.lanes.is_some() && w.prs.is_some() && self.reading.is_empty() && page.items.len() > 3;
        let (k, v) = next.split_once('=').unwrap_or((next.as_str(), ""));
        if k == "wait" && !ready {
            return window.request_animation_frame();
        }
        if k == "sleep" {
            let until = *self
                .until
                .get_or_insert_with(|| Instant::now() + Duration::from_millis(v.parse().unwrap_or(0)));
            if Instant::now() < until {
                return window.request_animation_frame();
            }
            self.until = None;
        }
        self.bench.pop();
        match k {
            "scroll" => self.list.scroll_by(u(v.parse().unwrap_or(0.))),
            "lane" => {
                let names: Vec<String> = w.lanes.iter().flat_map(|l| l.lanes.iter().map(|x| x.name.clone())).collect();
                let v = v.to_string();
                self.lanes.update(cx, |g, cx| g.hover(Some(v), &names, cx));
            }
            "rest" => inbox::rest(&self.ws, v, cx),
            "fold" => {
                if let Some(s) = SECTIONS.iter().find(|s| format!("{s:?}").eq_ignore_ascii_case(v)) {
                    self.toggle(*s, cx);
                }
            }
            "open" => {
                let (at, ws, e) = (Instant::now(), self.ws.clone(), v.to_string());
                let loaded = w.reviews.contains_key(v);
                let say = move || eprintln!("opened {:.1} ms (read ahead: {loaded})", at.elapsed().as_secs_f64() * 1e3);
                if loaded {
                    window.on_next_frame(move |_, _| say());
                } else {
                    let done = Rc::new(std::cell::Cell::new(false));
                    let (handle, e2) = (window.window_handle(), e.clone());
                    cx.observe(&ws, move |_, ws, cx| {
                        if done.get() || !ws.read(cx).reviews.contains_key(&e2) {
                            return;
                        }
                        done.set(true);
                        let say = say.clone();
                        let _ = handle.update(cx, |_, window, _| window.on_next_frame(move |_, _| say()));
                    })
                    .detach();
                }
                ws.update(cx, |w, cx| {
                    w.go(
                        Route {
                            view: View::Review,
                            entry: Some(e),
                            ..Default::default()
                        },
                        cx,
                    )
                });
            }
            "bell" => {}
            "light" | "dark" => {
                let v = k.to_string();
                theme::set(cx, |s| s.theme = v);
            }
            _ => {}
        }
        if !self.bench.is_empty() {
            window.request_animation_frame();
        }
    }

    /// Folds a section or opens it, its rows easing shut or open over 350 ms as the web app's do; their heights as last drawn.
    fn toggle(&mut self, s: Section, cx: &mut Context<Self>) {
        let pre = format!("{s:?}");
        for (ix, ((kind, key), _)) in self.keys.iter().enumerate() {
            if *kind == 4
                && let Some(id) = key.strip_prefix(&pre)
                && let Some(b) = self.list.bounds_for_item(ix)
            {
                self.row_h.insert(id.to_string(), b.size.height);
            }
        }
        let closing = self.folded.insert(s);
        if !closing {
            self.folded.remove(&s);
        }
        self.folding.insert(s, (Instant::now(), closing));
        self.dirty = true;
        cx.notify();
        self.tasks.push(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(FOLD + Duration::from_millis(20)).await;
            let _ = this.update(cx, |o, cx| {
                if o.folding.get(&s).is_some_and(|f| f.0.elapsed() >= FOLD) {
                    o.folding.remove(&s);
                    o.dirty = true;
                    cx.notify();
                }
            });
        }));
    }
}

/// How long a section takes to fold or open (styles.css's .ix-rows, --duration-medium).
const FOLD: Duration = Duration::from_millis(350);

// Measuring words, as the web app's grid sizes its columns to them

fn tw(window: &Window, text: &str, size: f32, weight: FontWeight) -> f32 {
    if text.is_empty() {
        return 0.;
    }
    let mut font = gpui::font(theme::SANS);
    font.weight = weight;
    let run = TextRun {
        len: text.len(),
        font,
        color: gpui::black(),
        background_color: None,
        underline: None,
        strikethrough: None,
    };
    window.text_system().layout_line(text, u(size), &[run], None).width.as_f32() / theme::zoom()
}

/// What a row's meta column takes: its badges or skeleton, its PR's state and checks, a worktree's word, 8 apart.
fn meta_width(r: &RowItem, window: &Window) -> f32 {
    let badge = |s: &str| 16. + tw(window, s, SM, FontWeight::MEDIUM);
    let mut parts: Vec<f32> = vec![];
    if let Some(s) = &r.stats {
        parts.push(
            16. + tw(window, &format!("+{}", s.added), SM, FontWeight::MEDIUM)
                + 4.
                + tw(window, &format!("−{}", s.removed), SM, FontWeight::MEDIUM),
        );
        if !s.flags.is_empty() {
            parts.push(badge(&inbox::plural(s.flag_count, "flag", "flags")));
        }
    } else if r.failed.is_some() {
        parts.push(badge("unreadable"));
    } else if r.loading.is_some() {
        parts.push(64.);
    }
    if let Some(p) = &r.pr {
        let mut w = 9. + 4. + tw(window, state_word(&p.state), SM, FontWeight::NORMAL);
        let tag = |s: &str| 4. + 8. + tw(window, s, XS, FontWeight::MEDIUM);
        if p.conflicts {
            w += tag("conflicts");
        } else if p.behind {
            w += tag("behind");
        }
        if p.restack {
            w += tag("restack");
        }
        if p.checks.is_some() {
            w += 4. + 14.;
        }
        parts.push(w);
    }
    if r.worktree {
        parts.push(tw(window, "uncommitted", SM, FontWeight::NORMAL));
    }
    parts.iter().sum::<f32>() + 8. * parts.len().saturating_sub(1) as f32
}

/// What a row's next action takes: a small button, its glyph and words.
fn next_width(r: &RowItem, method: bool, window: &Window) -> f32 {
    let w = |s: &str, glyph: f32| 26. + tw(window, s, MD, FontWeight::MEDIUM) + if glyph > 0. { 8. + glyph } else { 0. };
    match (r.next, r.pr_id.is_some()) {
        (Some(Next::Merge), true) if method => w("Merge when ready", 14.),
        (Some(Next::Cleanup), true) => w("Clean up", 14.),
        (Some(Next::Checkout), true) => w("Review in a worktree", 14.),
        (Some(Next::Cleanup), _) | (None, _) => 0.,
        (Some(Next::Checkout), _) => w("Open it", 13.),
        _ => w("Review it", 13.),
    }
}

fn widths(rows: &[RowItem], method: bool, window: &Window) -> Cols {
    let mut c = Cols::default();
    for r in rows {
        c.meta = c.meta.max(meta_width(r, window));
        c.when = c.when.max(tw(window, &r.when, SM, FontWeight::NORMAL));
        c.next = c.next.max(next_width(r, method, window));
    }
    c
}

// The parts every item is made of

/// A card's face (.card): the surface, its edge, its corners, a hairline shadow.
fn card(t: &Theme) -> Div {
    div()
        .bg(t.surface)
        .border_1()
        .border_color(t.border)
        .rounded(u(RADIUS_L))
        .shadow(vec![BoxShadow {
            color: t.shadow1,
            offset: point(px(0.), px(1.)),
            blur_radius: px(2.),
            spread_radius: px(0.),
            inset: false,
        }])
}

/// A pill of words in a tone (.badge).
fn badge(text: impl Into<SharedString>, tone: Option<&str>, t: &Theme) -> Div {
    let (fg, bg) = match tone {
        Some("blue") => (t.accent, t.accent_soft),
        Some("green") => (t.green, t.green_soft),
        Some("red") => (t.red, t.red_soft),
        Some("amber") => (t.amber, t.amber_soft),
        Some("purple") => (t.purple, t.purple_soft),
        _ => (t.fg2, t.hover),
    };
    ui::badge(text, fg, bg).font_features(FontFeatures(Arc::new(vec![("tnum".into(), 1)])))
}

/// A review's lines added and taken out, as one badge.
fn lines_badge(s: &Stats, t: &Theme) -> Div {
    div()
        .h(u(22.))
        .px(u(8.))
        .flex()
        .items_center()
        .gap(u(4.))
        .rounded_full()
        .bg(t.hover)
        .text_size(u(SM))
        .font_weight(FontWeight::MEDIUM)
        .font_features(FontFeatures(Arc::new(vec![("tnum".into(), 1)])))
        .child(div().text_color(t.green).child(format!("+{}", s.added)))
        .child(div().text_color(t.red).child(format!("−{}", s.removed)))
}

/// A skeleton where numbers will be: it brightens while its review is read, shimmering.
fn skeleton(id: ElementId, reading: bool, t: &Theme) -> AnyElement {
    let (a, b) = (t.hover, t.active);
    div()
        .w(u(64.))
        .h(u(20.))
        .flex_none()
        .rounded_full()
        .opacity(if reading { 1. } else { 0.5 })
        .with_animation(
            id,
            Animation::new(Duration::from_millis(1400)).repeat().with_max_fps(AMBIENT),
            move |el, p| el.bg(theme::mix(b, a, 0.5 + 0.5 * (p * std::f32::consts::TAU).cos())),
        )
        .into_any_element()
}

/// A PR's checks as one glyph: a tick when all pass, a cross when one fails, a pulsing dot while one runs (Prs.tsx#CheckDot).
fn check_dot(id: &str, state: &str, words: String, t: &Theme) -> AnyElement {
    let base = div()
        .id(ElementId::Name(format!("{id}·chk").into()))
        .relative()
        .size(u(14.))
        .flex_none()
        .rounded_full()
        .flex()
        .items_center()
        .justify_center()
        .tooltip(move |_, cx| ui::tooltip(words.clone().into(), cx));
    match state {
        "pass" => base
            .bg(t.green_fill)
            .child(ui::icon("check", 10., gpui::white()))
            .into_any_element(),
        "fail" => base.bg(t.red_fill).child(ui::icon("x", 10., gpui::white())).into_any_element(),
        _ => {
            let fill = t.amber_fill;
            base.child(div().size(u(6.)).rounded_full().bg(fill))
                .child(div().absolute().size(u(6.)).rounded_full().bg(fill).with_animation(
                    ElementId::Name(format!("{id}·pulse").into()),
                    Animation::new(Duration::from_millis(1400)).repeat().with_max_fps(AMBIENT),
                    |el, p| {
                        let s = 1. - (1. - p).powi(3);
                        el.size(u(6. * (1. + 1.1 * s))).opacity(0.7 * (1. - s))
                    },
                ))
                .into_any_element()
        }
    }
}

/// A PR's state as a dot (.pdot): open filled green, a draft dashed, a branch with no PR a blue ring, merged purple, closed a red ring.
fn state_dot(state: &str, t: &Theme) -> Div {
    let d = div().size(u(9.)).flex_none().rounded_full();
    match state {
        "open" => d.bg(t.green),
        "draft" => d.border(px(1.5)).border_dashed().border_color(t.fg3),
        "local" => d.border(u(2.)).border_color(t.accent),
        "merged" => d.bg(t.purple),
        _ => d.border(u(2.)).border_color(t.red),
    }
}

/// A small tag beside a PR's state (.ptag): conflicts in red, behind or restack in amber.
fn ptag(text: &str, red: bool, t: &Theme) -> Div {
    let (fg, bg) = if red { (t.red, t.red_soft) } else { (t.amber, t.amber_soft) };
    div()
        .h(u(16.))
        .px(u(4.))
        .flex()
        .items_center()
        .rounded_full()
        .bg(bg)
        .text_color(fg)
        .text_size(u(XS))
        .font_weight(FontWeight::MEDIUM)
        .child(text.to_string())
}

/// The hover and press a control remembers between frames.
#[derive(Default)]
struct Touch {
    hover: bool,
    press: bool,
}

/// What a row's next button looks like: a bordered button, tinted for a merge (purple) or a worktree (blue), or ghost for a clean-up.
#[derive(Clone, Copy, PartialEq)]
enum Look {
    Plain,
    Tint(Hsla, Hsla),
    Ghost,
}

/// A row's next action (.ix-go): it lifts a pixel under the pointer and gives under a press, its fill easing in; its arrow nudges on,
/// a broom sweeps.
#[derive(IntoElement)]
struct Go {
    id: ElementId,
    label: SharedString,
    lead: Option<Glyph>,
    arrow: bool,
    look: Look,
    tip: Option<SharedString>,
    click: Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>,
}

impl RenderOnce for Go {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = theme::current(window, cx);
        let touch = window.use_keyed_state(self.id.clone(), cx, |_, _| Touch::default());
        let (hover, press) = {
            let s = touch.read(cx);
            (s.hover, s.press)
        };
        let (fg, edge, edge_on, fill_on) = match self.look {
            Look::Plain => (t.fg, t.border, t.border2, t.hover),
            Look::Tint(c, soft) => (c, theme::mix(c, t.border, 0.4), c, soft),
            Look::Ghost => (
                if hover { t.fg } else { t.fg2 },
                theme::fade(t.border, 0.),
                theme::fade(t.border, 0.),
                t.hover,
            ),
        };
        let rest = if self.look == Look::Ghost {
            theme::fade(t.hover, 0.)
        } else {
            t.surface
        };
        let (h1, h2, h3) = (touch.clone(), touch.clone(), touch.clone());
        let click = self.click.clone();
        let deg = if self.lead == Some(Glyph::Broom) && hover && !cx.reduce_motion() {
            -14.
        } else {
            0.
        };
        div()
            .id(self.id.clone())
            .relative()
            .flex_none()
            .h(u(28.))
            .px(u(12.))
            .flex()
            .items_center()
            .justify_center()
            .gap(u(8.))
            .rounded(u(RADIUS_S))
            .border_1()
            .text_color(fg)
            .text_size(u(MD))
            .font_weight(FontWeight::MEDIUM)
            .whitespace_nowrap()
            .cursor_pointer()
            .when_some(self.lead, |d, g| {
                d.child(div().flex_none().with_spring(
                    ElementId::Name(format!("{:?}·sweep", self.id).into()),
                    SpringAnimation::new(SPRING).to(deg),
                    move |el, a| el.child(glyph_turned(g, 14., fg, a, (12., 4.8))),
                ))
            })
            .child(self.label)
            .when(self.arrow, |d| {
                d.child(div().relative().flex_none().child(ui::icon("arrow", 13., fg)).with_spring(
                    ElementId::Name(format!("{:?}·nudge", self.id).into()),
                    SpringAnimation::new(SPRING).to(if hover { 2. } else { 0. }),
                    |el, x| el.left(u(x)),
                ))
            })
            .when_some(self.tip, |d, tip| d.tooltip(move |_, cx| ui::tooltip(tip.clone(), cx)))
            .on_hover(move |on, _, cx| {
                h1.update(cx, |s, cx| {
                    s.hover = *on;
                    s.press &= *on;
                    cx.notify();
                })
            })
            .on_mouse_down(MouseButton::Left, move |_, _, cx| {
                h2.update(cx, |s, cx| (s.press = true, cx.notify()).1)
            })
            .on_mouse_up(MouseButton::Left, move |_, _, cx| {
                h3.update(cx, |s, cx| (s.press = false, cx.notify()).1)
            })
            .on_click(move |e, w, cx| {
                cx.stop_propagation();
                click(e, w, cx)
            })
            .with_spring(
                ElementId::Name(format!("{:?}·touch", self.id).into()),
                SpringAnimation::new(SNAP).to(if press {
                    2.
                } else if hover {
                    1.
                } else {
                    0.
                }),
                move |el, p: f32| {
                    let fill = if p <= 1. {
                        theme::mix(fill_on, rest, p.clamp(0., 1.))
                    } else {
                        fill_on
                    };
                    let edge = theme::mix(edge_on, edge, p.clamp(0., 1.));
                    // Up a pixel under the pointer, down half of one under a press
                    let y = if p <= 1. { -p } else { -1. + 1.5 * (p - 1.) };
                    el.bg(fill).border_color(edge).top(px(y))
                },
            )
    }
}

/// The web app's ease-smooth-out, 0 to 1 over `ms` milliseconds since `at`, after `delay`.
fn eased(at: Option<&Instant>, delay: f32, ms: f32) -> f32 {
    let Some(at) = at else { return 1. };
    let p = ((at.elapsed().as_secs_f32() * 1000. - delay) / ms).clamp(0., 1.);
    crate::views::bell::smooth_out(p)
}

impl Page {
    /// Every item but the hero sits in the page's column, 1240 wide at most; beside the right column when there is room.
    fn column(&self, left: bool, el: impl IntoElement) -> Div {
        div().w_full().flex().justify_center().child(
            div()
                .w_full()
                .max_w(u(1240.))
                .px(u(16.))
                .when(left && self.two, |d| d.pr(u(16. + 340. + 24.)))
                .child(el),
        )
    }

    fn item(&self, ix: usize, window: &mut Window, cx: &mut App) -> AnyElement {
        let t = &self.t;
        match &self.items[ix] {
            Item::Hero(h) => self.hero(h),
            Item::Stats(s) => self.column(false, self.stats(s)).pt(u(36.)).pb(u(28.)).into_any_element(),
            Item::NextHead => self
                .column(
                    true,
                    div()
                        .flex()
                        .items_center()
                        .gap(u(12.))
                        .mb(u(12.))
                        .child(div().text_size(u(LG)).font_weight(FontWeight::SEMIBOLD).child("What's next"))
                        .when(window.viewport_size().width.as_f32() / theme::zoom() > 900., |d| {
                            d.child(
                                div()
                                    .ml_auto()
                                    .truncate()
                                    .text_color(t.fg3)
                                    .text_size(u(MD))
                                    .child("every branch, worktree and PR, by whose move it waits on"),
                            )
                        }),
                )
                .into_any_element(),
            Item::Head { section, n, open, first } => {
                let (title, about) = section_words(*section);
                let (ix_c, soft) = tone(*section, t);
                let me = self.me.clone();
                let s = *section;
                let pop = eased(self.counts.get(section), 0., 350.);
                if pop < 1. {
                    window.request_animation_frame();
                }
                let narrow = window.viewport_size().width.as_f32() / theme::zoom() <= 900.;
                let head = div()
                    .id(ElementId::Name(format!("ix-head-{s:?}").into()))
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .min_w_0()
                    .px(u(16.))
                    .py(u(12.))
                    .bg(t.surface)
                    .border_t_1()
                    .border_x_1()
                    .border_color(t.border)
                    .rounded_t(u(RADIUS_L))
                    .when(*open, |d| d.border_b_1())
                    .when(!*open, |d| d.border_b_1().rounded_b(u(RADIUS_L)))
                    .cursor_pointer()
                    .hover(|st| st.bg(t.bg2))
                    .on_click(move |_, _, cx| me.update(cx, |o, cx| o.toggle(s, cx)))
                    .child(section_dot(s, ix_c))
                    .child(div().flex_none().font_weight(FontWeight::SEMIBOLD).child(title))
                    .child(
                        div()
                            .flex_none()
                            .min_w(u(20.))
                            .h(u(20.))
                            .px(u(4.))
                            .flex()
                            .items_center()
                            .justify_center()
                            .rounded_full()
                            .bg(soft)
                            .text_color(if s == Section::Writing { t.fg2 } else { ix_c })
                            .text_size(u(SM))
                            .font_weight(FontWeight::SEMIBOLD)
                            .opacity(pop)
                            .child(n.to_string()),
                    )
                    .when(!narrow, |d| {
                        d.child(div().min_w_0().flex_1().truncate().text_color(t.fg3).text_size(u(MD)).child(about))
                    })
                    .when(narrow, |d| d.child(div().flex_1()))
                    .child(div().flex_none().child(chevron(
                        match s {
                            Section::Yours => "ix-yours",
                            Section::Agent => "ix-agent",
                            Section::Merge => "ix-merge",
                            Section::Writing => "ix-writing",
                            Section::Merged => "ix-merged",
                        },
                        *open,
                        t.fg3,
                    )));
                self.column(true, head).when(!*first, |d| d.pt(u(12.))).into_any_element()
            }
            Item::Row(r) => {
                let el = self.row(r, window, cx);
                match self.folding.get(&r.section).filter(|f| f.0.elapsed() < FOLD) {
                    Some(&(at, closing)) if !cx.reduce_motion() => {
                        let h = self.row_h.get(&r.id).copied();
                        div()
                            .overflow_hidden()
                            .child(el)
                            .with_animation(
                                ElementId::Name(format!("ix-fold·{:?}{}·{closing}", r.section, r.id).into()),
                                Animation::new(FOLD.saturating_sub(at.elapsed())).with_easing(gpui::ease_out_quint()),
                                move |d, p| {
                                    let k = if closing { 1. - p } else { p };
                                    match h {
                                        Some(h) => d.h(h * k),
                                        None => d.max_h(u(120. * k)),
                                    }
                                    .opacity(k)
                                },
                            )
                            .into_any_element()
                    }
                    _ => el,
                }
            }
            Item::Quiet => self
                .column(
                    true,
                    card(t)
                        .p(u(20.))
                        .text_color(t.fg2)
                        .child("Nothing waits on anyone: no branch, worktree or PR has work of its own."),
                )
                .into_any_element(),
            Item::Empty(list) => self
                .column(
                    true,
                    div()
                        .flex()
                        .flex_wrap()
                        .items_center()
                        .gap_x(u(12.))
                        .gap_y(u(8.))
                        .px(u(4.))
                        .text_color(t.fg3)
                        .text_size(u(MD))
                        .child("Empty now:")
                        .children(list.iter().map(|s| {
                            div()
                                .flex()
                                .items_center()
                                .gap(u(8.))
                                .child(div().size(u(8.)).rounded_full().bg(tone(*s, t).0).opacity(0.5))
                                .child(section_words(*s).0)
                        })),
                )
                .pt(u(12.))
                .into_any_element(),
            Item::Lanes => self.column(true, self.lanes.clone()).pt(u(16.)).into_any_element(),
            Item::CommitsHead(on) => self
                .column(
                    true,
                    div()
                        .flex()
                        .items_center()
                        .gap(u(12.))
                        .mb(u(12.))
                        .child(div().text_size(u(LG)).font_weight(FontWeight::SEMIBOLD).child("Recent commits"))
                        .child(div().ml_auto().text_color(t.fg3).text_size(u(MD)).child(format!("on {on}"))),
                )
                .pt(u(16.))
                .into_any_element(),
            Item::Commit(c) => self.commit(c, window),
            Item::Health(h) => self.column(false, self.health(h)).pt(u(16.)).into_any_element(),
            Item::Atlas(lit) => self.column(false, self.atlas(lit.clone())).pt(u(16.)).into_any_element(),
            Item::End => div().h(u(80.)).into_any_element(),
        }
    }

    fn go(&self, r: Route) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static + use<> {
        let ws = self.ws.clone();
        move |_, _, cx| ws.update(cx, |w, cx| w.go(r.clone(), cx))
    }

    fn hero(&self, h: &HeroItem) -> AnyElement {
        let t = &self.t;
        let lead = h.lead.clone();
        let atlas = Route {
            view: View::Docs,
            entry: lead.as_ref().map(|l| l.0.clone()),
            ..Default::default()
        };
        let grid = t.grid;
        div()
            .w_full()
            .relative()
            .bg(t.bg2)
            .border_b_1()
            .border_color(t.border)
            .overflow_hidden()
            .child(
                // The grid behind, fading out from the top left (.hero::before)
                canvas(
                    |_, _, _| {},
                    move |b, _, window, _| {
                        let (w, hgt) = (b.size.width.as_f32(), b.size.height.as_f32());
                        let cell = u(44.).as_f32();
                        let (cx0, rx, ry) = (0.2 * w, 0.7 * w, 0.9 * hgt);
                        let mask = |x: f32, y: f32| {
                            let d = ((x - cx0) / rx).hypot(y / ry);
                            ((0.75 - d) / 0.45).clamp(0., 1.)
                        };
                        let line = px(1.);
                        let mut x = cell - 1.;
                        while x < w {
                            let mut y = 0.;
                            while y < hgt {
                                let a = mask(x, y + cell / 2.);
                                if a > 0. {
                                    window.paint_quad(gpui::fill(
                                        gpui::Bounds::new(point(b.origin.x + px(x), b.origin.y + px(y)), size(line, px(cell.min(hgt - y)))),
                                        theme::fade(grid, a),
                                    ));
                                }
                                y += cell;
                            }
                            x += cell;
                        }
                        let mut y = cell - 1.;
                        while y < hgt {
                            let mut x = 0.;
                            while x < w {
                                let a = mask(x + cell / 2., y);
                                if a > 0. {
                                    window.paint_quad(gpui::fill(
                                        gpui::Bounds::new(point(b.origin.x + px(x), b.origin.y + px(y)), size(px(cell.min(w - x)), line)),
                                        theme::fade(grid, a),
                                    ));
                                }
                                x += cell;
                            }
                            y += cell;
                        }
                    },
                )
                .absolute()
                .inset_0(),
            )
            .child(
                div().w_full().flex().justify_center().child(
                    div()
                        .relative()
                        .w_full()
                        .max_w(u(1240.))
                        .pt(u(40.))
                        .pb(u(32.))
                        .px(u(16.))
                        .flex()
                        .flex_wrap()
                        .items_end()
                        .gap(u(24.))
                        .child(
                            div()
                                .min_w_0()
                                .child(
                                    div()
                                        .text_size(u(XXXL))
                                        .line_height(relative(1.1))
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .child(h.name.clone()),
                                )
                                .child(
                                    div()
                                        .mt(u(12.))
                                        .flex()
                                        .flex_wrap()
                                        .items_center()
                                        .gap(u(16.))
                                        .text_color(t.fg2)
                                        .text_size(u(BASE))
                                        .child(
                                            div()
                                                .flex()
                                                .items_center()
                                                .gap(u(8.))
                                                .child(ui::icon("branch", 15., t.fg2))
                                                .child(
                                                    div()
                                                        .font_family(theme::MONO)
                                                        .text_size(u(MD))
                                                        .child(h.branch.clone().unwrap_or_else(|| "detached".into())),
                                                )
                                                .child(
                                                    div()
                                                        .font_family(theme::MONO)
                                                        .text_size(u(MD))
                                                        .text_color(t.fg3)
                                                        .child(h.rev.clone()),
                                                )
                                                .when(h.dirty, |d| d.child(badge("uncommitted changes", Some("amber"), t))),
                                        )
                                        .child(
                                            div()
                                                .flex()
                                                .items_center()
                                                .gap(u(8.))
                                                .child(ui::icon("book", 15., t.fg2))
                                                .child("root")
                                                .child(match &h.root {
                                                    Some(r) => div().font_family(theme::MONO).text_size(u(MD)).child(r.clone()),
                                                    None => badge("none", Some("amber"), t),
                                                }),
                                        ),
                                ),
                        )
                        .child(
                            div()
                                .ml_auto()
                                .flex()
                                .gap(u(8.))
                                .child(
                                    ui::btn("ov-atlas", ui::Kind::Plain)
                                        .child(ui::icon("orbit", 15., t.fg))
                                        .child("Open the atlas")
                                        .click(self.go(atlas)),
                                )
                                .when_some(lead, |d, (id, label)| {
                                    d.child(
                                        ui::btn("ov-review", ui::Kind::Primary)
                                            .child(format!("Review {label}"))
                                            .child(ui::icon("arrow", 15., t.bg))
                                            .click(self.go(Route {
                                                view: View::Review,
                                                entry: Some(id),
                                                ..Default::default()
                                            })),
                                    )
                                }),
                        ),
                ),
            )
            .into_any_element()
    }

    fn stats(&self, s: &StatsItem) -> AnyElement {
        let t = &self.t;
        let stat = |k: &str, v: Option<usize>, sub: Option<String>, last: bool| {
            div()
                .flex_1()
                .min_w_0()
                .p(u(20.))
                .when(!last, |d| d.border_r_1().border_color(t.border))
                .child(div().text_color(t.fg2).text_size(u(MD)).child(k.to_string()))
                .child(
                    div()
                        .mt(u(4.))
                        .flex()
                        .items_baseline()
                        .text_size(u(XXL))
                        .font_weight(FontWeight::SEMIBOLD)
                        .font_features(FontFeatures(Arc::new(vec![("tnum".into(), 1)])))
                        .child(v.map_or_else(|| "\u{a0}".to_string(), ui::fmt))
                        .when_some(sub, |d, sub| {
                            d.child(
                                div()
                                    .ml(u(4.))
                                    .text_size(u(MD))
                                    .font_weight(FontWeight::NORMAL)
                                    .text_color(t.fg3)
                                    .child(sub),
                            )
                        }),
                )
        };
        card(t)
            .flex()
            .child(stat("Tree docs", Some(s.docs), s.reached.map(|r| format!("{r} reached")), false))
            .child(stat("Nodes", s.facts.map(|f| f.0), None, false))
            .child(stat(
                "Code references",
                s.facts.map(|f| f.1),
                s.facts.map(|f| format!("{} files", f.2)),
                false,
            ))
            .child(stat(
                "Open changes",
                Some(s.open),
                (s.commits > 0).then(|| format!("+ {} commits", s.commits)),
                true,
            ))
            .into_any_element()
    }

    fn row(&self, r: &RowItem, window: &mut Window, cx: &mut App) -> AnyElement {
        let t = &self.t;
        let (ix_c, _) = tone(r.section, t);
        let key = {
            let mut h = DefaultHasher::new();
            (r.section as u8, &r.id).hash(&mut h);
            h.finish()
        };
        let touch = window.use_keyed_state(("ix-row", key as usize), cx, |_, _| false);
        let hover = *touch.read(cx);
        let still = cx.reduce_motion();
        // Rows rise in one after another; a why that changed fades in; numbers that came fade in
        let rise = if still {
            1.
        } else {
            eased(self.born.get(&r.id), r.i.min(12) as f32 * 20., 350.)
        };
        let why = if still { 1. } else { eased(self.whys.get(&r.id), 0., 250.) };
        let landed = if still { 1. } else { eased(self.landed.get(&r.id), 0., 250.) };
        if rise < 1. || why < 1. || landed < 1. {
            window.request_animation_frame();
        }
        let open_route = match &r.entry {
            Some(e) => Route {
                view: View::Review,
                entry: Some(e.clone()),
                ..Default::default()
            },
            None => Route {
                view: View::Prs,
                pr: r.pr_id.clone(),
                ..Default::default()
            },
        };
        let tip: SharedString = if r.entry.is_some() {
            format!("Open the review of {}", r.name).into()
        } else {
            "Open it in the PR atlas".into()
        };
        let cols = self.cols.get(&r.section).copied().unwrap_or_default();
        let icon_c = if r.section == Section::Writing { t.fg3 } else { ix_c };
        let lead = match r.icon {
            Icon::Branch => ui::icon("branch", 14., t.fg2).into_any_element(),
            Icon::Worktree => ui::icon("worktree", 14., t.fg2).into_any_element(),
            Icon::Commit => ui::icon("commit", 14., t.fg2).into_any_element(),
            Icon::Merged => glyph(Glyph::Merge, 14., t.fg2).into_any_element(),
        };
        let lead_hot = match r.icon {
            Icon::Branch => ui::icon("branch", 14., icon_c).into_any_element(),
            Icon::Worktree => ui::icon("worktree", 14., icon_c).into_any_element(),
            Icon::Commit => ui::icon("commit", 14., icon_c).into_any_element(),
            Icon::Merged => glyph(Glyph::Merge, 14., icon_c).into_any_element(),
        };
        let mut meta: Vec<AnyElement> = vec![];
        if let Some(s) = &r.stats {
            meta.push(lines_badge(s, t).opacity(landed).into_any_element());
            if let Some((k, _)) = s.flags.first() {
                let tone = inbox::KINDS.iter().find(|x| x.0 == *k).map(|x| x.1);
                let words: SharedString = s
                    .flags
                    .iter()
                    .map(|(k, n)| format!("{n} {k}"))
                    .collect::<Vec<_>>()
                    .join(", ")
                    .into();
                meta.push(
                    div()
                        .id(ElementId::Name(format!("ix-flags-{}", r.id).into()))
                        .tooltip(move |_, cx| ui::tooltip(words.clone(), cx))
                        .child(badge(inbox::plural(s.flag_count, "flag", "flags"), tone, t).opacity(landed))
                        .into_any_element(),
                );
            }
        } else if let Some(f) = &r.failed {
            let f: SharedString = f.clone().into();
            meta.push(
                div()
                    .id(ElementId::Name(format!("ix-bad-{}", r.id).into()))
                    .tooltip(move |_, cx| ui::tooltip(f.clone(), cx))
                    .child(badge("unreadable", Some("red"), t))
                    .into_any_element(),
            );
        } else if let Some(reading) = r.loading {
            meta.push(skeleton(ElementId::Name(format!("ix-skel-{}", r.id).into()), reading, t).into_any_element());
        }
        if let Some(p) = &r.pr {
            let title: SharedString = p.title.clone().into();
            meta.push(
                div()
                    .id(ElementId::Name(format!("ix-pr-{}", r.id).into()))
                    .flex()
                    .items_center()
                    .gap(u(4.))
                    .text_color(t.fg2)
                    .text_size(u(SM))
                    .whitespace_nowrap()
                    .tooltip(move |_, cx| ui::tooltip(title.clone(), cx))
                    .child(state_dot(&p.state, t))
                    .child(state_word(&p.state))
                    .when(p.conflicts, |d| d.child(ptag("conflicts", true, t)))
                    .when(!p.conflicts && p.behind, |d| d.child(ptag("behind", false, t)))
                    .when(p.restack, |d| d.child(ptag("restack", false, t)))
                    .when_some(p.checks.clone(), |d, (state, words)| d.child(check_dot(&r.id, &state, words, t)))
                    .into_any_element(),
            );
        }
        if r.worktree {
            meta.push(
                div()
                    .text_color(t.fg3)
                    .text_size(u(SM))
                    .whitespace_nowrap()
                    .child("uncommitted")
                    .into_any_element(),
            );
        }
        let next = self.next(r);
        let (ws, e1) = (self.ws.clone(), r.entry.clone());
        let touch2 = touch.clone();
        let (edge, rim) = (ix_c, t.border);
        let main = div()
            .id(ElementId::Name(format!("ix-main-{}", r.id).into()))
            .flex_1()
            .min_w_0()
            .flex()
            .items_start()
            .gap(u(12.))
            .py(u(12.))
            .pl(u(16.))
            .cursor_pointer()
            .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
            .on_click(self.go(open_route.clone()))
            .child(
                div().size(u(28.)).flex_none().flex().items_center().justify_center().child(
                    div()
                        .flex_none()
                        .rounded_full()
                        .border_1()
                        .bg(t.surface)
                        .flex()
                        .items_center()
                        .justify_center()
                        .child(if hover { lead_hot } else { lead })
                        .with_spring(
                            ElementId::Name(format!("ix-ico-{}", r.id).into()),
                            SpringAnimation::new(SPRING).to(hover),
                            move |el, p| {
                                let s = 28. * (1. + 0.06 * p.0);
                                el.size(u(s)).border_color(theme::mix(edge, rim, p.0.clamp(0., 1.)))
                            },
                        ),
                ),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(u(4.))
                    .child(
                        div()
                            .flex()
                            .items_baseline()
                            .gap(u(8.))
                            .min_w_0()
                            .text_size(u(BASE))
                            .child(
                                div()
                                    .min_w_0()
                                    .truncate()
                                    .font_family(theme::MONO)
                                    .font_weight(FontWeight::MEDIUM)
                                    .child(r.name.clone()),
                            )
                            .when_some(r.number, |d, n| d.child(div().flex_none().text_color(t.fg3).child(format!("#{n}"))))
                            .when_some(r.subject.clone(), |d, s| {
                                d.child(div().flex_1().min_w_0().truncate().text_color(t.fg2).child(s))
                            }),
                    )
                    .child(
                        div()
                            .text_color(if r.section == Section::Writing { t.fg2 } else { ix_c })
                            .text_size(u(MD))
                            .font_weight(FontWeight::MEDIUM)
                            .opacity(why)
                            .child(r.why.clone()),
                    )
                    .when(!r.flows.is_empty(), |d| {
                        d.child(
                            div()
                                .flex()
                                .flex_wrap()
                                .items_center()
                                .gap(u(4.))
                                .text_size(u(SM))
                                .children(r.flows.iter().take(3).map(|f| chip(f, t)))
                                .when(r.flows.len() > 3, |d| {
                                    d.child(div().text_color(t.fg3).child(format!("+{}", r.flows.len() - 3)))
                                }),
                        )
                    }),
            );
        // Narrow, a row wraps: its name and why on a line of their own, then what it says, when, and what it offers
        let narrow = window.viewport_size().width.as_f32() / theme::zoom() <= 900.;
        let cols = if narrow { Cols::default() } else { cols };
        let row = div()
            .id(ElementId::Name(format!("ix-row-{}", r.id).into()))
            .relative()
            .flex()
            .items_center()
            .gap(u(12.))
            .pr(u(16.))
            .when(narrow, |d| d.flex_wrap().gap_y(u(8.)).pb(u(12.)))
            .border_x_1()
            .border_color(t.border)
            .when(!r.last, |d| d.border_b_1())
            .when(r.last, |d| d.border_b_1().rounded_b(u(RADIUS_L)))
            .on_hover(move |on, _, cx| {
                touch2.update(cx, |h, cx| {
                    *h = *on;
                    cx.notify()
                });
                match &e1 {
                    Some(e) if *on => inbox::rest(&ws, e, cx),
                    _ => inbox::leave(cx),
                }
            })
            .child(
                // The section's edge, sliding in under the pointer
                div().absolute().left_0().w(u(3.)).bg(ix_c).with_spring(
                    ElementId::Name(format!("ix-edge-{}", r.id).into()),
                    SpringAnimation::new(SPRING).to(hover),
                    |el, p| {
                        let s = p.0.clamp(0., 1.);
                        el.top(relative((1. - s) / 2.)).bottom(relative((1. - s) / 2.))
                    },
                ),
            )
            .child(main.when(narrow, |d| d.w_full().flex_none().pb(u(2.))))
            .child(
                div()
                    .flex_none()
                    .when(narrow, |d| d.ml(u(56.)))
                    .min_w(u(cols.meta))
                    .flex()
                    .items_center()
                    .justify_end()
                    .gap(u(8.))
                    .children(meta),
            )
            .child(
                div()
                    .flex_none()
                    .min_w(u(cols.when))
                    .flex()
                    .justify_end()
                    .whitespace_nowrap()
                    .text_color(t.fg3)
                    .text_size(u(SM))
                    .child(r.when.clone()),
            )
            .child(
                div()
                    .flex_none()
                    .when(narrow, |d| d.ml_auto())
                    .min_w(u(cols.next))
                    .flex()
                    .justify_end()
                    .children(next),
            )
            .with_spring(
                ElementId::Name(format!("ix-bg-{}", r.id).into()),
                SpringAnimation::new(SNAP).to(hover),
                {
                    let (a, b) = (t.surface, t.bg2);
                    move |el, p| el.bg(theme::mix(b, a, p.0.clamp(0., 1.)))
                },
            );
        self.column(true, div().opacity(rise).relative().top(u(4. * (1. - rise))).child(row))
            .into_any_element()
    }

    /// What a row offers next, each through the PR side's confirm (views/actions.rs#ask): else its review.
    fn next(&self, r: &RowItem) -> Option<AnyElement> {
        let t = &self.t;
        let ask = |a: Action, pr: String, ws: Entity<Workspace>| -> Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)> {
            Rc::new(move |_, window, cx| actions::ask(a, &pr, &ws, window, cx))
        };
        let id = |k: &str| ElementId::Name(format!("ix-go-{k}-{}", r.id).into());
        match (r.next, r.pr_id.clone()) {
            (Some(Next::Merge), Some(pr)) if self.method => Some(
                Go {
                    id: id("merge"),
                    label: "Merge when ready".into(),
                    lead: Some(Glyph::Merge),
                    arrow: false,
                    look: Look::Tint(t.purple, t.purple_soft),
                    tip: Some("GitHub merges it once its checks and reviews allow, after a look at exactly what it does".into()),
                    click: ask(Action::Merge, pr, self.ws.clone()),
                }
                .into_any_element(),
            ),
            (Some(Next::Cleanup), Some(pr)) => Some(
                Go {
                    id: id("clean"),
                    label: "Clean up".into(),
                    lead: Some(Glyph::Broom),
                    arrow: false,
                    look: Look::Ghost,
                    tip: Some("Delete its branch here, and its worktree, after a look at exactly what goes".into()),
                    click: ask(Action::Cleanup, pr, self.ws.clone()),
                }
                .into_any_element(),
            ),
            (Some(Next::Checkout), Some(pr)) => Some(
                Go {
                    id: id("worktree"),
                    label: "Review in a worktree".into(),
                    lead: None,
                    arrow: false,
                    look: Look::Tint(t.accent, t.accent_soft),
                    tip: Some("Check it out with gh pr checkout in a worktree of its own, then review it like a branch here".into()),
                    click: ask(Action::Checkout, pr, self.ws.clone()),
                }
                .into_any_element(),
            )
            .map(|el| div().flex().items_center().child(el).into_any_element()),
            (None | Some(Next::Cleanup), _) => None,
            (next, _) => {
                let route = match &r.entry {
                    Some(e) => Route {
                        view: View::Review,
                        entry: Some(e.clone()),
                        ..Default::default()
                    },
                    None => Route {
                        view: View::Prs,
                        pr: r.pr_id.clone(),
                        ..Default::default()
                    },
                };
                let go = self.go(route);
                Some(
                    Go {
                        id: id("open"),
                        label: if next == Some(Next::Checkout) { "Open it" } else { "Review it" }.into(),
                        lead: None,
                        arrow: true,
                        look: Look::Plain,
                        tip: None,
                        click: Rc::new(go),
                    }
                    .into_any_element(),
                )
            }
        }
    }

    fn commit(&self, c: &CommitItem, window: &mut Window) -> AnyElement {
        let t = &self.t;
        let rise = eased(self.landed.get(&c.id), 0., 250.);
        if rise < 1. {
            window.request_animation_frame();
        }
        let mut meta: Vec<AnyElement> = vec![];
        if let Some(s) = &c.stats {
            if let Some((turn, state, why)) = &c.turn {
                meta.push(turn_pill(&c.id, *turn, *state, why, t).into_any_element());
            }
            if s.flows > 0 {
                meta.push(badge(inbox::plural(s.flows, "flow", "flows"), Some("blue"), t).into_any_element());
            }
            meta.push(lines_badge(s, t).into_any_element());
            for (k, n) in &s.flags {
                let (tone, about) = inbox::KINDS.iter().find(|x| x.0 == *k).map(|x| (x.1, x.2)).unwrap_or(("", ""));
                let about: SharedString = about.into();
                meta.push(
                    div()
                        .id(ElementId::Name(format!("cm-{}-{k}", c.id).into()))
                        .tooltip(move |_, cx| ui::tooltip(about.clone(), cx))
                        .child(badge(format!("{n} {k}"), Some(tone), t))
                        .into_any_element(),
                );
            }
            if s.flag_count == 0 {
                meta.push(
                    badge("clean", Some("green"), t)
                        .child(ui::icon("check", 11., t.green))
                        .flex_row_reverse()
                        .into_any_element(),
                );
            }
        } else if let Some(f) = &c.failed {
            let f: SharedString = f.clone().into();
            meta.push(
                div()
                    .id(ElementId::Name(format!("cm-bad-{}", c.id).into()))
                    .tooltip(move |_, cx| ui::tooltip(f.clone(), cx))
                    .child(badge("unreadable", Some("red"), t))
                    .into_any_element(),
            );
        } else {
            meta.push(skeleton(ElementId::Name(format!("cm-skel-{}", c.id).into()), c.loading.unwrap_or(false), t).into_any_element());
        }
        let ws = self.ws.clone();
        let id = c.id.clone();
        let row = div()
            .id(ElementId::Name(format!("cm-{}", c.id).into()))
            .flex()
            .items_center()
            .gap(u(16.))
            .px(u(20.))
            .py(u(16.))
            .bg(t.surface)
            .border_x_1()
            .border_color(t.border)
            .when(!c.last, |d| d.border_b_1())
            .when(c.last, |d| d.border_b_1().rounded_b(u(RADIUS_L)))
            .cursor_pointer()
            .hover(|s| s.bg(t.bg2))
            .on_hover(move |on, _, cx| if *on { inbox::rest(&ws, &id, cx) } else { inbox::leave(cx) })
            .on_click(self.go(Route {
                view: View::Review,
                entry: Some(c.id.clone()),
                ..Default::default()
            }))
            .child(
                div()
                    .size(u(28.))
                    .flex_none()
                    .rounded_full()
                    .border_1()
                    .border_color(t.border)
                    .bg(t.surface)
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(ui::icon("commit", 14., t.fg2)),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .truncate()
                            .font_family(theme::MONO)
                            .text_size(u(BASE))
                            .font_weight(FontWeight::MEDIUM)
                            .child(c.label.clone()),
                    )
                    .child(
                        div()
                            .mt(u(2.))
                            .truncate()
                            .text_color(t.fg2)
                            .text_size(u(MD))
                            .child(match &c.author {
                                Some(a) => format!("{} · {a}", c.subject),
                                None => c.subject.clone(),
                            }),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .justify_end()
                    .gap(u(8.))
                    .opacity(rise)
                    .children(meta),
            )
            .child(
                div()
                    .min_w(u(56.))
                    .flex()
                    .justify_end()
                    .text_color(t.fg3)
                    .text_size(u(SM))
                    .child(c.when.clone()),
            );
        let first = matches!(self.items.iter().position(|i| matches!(i, Item::Commit(x) if x.id == c.id)), Some(ix) if ix > 0 && matches!(self.items[ix - 1], Item::CommitsHead(_)));
        self.column(true, row.when(first, |d| d.border_t_1().rounded_t(u(RADIUS_L))))
            .into_any_element()
    }

    fn health(&self, h: &HealthItem) -> AnyElement {
        let t = &self.t;
        let row = |ok: bool, warn: bool, title: String, words: String, last: bool| {
            let (glyph, color) = if ok {
                ("check", t.green)
            } else if warn {
                ("info", t.amber)
            } else {
                ("alert", t.red)
            };
            div()
                .flex()
                .items_start()
                .gap(u(12.))
                .py(u(12.))
                .when(!last, |d| d.border_b_1().border_dashed().border_color(t.border))
                .child(div().mt(u(2.)).child(ui::icon(glyph, 16., color)))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .child(div().font_weight(FontWeight::MEDIUM).child(title))
                        .child(div().mt(u(2.)).text_color(t.fg2).text_size(u(MD)).child(words)),
                )
        };
        let f = h.facts.clone().unwrap_or_default();
        card(t)
            .child(
                div()
                    .px(u(20.))
                    .pt(u(20.))
                    .pb(u(6.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .child("Health"),
            )
            .child(
                div()
                    .px(u(20.))
                    .pb(u(20.))
                    .flex()
                    .flex_col()
                    .gap(px(2.))
                    .child(row(
                        h.root.is_some(),
                        false,
                        if h.root.is_some() {
                            "Root tree".into()
                        } else {
                            "No root tree".into()
                        },
                        match &h.root {
                            Some(r) => format!("{r} reaches {} of {}.", f.reached, inbox::plural(h.docs, "tree doc", "tree docs")),
                            None => "Add docs/index.md that attaches every flow, so reach can be checked.".into(),
                        },
                        false,
                    ))
                    .child(row(
                        f.loose.is_empty(),
                        false,
                        if f.loose.is_empty() {
                            "Every doc is reachable".into()
                        } else {
                            format!("{} the root can't reach", inbox::plural(f.loose.len(), "doc", "docs"))
                        },
                        if f.loose.is_empty() {
                            "Every tree doc hangs under the root tree.".into()
                        } else {
                            f.loose.join(", ")
                        },
                        false,
                    ))
                    .child(row(
                        f.overlaps.is_empty(),
                        true,
                        if f.overlaps.is_empty() {
                            "No overlapping changes".into()
                        } else {
                            format!(
                                "{} changed in more than one place",
                                inbox::plural(f.overlaps.len(), "flow", "flows")
                            )
                        },
                        if f.overlaps.is_empty() {
                            "No two branches or worktrees change the same tree doc.".into()
                        } else {
                            f.overlaps
                                .iter()
                                .map(|o| format!("{} ({})", o.path, o.variants))
                                .collect::<Vec<_>>()
                                .join(", ")
                        },
                        true,
                    )),
            )
            .into_any_element()
    }

    /// The atlas's card: lit by the change you'd review next, its small atlas drawn still.
    fn atlas(&self, lit: Option<String>) -> AnyElement {
        let t = &self.t;
        let lead = self.items.iter().find_map(|i| match i {
            Item::Hero(h) => h.lead.clone(),
            _ => None,
        });
        let route = Route {
            view: View::Docs,
            entry: lead.map(|l| l.0),
            ..Default::default()
        };
        card(t)
            .overflow_hidden()
            .child(
                div()
                    .px(u(20.))
                    .pt(u(20.))
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .child(div().font_weight(FontWeight::SEMIBOLD).child("Atlas"))
                    .child(
                        div()
                            .text_color(t.fg3)
                            .text_size(u(SM))
                            .child(lit.map(|l| format!("lit by {l}")).unwrap_or_default()),
                    )
                    .child(
                        div().ml_auto().child(
                            ui::btn("ov-atlas-open", ui::Kind::Ghost)
                                .small()
                                .child("Open")
                                .child(ui::icon("arrow", 14., t.fg2))
                                .click(self.go(route.clone())),
                        ),
                    ),
            )
            .child(
                div()
                    .id("ov-mini-atlas")
                    .px(u(8.))
                    .pt(u(8.))
                    .pb(u(12.))
                    .cursor_pointer()
                    .on_click(self.go(route))
                    .tooltip(|_, cx| ui::tooltip("Open the atlas".into(), cx))
                    .child(mini_atlas(self.mini.clone(), self.t)),
            )
            .into_any_element()
    }
}

/// The small atlas (Atlas.tsx#MiniAtlas, 220 high): the docs atlas still, drawn to fit.
fn mini_atlas(m: Option<Arc<crate::views::docs::Mini>>, t: Theme) -> impl IntoElement {
    div().w_full().h(u(220.)).children(m.map(|m| {
        canvas(|_, _, _| (), move |b, _, window, _| crate::views::docs::paint_mini(&m, b, &t, window)).size_full()
    }))
}

/// A flow's title as a chip (.chip.link).
fn chip(text: &str, t: &Theme) -> AnyElement {
    div()
        .h(u(20.))
        .px(u(8.))
        .flex()
        .items_center()
        .rounded_full()
        .bg(t.accent_soft)
        .text_color(t.accent)
        .text_size(u(SM))
        .font_weight(FontWeight::MEDIUM)
        .border_1()
        .border_color(theme::fade(t.accent, 0.22))
        .whitespace_nowrap()
        .child(text.to_string())
        .into_any_element()
}

/// A section's dot: your turn's beats, in progress's pulses out, the rest stay.
fn section_dot(s: Section, color: Hsla) -> AnyElement {
    let dot = div().size(u(8.)).flex_none().rounded_full().bg(color);
    match s {
        Section::Yours => dot
            .with_animation(
                "ix-dot-beat",
                Animation::new(Duration::from_millis(1800)).repeat().with_max_fps(AMBIENT),
                |el, p| {
                    let b = (1. - (p * std::f32::consts::TAU).cos()) / 2.;
                    el.opacity(1. - 0.45 * b)
                },
            )
            .into_any_element(),
        Section::Writing => div()
            .relative()
            .size(u(8.))
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .child(dot)
            .child(div().absolute().rounded_full().bg(color).with_animation(
                "ix-dot-pulse",
                Animation::new(Duration::from_millis(1600)).repeat().with_max_fps(AMBIENT),
                |el, p| {
                    let s = 1. - (1. - p).powi(3);
                    el.size(u(8. * (1. + 1.1 * s))).opacity(0.7 * (1. - s))
                },
            ))
            .into_any_element(),
        _ => dot.into_any_element(),
    }
}

/// A change's turn as a small pill (Verdict.tsx#TurnPill, small): coloured by its state, else by whose turn; your turn's dot beats.
fn turn_pill(id: &str, turn: Turn, state: Option<State>, why: &str, t: &Theme) -> AnyElement {
    let word = |x: Turn| match x {
        Turn::Yours => "Your turn",
        Turn::Agent => "Agent's turn",
        Turn::Done => "Done",
    };
    let (fg, bg) = match (state, turn) {
        (Some(State::Changes), _) => (t.red, t.red_soft),
        (Some(State::Approved), _) | (_, Turn::Done) => (t.green, t.green_soft),
        (_, Turn::Agent) => (t.amber, t.amber_soft),
        _ => (t.accent, t.accent_soft),
    };
    let title: SharedString = format!(
        "{}{}: {why}",
        match state {
            Some(State::Approved) => "Approved. ",
            Some(State::Changes) => "Changes requested. ",
            None => "",
        },
        word(turn)
    )
    .into();
    let approved = state == Some(State::Approved);
    div()
        .id(ElementId::Name(format!("turn-{id}").into()))
        .h(u(22.))
        .px(u(8.))
        .flex()
        .items_center()
        .gap(u(8.))
        .rounded_full()
        .bg(bg)
        .text_color(fg)
        .text_size(u(SM))
        .font_weight(FontWeight::MEDIUM)
        .whitespace_nowrap()
        .tooltip(move |_, cx| ui::tooltip(title.clone(), cx))
        .child(if approved {
            ui::icon("check", 11., fg).into_any_element()
        } else if turn == Turn::Yours {
            div()
                .size(u(8.))
                .rounded_full()
                .bg(fg)
                .with_animation(
                    ElementId::Name(format!("turn-beat-{id}").into()),
                    Animation::new(Duration::from_millis(1800)).repeat().with_max_fps(AMBIENT),
                    |el, p| el.opacity(1. - 0.45 * (1. - (p * std::f32::consts::TAU).cos()) / 2.),
                )
                .into_any_element()
        } else {
            div().size(u(8.)).rounded_full().bg(fg).into_any_element()
        })
        .child(if approved { "Approved" } else { word(turn) })
        .into_any_element()
}

impl Render for OverviewView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let two = window.viewport_size().width.as_f32() / theme::zoom() > 1180.;
        let key = (t.dark, two, theme::zoom().to_bits());
        let page = match &self.made {
            Some((page, k)) if !self.dirty && *k == key => page.clone(),
            _ => {
                let made = Instant::now();
                let Some(page) = self.page(window, cx) else {
                    return div().flex_1().bg(t.bg).into_any_element();
                };
                self.relist(&page.items);
                log::info!("overview: {} items made in {:?}", page.items.len(), made.elapsed());
                let page = Rc::new(page);
                self.made = Some((page.clone(), key));
                self.dirty = false;
                page
            }
        };
        self.step(&page, window, cx);
        self.want_mini(&page, cx);
        let two = page.two;
        // The right column beside the inbox: where its row is in the page, less how far the page scrolled
        let head_ix = page.items.iter().position(|i| matches!(i, Item::NextHead));
        let scroll = -self.list.scroll_px_offset_for_scrollbar().y;
        let view = self.list.viewport_bounds();
        if let Some(ix) = head_ix
            && let Some(b) = self.list.bounds_for_item(ix)
        {
            self.head_y = Some(b.top() - view.top() + scroll);
        }
        let right = two.then(|| (page.health.clone(), page.lit.clone()));
        let width = view.size.width;
        let p2 = page.clone();
        let lst = list(self.list.clone(), move |ix, window, cx| p2.item(ix, window, cx)).size_full();
        let mut root = div()
            .id("overview")
            .flex_1()
            .size_full()
            .relative()
            .overflow_hidden()
            .bg(t.bg)
            .line_height(relative(1.5))
            .text_size(u(BASE))
            .child(lst);
        if let (Some((health, lit)), Some(y)) = (right, self.head_y) {
            let col = u(340.);
            let inner = width.min(u(1240.));
            let x = (width - inner) / 2. + inner - u(16.) - col;
            root = root.child(
                div()
                    .absolute()
                    .top(y - scroll)
                    .left(x)
                    .w(col)
                    .flex()
                    .flex_col()
                    .gap(u(16.))
                    .child(page.health(&health))
                    .child(page.atlas(lit)),
            );
        } else if two && self.tries < 3 {
            // Its row not drawn yet: the next frame knows where
            self.tries += 1;
            let me = cx.entity();
            window.on_next_frame(move |_, cx| me.update(cx, |_, cx| cx.notify()));
        }
        // A drag of the scrollbar's thumb follows the pointer anywhere over the page
        let ratio = {
            let (max, view) = (self.list.max_offset_for_scrollbar().y, self.list.viewport_bounds().size.height);
            if view > px(0.) { (view + max) / view } else { 1. }
        };
        root.on_mouse_move(cx.listener(move |o, e: &gpui::MouseMoveEvent, _, cx| {
            if let Some((y0, s0)) = o.drag {
                o.list.set_offset_from_scrollbar(point(px(0.), -(s0 + (e.position.y - y0) * ratio)));
                cx.notify();
            }
        }))
        .on_mouse_up(
            MouseButton::Left,
            cx.listener(|o, _, _, cx| {
                if o.drag.take().is_some() {
                    o.list.scrollbar_drag_ended();
                    cx.notify();
                }
            }),
        )
        .child(self.scrollbar(&t, cx))
        .into_any_element()
    }
}

impl OverviewView {
    /// The page's scrollbar, as the web app's thin one: a thumb in the edge's colour, 3 px in from a 10 px track; dragged, it scrolls.
    fn scrollbar(&mut self, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let max = self.list.max_offset_for_scrollbar().y;
        let view = self.list.viewport_bounds().size.height;
        if max <= px(0.) || view <= px(0.) {
            return div().into_any_element();
        }
        let scroll = -self.list.scroll_px_offset_for_scrollbar().y;
        let thumb = (view * (view / (view + max))).max(u(30.));
        let top = (view - thumb) * (scroll / max).clamp(0., 1.);
        let m3 = cx.entity();
        div()
            .id("ov-scrollbar")
            .absolute()
            .top_0()
            .right_0()
            .bottom_0()
            .w(u(10.))
            .child(
                div()
                    .id("ov-thumb")
                    .absolute()
                    .top(top)
                    .left(u(3.))
                    .w(u(4.))
                    .h(thumb)
                    .rounded_full()
                    .bg(t.border2)
                    .on_mouse_down(MouseButton::Left, move |e, _, cx| {
                        cx.stop_propagation();
                        m3.update(cx, |o, cx| {
                            o.drag = Some((e.position.y, -o.list.scroll_px_offset_for_scrollbar().y));
                            o.list.scrollbar_drag_started();
                            cx.notify();
                        })
                    }),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_items_key_says_what_it_is_and_its_sign_what_it_shows() {
        let a = Item::Head {
            section: Section::Yours,
            n: 2,
            open: true,
            first: true,
        };
        let b = Item::Head {
            section: Section::Yours,
            n: 3,
            open: true,
            first: true,
        };
        assert_eq!(a.key(), b.key());
        assert_ne!(a.sign(), b.sign());
        assert_ne!(Item::Quiet.key(), Item::End.key());
    }
}

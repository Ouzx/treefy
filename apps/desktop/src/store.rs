//! Where a window stands, as the web app's store (apps/local/app/store.ts): the project it shows, the route (view and what it picks),
//! back and forward, the reviews read, your review of each entry (marks, answers, verdict, when you looked, in `.git/treefy/review.json`
//! through the server), the review session's notes, tours, PRs and lanes, toasts and the steps Ctrl or ⌘+Z takes back. Every read
//! goes to the sidecar server on the background executor; a copy the server kept shows at once and the one built behind it replaces it.

use crate::api::{Event, Server, enc, of};
use crate::types::*;
use gpui::{App, AppContext, BorrowAppContext, Context, Entity, Global, SharedString, Task, WeakEntity};
use serde::de::DeserializeOwned;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Default)]
pub enum View {
    #[default]
    Overview,
    Review,
    Wizard,
    Prs,
    Files,
    Docs,
}

impl View {
    pub const ALL: [View; 6] = [View::Overview, View::Review, View::Wizard, View::Prs, View::Files, View::Docs];
    pub fn label(self) -> &'static str {
        match self {
            View::Overview => "Overview",
            View::Review => "Review",
            View::Wizard => "Wizard",
            View::Prs => "PRs",
            View::Files => "Files",
            View::Docs => "Docs",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Mode {
    #[default]
    Split,
    Map,
    Flags,
}

/// Where the app stands: the view, and what it shows (store.ts#Route).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Route {
    pub view: View,
    /// The review entry (review, wizard, atlas, files at a review's side).
    pub entry: Option<String>,
    /// The tree doc shown (review's flow, docs page).
    pub doc: Option<String>,
    /// A node id: in the review's diff tree, or in the docs page's tree.
    pub node: Option<String>,
    /// Review: the selected change's file. Files: the path shown.
    pub file: Option<String>,
    pub hunk: Option<usize>,
    pub mode: Mode,
    pub line: Option<u32>,
    /// Files: a symbol to show.
    pub symbol: Option<String>,
    /// Files: a code search's query.
    pub find: Option<String>,
    pub side: Option<Side>,
    /// Wizard: the step shown, from 0.
    pub step: Option<usize>,
    /// The PRs' atlas: the PR picked, pr:<number> or branch:<name>.
    pub pr: Option<String>,
    /// Review: the branch's commits shown, one (<rev>) or a range (<from>..<to>).
    pub commits: Option<String>,
}

/// A step a press took that a press can take back: what it did, and how to undo it.
pub struct Step {
    pub text: SharedString,
    pub undo: Box<dyn FnOnce(&mut Workspace, &mut Context<Workspace>)>,
}

/// The windows' workspaces, so the server's events reach each one showing that project.
#[derive(Default)]
pub struct Workspaces(pub Vec<WeakEntity<Workspace>>);
impl Global for Workspaces {}

pub struct Workspace {
    pub server: Arc<Server>,
    /// The repos the server serves; the first is the one it started with.
    pub names: Vec<String>,
    pub name: String,
    pub project: Option<Arc<Project>>,
    pub failure: Option<String>,
    pub route: Route,
    back: Vec<Route>,
    forward: Vec<Route>,
    pub reviews: HashMap<String, Arc<Review>>,
    pub loading: HashSet<String>,
    pub errors: HashMap<String, String>,
    /// Your review of each entry.
    pub reviewed: HashMap<String, Reviewed>,
    made: u64,
    writes: Vec<ReviewChange>,
    writing: bool,
    pub sessions: Option<Sessions>,
    pub notes: Vec<Note>,
    pub tours: HashMap<String, Option<Arc<Tour>>>,
    pub prs: Option<Arc<PrGraph>>,
    pub lanes: Option<Arc<Lanes>>,
    pub links: Vec<PrLink>,
    pub toasts: Vec<(u64, SharedString)>,
    steps: Vec<Step>,
    next: u64,
    /// How many changes the server told: whatever else on screen follows them.
    pub changes: u64,
    last_pass: Option<Instant>,
    pass_queued: bool,
    texts: HashMap<String, (Instant, Option<Arc<str>>)>,
    /// The places picked for the review session's next note (lines, a node, a change), as the web app's mentions put them in its composer.
    pub draft: Vec<Anchor>,
    /// What the review session's next note asks of the agent: must-fix, question or fyi; the verdict's "request changes" sets must-fix.
    pub note_kind: Option<String>,
    /// A place a right-click offers to the review session, with the words picked there and where the menu opens (session.rs#mention).
    pub mention: Option<(Anchor, Option<String>, gpui::Point<gpui::Pixels>)>,
    pub palette: bool,
    pub help: bool,
    pub settings: bool,
    pub session_open: bool,
    /// The confirm a PR action asks first in, over the window (views/actions.rs#Confirm).
    pub asking: Option<gpui::AnyView>,
    tasks: Vec<Task<()>>,
}

/// The time now, as ISO 8601 in UTC, as the web app's `new Date().toISOString()` writes it.
pub fn now_iso() -> String {
    let d = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let (secs, ms) = (d.as_secs() as i64, d.subsec_millis());
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    // Civil from days (Howard Hinnant's algorithm)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{ms:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

/// An entry's review after a change: marks made or taken back, answers set (an empty one removed), the verdict set or cleared, when you
/// looked (types.ts#applied); the newest 400 marks remember what they were made at.
pub fn applied(r: Option<&Reviewed>, c: &ReviewChange) -> Reviewed {
    let mut out = r.cloned().unwrap_or_default();
    let off: HashSet<&String> = c.unmark.iter().flatten().collect();
    for (k, m) in c.mark.iter().flatten() {
        if !out.marks.contains(k) {
            out.marks.push(k.clone());
        }
        out.marked.insert(k.clone(), m.clone());
    }
    out.marks.retain(|k| !off.contains(k));
    out.marked.retain(|k, _| !off.contains(k));
    if out.marked.len() > 400 {
        let mut by: Vec<(String, String)> = out.marked.iter().map(|(k, m)| (m.at.clone(), k.clone())).collect();
        by.sort();
        for (_, k) in by.iter().take(out.marked.len() - 400) {
            out.marked.remove(k);
        }
    }
    for (k, v) in c.answers.iter().flatten() {
        if v.is_empty() {
            out.answers.remove(k);
        } else {
            out.answers.insert(k.clone(), v.clone());
        }
    }
    if let Some(v) = &c.verdict {
        out.verdict = v.clone();
    }
    if let Some(s) = &c.seen {
        out.seen = Some(s.clone());
    }
    out
}

impl Workspace {
    pub fn new(server: Arc<Server>, name: Option<String>, cx: &mut Context<Self>) -> Self {
        let mut w = Workspace {
            server,
            names: vec![],
            name: String::new(),
            project: None,
            failure: None,
            route: Route::default(),
            back: vec![],
            forward: vec![],
            reviews: HashMap::new(),
            loading: HashSet::new(),
            errors: HashMap::new(),
            reviewed: HashMap::new(),
            made: 0,
            writes: vec![],
            writing: false,
            sessions: None,
            notes: vec![],
            tours: HashMap::new(),
            prs: None,
            lanes: None,
            links: vec![],
            toasts: vec![],
            steps: vec![],
            next: 0,
            changes: 0,
            last_pass: None,
            pass_queued: false,
            texts: HashMap::new(),
            draft: vec![],
            note_kind: None,
            mention: None,
            palette: false,
            help: false,
            settings: false,
            session_open: false,
            asking: None,
            tasks: vec![],
        };
        let me = cx.weak_entity();
        cx.update_global::<Workspaces, _>(|w, _| w.0.push(me));
        w.load_names(name, cx);
        w
    }

    /// Runs a read on the background executor, then `then` with its result here, unless the window went.
    pub fn fetch<T: Send + 'static>(
        &mut self,
        cx: &mut Context<Self>,
        read: impl FnOnce(&Server) -> crate::api::Result<T> + Send + 'static,
        then: impl FnOnce(&mut Self, crate::api::Result<T>, &mut Context<Self>) + 'static,
    ) {
        let server = self.server.clone();
        let job = cx.background_spawn(async move { read(&server) });
        let task = cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| then(this, r, cx)).ok();
        });
        self.tasks.retain(|t| !t.is_ready());
        self.tasks.push(task);
    }

    /// What the server keeps: its copy now, and the one built behind it when it differs, each to `put`.
    pub fn kept<T: DeserializeOwned + Send + 'static>(
        &mut self,
        path: String,
        again: bool,
        cx: &mut Context<Self>,
        put: impl Fn(&mut Self, T, &mut Context<Self>) + 'static,
    ) {
        let put = Arc::new(put);
        let at = self.name.clone();
        let p = path.clone();
        let put1 = put.clone();
        self.fetch(
            cx,
            move |s| s.kept::<T>(&p),
            move |this, r, cx| match r {
                Ok((v, tag)) => {
                    if this.name != at {
                        return;
                    }
                    put1(this, v, cx);
                    if let Some(tag) = tag {
                        let at = at.clone();
                        let put = put1.clone();
                        this.fetch(
                            cx,
                            move |s| s.after::<T>(&path, &tag),
                            move |this, r, cx| {
                                if let Ok(Some(v)) = r
                                    && this.name == at
                                {
                                    put(this, v, cx);
                                }
                            },
                        );
                    } else if again {
                        cx.notify();
                    }
                }
                Err(e) => this.toast(e, cx),
            },
        );
    }

    fn load_names(&mut self, name: Option<String>, cx: &mut Context<Self>) {
        self.fetch(
            cx,
            |s| s.get::<Vec<String>>("/api/projects"),
            move |this, r, cx| match r {
                Ok(names) => {
                    let pick = name.filter(|n| names.contains(n)).or_else(|| names.first().cloned());
                    this.names = names;
                    if let Some(p) = pick {
                        this.open(p, cx);
                    }
                    cx.notify();
                }
                Err(e) => {
                    this.failure = Some(e);
                    cx.notify();
                }
            },
        );
    }

    /// Opens a project: forgets the last one's reviews and tours, reads the new one, its review marks and its session.
    pub fn open(&mut self, name: String, cx: &mut Context<Self>) {
        self.name = name.clone();
        self.project = None;
        self.reviews.clear();
        self.loading.clear();
        self.errors.clear();
        self.tours.clear();
        self.reviewed.clear();
        self.prs = None;
        self.lanes = None;
        self.failure = None;
        self.texts.clear();
        let path = format!("/api/project?{}", of(&name));
        self.kept::<Project>(path, false, cx, |this, p, cx| {
            let first = this.project.is_none();
            this.project = Some(Arc::new(p));
            // The change you'll most likely look at is read now, so the Review opens on it at once
            if first && let Some(e) = this.active() {
                this.load_review(&e, cx);
            }
            cx.notify();
        });
        self.load_marks(cx);
        self.load_notes(cx);
        cx.notify();
    }

    /// Connects the repo around a folder (or a GitHub link, cloned by gh) to the server, and opens it.
    pub fn connect(&mut self, path: String, cx: &mut Context<Self>) {
        #[derive(serde::Deserialize)]
        struct Named {
            name: String,
        }
        self.fetch(
            cx,
            move |s| s.post::<_, Named>("/api/projects", &serde_json::json!({ "path": path })),
            |this, r, cx| match r {
                Ok(n) => {
                    if !this.names.contains(&n.name) {
                        this.names.push(n.name.clone());
                    }
                    this.go(Route::default(), cx);
                    this.open(n.name, cx);
                }
                Err(e) => this.toast(e, cx),
            },
        );
    }

    pub fn disconnect(&mut self, name: String, cx: &mut Context<Self>) {
        let q = format!("/api/projects?name={}", enc(&name));
        self.fetch(
            cx,
            move |s| s.send::<()>("DELETE", &q, None),
            move |this, r, cx| match r {
                Ok(()) => {
                    this.names.retain(|n| *n != name);
                    if this.name == name
                        && let Some(n) = this.names.first().cloned()
                    {
                        this.open(n, cx);
                    }
                    cx.notify();
                }
                Err(e) => this.toast(e, cx),
            },
        );
    }

    // Routes: each move a step that back and forward retrace

    pub fn go(&mut self, r: Route, cx: &mut Context<Self>) {
        if r != self.route {
            self.back.push(std::mem::replace(&mut self.route, r));
            self.back.truncate(200);
            self.forward.clear();
            self.on_route(cx);
        }
        cx.notify();
    }

    /// Changes part of the route, as a step of its own.
    pub fn patch(&mut self, f: impl FnOnce(&mut Route), cx: &mut Context<Self>) {
        let mut r = self.route.clone();
        f(&mut r);
        self.go(r, cx);
    }

    /// Fills in what a page defaults to, in place: no step of its own to go back to.
    pub fn fill(&mut self, f: impl FnOnce(&mut Route), cx: &mut Context<Self>) {
        f(&mut self.route);
        cx.notify();
    }

    pub fn back(&mut self, cx: &mut Context<Self>) {
        if let Some(r) = self.back.pop() {
            self.forward.push(std::mem::replace(&mut self.route, r));
            self.on_route(cx);
            cx.notify();
        }
    }

    pub fn forward(&mut self, cx: &mut Context<Self>) {
        if let Some(r) = self.forward.pop() {
            self.back.push(std::mem::replace(&mut self.route, r));
            self.on_route(cx);
            cx.notify();
        }
    }

    fn on_route(&mut self, cx: &mut Context<Self>) {
        if let Some(e) = self.shown() {
            self.load_review(&e, cx);
        }
    }

    /// The entry being worked on: the one picked, else the first branch or worktree, else the newest commit.
    pub fn active(&self) -> Option<String> {
        self.route.entry.clone().or_else(|| {
            let e = &self.project.as_ref()?.entries;
            e.iter()
                .find(|x| !matches!(x.target, Target::Commit { .. }))
                .or(e.first())
                .map(|x| x.id.clone())
        })
    }

    /// The change a review shows: the entry's, or the commits of it picked.
    pub fn shown(&self) -> Option<String> {
        match &self.route.commits {
            Some(c) => Some(format!("commit:{c}")),
            None => self.active(),
        }
    }

    pub fn entry(&self, id: &str) -> Option<&Entry> {
        self.project.as_ref()?.entries.iter().find(|e| e.id == id)
    }

    // Reviews

    /// A review, read once per project and entry; a kept copy first, then the one built behind it.
    pub fn load_review(&mut self, entry: &str, cx: &mut Context<Self>) {
        if self.reviews.contains_key(entry) || !self.loading.insert(entry.to_string()) {
            return;
        }
        let e = entry.to_string();
        let path = format!("/api/review?{}&entry={}", of(&self.name), enc(entry));
        let at = self.name.clone();
        let e2 = e.clone();
        self.fetch(
            cx,
            move |s| s.kept::<Review>(&path).map(|r| (r, path)),
            move |this, r, cx| {
                // Read for a project since closed: not this one's, but no longer loading either
                this.loading.remove(&e2);
                if this.name != at {
                    return;
                }
                match r {
                    Ok(((rev, tag), path)) => {
                        this.reviews.insert(e2.clone(), Arc::new(rev));
                        if let Some(tag) = tag {
                            let e3 = e2.clone();
                            this.fetch(
                                cx,
                                move |s| s.after::<Review>(&path, &tag),
                                move |this, r, cx| {
                                    if let Ok(Some(rev)) = r
                                        && this.name == at
                                    {
                                        this.reviews.insert(e3, Arc::new(rev));
                                        cx.notify();
                                    }
                                },
                            );
                        }
                    }
                    Err(err) => {
                        this.errors.insert(e2, err);
                    }
                }
                cx.notify();
            },
        );
        let _ = e;
    }

    /// Reads a review again after a change: the copy kept first, then the one built behind it.
    pub fn reread(&mut self, entry: &str, cx: &mut Context<Self>) {
        let path = format!("/api/review?{}&entry={}", of(&self.name), enc(entry));
        let e = entry.to_string();
        self.kept::<Review>(path, true, cx, move |this, r, cx| {
            this.reviews.insert(e.clone(), Arc::new(r));
            cx.notify();
        });
    }

    /// A change on disk or in git, as the server tells it: the project, the review on screen and the notes read again; the other
    /// reviews read here at most a pass every three seconds.
    pub fn on_event(&mut self, ev: &Event, cx: &mut Context<Self>) {
        if ev.project != self.name {
            return;
        }
        if ev.marks {
            return self.load_marks(cx);
        }
        self.changes += 1;
        let path = format!("/api/project?{}", of(&self.name));
        self.kept::<Project>(path, true, cx, |this, p, cx| {
            this.project = Some(Arc::new(p));
            cx.notify();
        });
        if let Some(e) = self.shown().filter(|e| self.reviews.contains_key(e)) {
            self.reread(&e, cx);
        }
        self.load_notes(cx);
        for t in self.tours.keys().cloned().collect::<Vec<_>>() {
            self.load_tour(&t, true, cx);
        }
        if self.prs.is_some() {
            self.load_prs(false, cx);
        }
        if self.lanes.is_some() {
            self.load_lanes(cx);
        }
        let wait = Duration::from_secs(3).saturating_sub(self.last_pass.map_or(Duration::MAX, |l| l.elapsed()));
        if wait.is_zero() {
            self.pass(cx);
        } else if !self.pass_queued {
            self.pass_queued = true;
            let task = cx.spawn(async move |this, cx| {
                cx.background_executor().timer(wait).await;
                this.update(cx, |this, cx| this.pass(cx)).ok();
            });
            self.tasks.push(task);
        }
        cx.notify();
    }

    fn pass(&mut self, cx: &mut Context<Self>) {
        self.last_pass = Some(Instant::now());
        self.pass_queued = false;
        let shown = self.shown();
        let others: Vec<String> = self
            .project
            .iter()
            .flat_map(|p| p.entries.iter())
            .filter(|e| !matches!(e.target, Target::Commit { .. }) && Some(&e.id) != shown.as_ref() && self.reviews.contains_key(&e.id))
            .map(|e| e.id.clone())
            .collect();
        for e in others {
            self.reread(&e, cx);
        }
    }

    // Your review: marks, answers, verdict, when you looked

    pub fn load_marks(&mut self, cx: &mut Context<Self>) {
        let (at, before) = (self.name.clone(), self.made);
        let path = format!("/api/marks?{}", of(&at));
        self.fetch(
            cx,
            move |s| s.get::<HashMap<String, Reviewed>>(&path),
            move |this, r, cx| {
                // A read a change here overtook is dropped: the change's own news brings the next
                if let Ok(all) = r
                    && this.name == at
                    && this.made == before
                    && all != this.reviewed
                {
                    this.reviewed = all;
                    cx.notify();
                }
            },
        );
    }

    /// An entry's review: the one on screen unless named.
    pub fn mine(&self, entry: Option<&str>) -> Option<&Reviewed> {
        let e = entry.map(str::to_string).or_else(|| self.active())?;
        self.reviewed.get(&e)
    }

    /// Changes an entry's review: here at once, then on the server, each change in the order made; refused there, it says so and reads
    /// it again.
    pub fn change_review(&mut self, mut c: ReviewChange, cx: &mut Context<Self>) {
        if c.entry.is_empty() {
            c.entry = self.active().unwrap_or_default();
        }
        self.made += 1;
        let next = applied(self.reviewed.get(&c.entry), &c);
        self.reviewed.insert(c.entry.clone(), next);
        self.writes.push(c);
        self.write_next(cx);
        cx.notify();
    }

    fn write_next(&mut self, cx: &mut Context<Self>) {
        if self.writing || self.writes.is_empty() {
            return;
        }
        self.writing = true;
        let c = self.writes.remove(0);
        let path = format!("/api/marks?{}", of(&self.name));
        self.fetch(
            cx,
            move |s| s.post::<_, serde_json::Value>(&path, &c),
            |this, r, cx| {
                this.writing = false;
                if let Err(e) = r {
                    this.toast(format!("Not saved: {e}"), cx);
                    this.load_marks(cx);
                }
                this.write_next(cx);
            },
        );
    }

    // The review session and tours

    pub fn load_notes(&mut self, cx: &mut Context<Self>) {
        let at = self.name.clone();
        let q = of(&at);
        self.fetch(
            cx,
            move |s| {
                let sessions = s.get::<Sessions>(&format!("/api/sessions?{q}"))?;
                let notes = match &sessions.active {
                    Some(id) => s.get::<Vec<Note>>(&format!("/api/notes?{q}&session={}", enc(id)))?,
                    None => vec![],
                };
                Ok((sessions, notes))
            },
            move |this, r, cx| {
                if let Ok((sessions, mut notes)) = r
                    && this.name == at
                {
                    notes.sort_by(|a, b| a.created.cmp(&b.created));
                    this.sessions = Some(sessions);
                    this.notes = notes;
                    cx.notify();
                }
            },
        );
    }

    /// Saves a note (new, or replacing one by its id).
    pub fn save_note(&mut self, note: Note, cx: &mut Context<Self>) {
        let path = format!("/api/notes?{}", of(&self.name));
        match self.notes.iter_mut().find(|n| n.id == note.id) {
            Some(n) => *n = note.clone(),
            None => self.notes.push(note.clone()),
        }
        self.fetch(
            cx,
            move |s| s.post::<_, Note>(&path, &note),
            |this, r, cx| match r {
                Ok(_) => this.load_notes(cx),
                Err(e) => this.toast(format!("Not saved: {e}"), cx),
            },
        );
        cx.notify();
    }

    pub fn delete_note(&mut self, id: String, cx: &mut Context<Self>) {
        let path = format!("/api/notes?{}&id={}", of(&self.name), enc(&id));
        self.notes.retain(|n| n.id != id);
        self.fetch(
            cx,
            move |s| s.send::<()>("DELETE", &path, None),
            |this, r, cx| match r {
                Ok(()) => this.load_notes(cx),
                Err(e) => this.toast(e, cx),
            },
        );
        cx.notify();
    }

    /// Makes a session the active one, the one `treefy notes` reads (a new one before its first note too).
    pub fn activate(&mut self, id: String, cx: &mut Context<Self>) {
        let path = format!("/api/sessions/active?{}", of(&self.name));
        self.fetch(
            cx,
            move |s| s.send("PUT", &path, Some(&serde_json::json!({ "id": id }))),
            |this, r, cx| match r {
                Ok(()) => this.load_notes(cx),
                Err(e) => this.toast(e, cx),
            },
        );
    }

    pub fn load_tour(&mut self, entry: &str, again: bool, cx: &mut Context<Self>) {
        if self.tours.contains_key(entry) && !again {
            return;
        }
        let (e, at) = (entry.to_string(), self.name.clone());
        let path = format!("/api/tour?{}&entry={}", of(&at), enc(entry));
        self.fetch(
            cx,
            move |s| s.get_opt::<Tour>(&path),
            move |this, r, cx| {
                if this.name == at
                    && let Ok(t) = r
                {
                    this.tours.insert(e, t.map(Arc::new));
                    cx.notify();
                }
            },
        );
    }

    // PRs, lanes and links

    pub fn load_prs(&mut self, again: bool, cx: &mut Context<Self>) {
        let path = format!("/api/prs?{}{}", of(&self.name), if again { "&again=1" } else { "" });
        self.kept::<PrGraph>(path, false, cx, |this, g, cx| {
            this.prs = Some(Arc::new(g));
            cx.notify();
        });
        let path = format!("/api/links?{}", of(&self.name));
        self.fetch(
            cx,
            move |s| s.get::<Vec<PrLink>>(&path),
            |this, r, cx| {
                if let Ok(l) = r {
                    this.links = l;
                    cx.notify();
                }
            },
        );
    }

    pub fn load_lanes(&mut self, cx: &mut Context<Self>) {
        let path = format!("/api/lanes?{}", of(&self.name));
        self.kept::<Lanes>(path, false, cx, |this, l, cx| {
            this.lanes = Some(Arc::new(l));
            cx.notify();
        });
    }

    /// A PR action (merge, restack, cleanup, checkout), its answer to `done`: a dry run's plan, or what it did.
    pub fn act(
        &mut self,
        action: &'static str,
        input: serde_json::Value,
        cx: &mut Context<Self>,
        done: impl FnOnce(&mut Self, crate::api::Result<serde_json::Value>, &mut Context<Self>) + 'static,
    ) {
        let path = format!("/api/prs/{action}?{}", of(&self.name));
        self.fetch(cx, move |s| s.post::<_, serde_json::Value>(&path, &input), done);
    }

    // Files

    /// A file's text, on a side of a review or in the working tree: a read shared by asks for it, kept a few seconds (a commit's for
    /// good); `then` gets it, None when there is none.
    pub fn read_file(
        &mut self,
        path: &str,
        at: Option<(&str, Side)>,
        cx: &mut Context<Self>,
        then: impl FnOnce(&mut Self, Option<Arc<str>>, &mut Context<Self>) + 'static,
    ) {
        let key = format!("{}\0{}\0{}", at.map_or("", |a| a.0), at.map_or("", |a| a.1.as_str()), path);
        if let Some((when, text)) = self.texts.get(&key)
            && (at.is_some_and(|a| a.0.starts_with("commit:")) || when.elapsed() < Duration::from_secs(8))
        {
            let t = text.clone();
            return then(self, t, cx);
        }
        let q = format!(
            "/api/file?{}&path={}{}",
            of(&self.name),
            enc(path),
            at.map(|(e, s)| format!("&entry={}&side={}", enc(e), s.as_str()))
                .unwrap_or_default()
        );
        self.fetch(
            cx,
            move |s| s.text(&q),
            move |this, r, cx| {
                let t: Option<Arc<str>> = r.ok().flatten().map(Into::into);
                if this.texts.len() >= 400 {
                    this.texts.clear();
                }
                this.texts.insert(key, (Instant::now(), t.clone()));
                then(this, t, cx);
            },
        );
    }

    /// A file's text when it was read already: Some(None) when there is none, None when not read yet.
    pub fn file_now(&self, path: &str, at: Option<(&str, Side)>) -> Option<Option<Arc<str>>> {
        let key = format!("{}\0{}\0{}", at.map_or("", |a| a.0), at.map_or("", |a| a.1.as_str()), path);
        self.texts.get(&key).map(|(_, t)| t.clone())
    }

    /// Puts a place in the review session's next note, and opens the session.
    pub fn pin(&mut self, a: Anchor, cx: &mut Context<Self>) {
        if !self.draft.contains(&a) {
            self.draft.push(a);
        }
        self.session_open = true;
        cx.notify();
    }

    // Toasts and steps

    pub fn toast(&mut self, text: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.next += 1;
        let id = self.next;
        self.toasts.push((id, text.into()));
        let task = cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(2600)).await;
            this.update(cx, |this, cx| {
                this.toasts.retain(|t| t.0 != id);
                cx.notify();
            })
            .ok();
        });
        self.tasks.push(task);
        cx.notify();
    }

    /// Takes a step that can be undone, instead of asking first, quietly; twenty are kept.
    pub fn step(&mut self, text: impl Into<SharedString>, undo: impl FnOnce(&mut Workspace, &mut Context<Workspace>) + 'static) {
        self.steps.push(Step {
            text: text.into(),
            undo: Box::new(undo),
        });
        if self.steps.len() > 20 {
            self.steps.remove(0);
        }
    }

    /// Takes back the newest step, quietly.
    pub fn undo(&mut self, cx: &mut Context<Self>) {
        if let Some(s) = self.steps.pop() {
            (s.undo)(self, cx);
            cx.notify();
        }
    }
}

/// Starts listening to the server's events, each to every workspace showing its project.
pub fn listen(server: Arc<Server>, cx: &mut App) {
    let (tx, mut rx) = futures::channel::mpsc::unbounded::<Event>();
    std::thread::spawn(move || server.events(|e| tx.unbounded_send(e).is_ok()));
    cx.spawn(async move |cx| {
        use futures::StreamExt;
        while let Some(ev) = rx.next().await {
            let _ = cx.update(|cx| {
                let all: Vec<Entity<Workspace>> = cx.global::<Workspaces>().0.iter().filter_map(|w| w.upgrade()).collect();
                for w in all {
                    w.update(cx, |w, cx| w.on_event(&ev, cx));
                }
            });
        }
    })
    .detach();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn marked(at: &str) -> Marked {
        Marked {
            rev: "r".into(),
            at: at.into(),
            file: None,
            lines: None,
        }
    }

    #[test]
    fn applies_a_change_as_the_web_app_does() {
        let mut c = ReviewChange {
            entry: "branch:x".into(),
            ..Default::default()
        };
        c.mark = Some([("a".to_string(), marked("1")), ("b".to_string(), marked("2"))].into());
        c.answers = Some([("flag".to_string(), "because".to_string())].into());
        let r = applied(None, &c);
        assert_eq!(r.marks, ["a", "b"]);
        let c2 = ReviewChange {
            unmark: Some(vec!["a".into()]),
            answers: Some([("flag".to_string(), String::new())].into()),
            ..c.clone()
        };
        let c2 = ReviewChange { mark: None, ..c2 };
        let r2 = applied(Some(&r), &c2);
        assert_eq!(r2.marks, ["b"]);
        assert!(r2.answers.is_empty() && !r2.marked.contains_key("a"));
        let v = Verdict {
            kind: "approved".into(),
            rev: "r".into(),
            at: "t".into(),
        };
        let r3 = applied(
            Some(&r2),
            &ReviewChange {
                verdict: Some(Some(v.clone())),
                ..Default::default()
            },
        );
        assert_eq!(r3.verdict, Some(v));
        assert_eq!(
            applied(
                Some(&r3),
                &ReviewChange {
                    verdict: Some(None),
                    ..Default::default()
                }
            )
            .verdict,
            None
        );
    }

    #[test]
    fn writes_the_time_as_iso_8601() {
        let t = now_iso();
        assert_eq!(t.len(), 24);
        assert!(t.ends_with('Z') && t.starts_with("20"));
    }
}

//! Files, as the web app's (apps/local/app/ui/Files.tsx, FileTree.tsx, FileSide.tsx, Crumbs.tsx, Search.tsx, Peek.tsx): every file the
//! repo tracks as VS Code's explorer lists them, the files no node names shaded, the changed ones dotted; a file with each line under
//! the nodes whose symbol holds it (a bar in each node's colour), coloured off the main thread; its crumbs and the scopes the view is
//! inside held at its top; b its blame, a run of one commit's lines under its subject, warmer the newer, a commit opening its review;
//! beside it its outline (each symbol with the nodes naming it, a dot where the change touches it, the one in view lit) or its history
//! (the lines picked, else the symbol, else the file); a Markdown file read as it renders, its trees drawn as trees, or its source; the
//! sidebar searching the code instead (⌘/Ctrl+⇧+F); and a peek: ⌘/Ctrl+click or F12 on a name, its definition under the line,
//! ⇧ with it its uses.

use crate::api::{enc, of};
use crate::highlight::{self, Spans};
use crate::input::{InputEvent, TextInput};
use crate::store::{Route, View, Workspace};
use crate::theme::{self, MD, MONO, SM, Theme, XS, u};
use crate::types::{Blame, Commit, Defs, FlowNodes, Hits, OutlineSymbol, Side};
use crate::ui::{self, Kind, btn, icon};
use crate::views::review::filespane::{Dir, file_tree, rows_of};
use crate::views::review::md;
use crate::views::tree::{FlowTree, Tree, groups};
use gpui::{
    AnyElement, App, AppContext, ClickEvent, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, InteractiveElement,
    InteractiveText, IntoElement, KeyBinding, ListHorizontalSizingBehavior, MouseButton, ParentElement, Render, ScrollStrategy,
    SharedString, StatefulInteractiveElement, Styled, StyledText, Subscription, Task, UniformListScrollHandle, Window, actions, div,
    prelude::FluentBuilder, px, relative, uniform_list,
};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;
use std::sync::Arc;

actions!(files, [ToggleBlame, Peek, Uses, Up, Down, Open]);

/// Files' own keys (the web's: b the blame, F12 a peek, ⇧F12 the uses, the arrows walk the tree).
pub fn bind_keys(cx: &mut App) {
    let c = Some("Files && !TextInput");
    cx.bind_keys([
        KeyBinding::new("b", ToggleBlame, c),
        KeyBinding::new("f12", Peek, c),
        KeyBinding::new("shift-f12", Uses, c),
        KeyBinding::new("up", Up, c),
        KeyBinding::new("down", Down, c),
        KeyBinding::new("enter", Open, c),
    ]);
}

#[derive(Clone, Copy, PartialEq)]
enum Side_ {
    Outline,
    History,
}

/// A peek under a line: a name's definitions (tabs when several), or its uses by file.
struct Peeked {
    line: u32,
    name: String,
    uses: bool,
    defs: Option<Arc<Defs>>,
    hits: Option<Arc<Hits>>,
    tab: usize,
    error: Option<String>,
}

/// The nodes naming code in a file: each its colour, the doc and node, and the line range its symbol or line holds.
#[derive(Clone)]
struct Cover {
    doc: String,
    node: String,
    name: String,
    lines: Range<u32>,
    hue: usize,
}

pub struct FilesView {
    pub ws: Entity<Workspace>,
    focus: FocusHandle,
    files: Option<Arc<Vec<String>>>,
    cut: bool,
    tree: Option<Rc<Dir>>,
    nodes: Option<Arc<Vec<FlowNodes>>>,
    named: Rc<HashSet<String>>,
    toggled: HashSet<String>,
    filter: Entity<TextInput>,
    search: Entity<TextInput>,
    searching: bool,
    hits: Option<(String, Arc<Hits>)>,
    hit_error: Option<String>,
    /// The file on screen: its path, its text's lines, its colours in each theme
    path: Option<String>,
    lines: Rc<Vec<SharedString>>,
    colours: HashMap<bool, Arc<Vec<Spans>>>,
    colouring: Option<Task<()>>,
    blame: Option<Arc<Blame>>,
    blame_on: bool,
    outline: Option<Arc<Vec<OutlineSymbol>>>,
    history: Option<(String, Arc<Vec<Commit>>)>,
    side: Side_,
    side_open: bool,
    source: bool,
    trees: HashMap<String, Arc<Tree>>,
    list: UniformListScrollHandle,
    tree_list: UniformListScrollHandle,
    picked: Option<(u32, u32)>,
    /// The side the open file was read at, so a change of it reads the file again
    shown_at: Option<(String, Side)>,
    hovered_word: Option<(u32, String)>,
    peek: Option<Peeked>,
    walk: usize,
    _subs: Vec<Subscription>,
    tasks: Vec<Task<()>>,
}

impl Focusable for FilesView {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

/// The words of a line a click or F12 reads as a name: identifiers, as editors find them.
fn words(line: &str) -> Vec<Range<usize>> {
    let mut out = vec![];
    let mut start = None;
    for (i, c) in line.char_indices() {
        let w = c.is_alphanumeric() || c == '_' || c == '$';
        match (w, start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                out.push(s..i);
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        out.push(s..line.len());
    }
    out.retain(|r| !line[r.clone()].chars().next().is_some_and(|c| c.is_ascii_digit()));
    out
}

/// The search the web's box and Files' sidebar read (lib/box.ts#search): words as written, /regex/, path: and symbol:, a capital
/// telling case apart; as the server's grep query.
fn query_of(q: &str) -> (String, bool, bool, Vec<String>, bool) {
    let mut paths = vec![];
    let mut rest = vec![];
    let mut symbol = false;
    for w in q.split_whitespace() {
        if let Some(p) = w.strip_prefix("path:") {
            paths.push(p.to_string());
        } else if let Some(s) = w.strip_prefix("symbol:") {
            symbol = true;
            rest.push(s.to_string());
        } else {
            rest.push(w.to_string());
        }
    }
    let text = rest.join(" ");
    let regex = text.len() > 2 && text.starts_with('/') && text.ends_with('/');
    let pattern = if regex { text[1..text.len() - 1].to_string() } else { text };
    let case = pattern.chars().any(char::is_uppercase);
    (pattern, regex, case, paths, symbol)
}

impl FilesView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        let filter = cx.new(|cx| TextInput::new("Go to a file", cx));
        let search = cx.new(|cx| TextInput::new("Search the code: words, /regex/, path:, symbol:", cx));
        let mut subs = vec![cx.observe(&ws, |this, _, cx| this.follow(cx))];
        subs.push(cx.subscribe(&filter, |this, _, e: &InputEvent, cx| match e {
            InputEvent::Changed => {
                this.walk = 0;
                cx.notify()
            }
            InputEvent::Submit => this.open_walked(cx),
            InputEvent::Down => {
                this.walk += 1;
                cx.notify()
            }
            InputEvent::Up => {
                this.walk = this.walk.saturating_sub(1);
                cx.notify()
            }
            InputEvent::Cancel => {}
        }));
        subs.push(cx.subscribe(&search, |this, input, e: &InputEvent, cx| {
            if *e == InputEvent::Submit || *e == InputEvent::Changed {
                let q = input.read(cx).text().to_string();
                this.ws.update(cx, |w, cx| w.fill(|r| r.find = Some(q), cx));
                if *e == InputEvent::Submit {
                    this.run_search(cx);
                }
            }
        }));
        let mut v = FilesView {
            ws,
            focus: cx.focus_handle(),
            files: None,
            cut: false,
            tree: None,
            nodes: None,
            named: Rc::default(),
            toggled: HashSet::new(),
            filter,
            search,
            searching: false,
            hits: None,
            hit_error: None,
            path: None,
            lines: Rc::default(),
            colours: HashMap::new(),
            colouring: None,
            blame: None,
            blame_on: false,
            outline: None,
            history: None,
            side: Side_::Outline,
            side_open: true,
            source: false,
            trees: HashMap::new(),
            list: UniformListScrollHandle::new(),
            tree_list: UniformListScrollHandle::new(),
            shown_at: None,
            picked: None,
            hovered_word: None,
            peek: None,
            walk: 0,
            _subs: subs,
            tasks: vec![],
        };
        v.load_lists(cx);
        v.follow(cx);
        v
    }

    fn name(&self, cx: &App) -> String {
        self.ws.read(cx).name.clone()
    }

    /// The files the repo tracks, and each flow's nodes with the places they name.
    fn load_lists(&mut self, cx: &mut Context<Self>) {
        let name = self.name(cx);
        if name.is_empty() {
            return;
        }
        let q = of(&name);
        let q2 = q.clone();
        self.ws.update(cx, |w, cx| {
            let me = cx.weak_entity();
            let _ = me;
            w.fetch(cx, move |s| s.get::<crate::types::Files>(&format!("/api/files?{q}")), |_, _, _| {});
        });
        let server = self.ws.read(cx).server.clone();
        let job = cx.background_spawn(async move {
            let files = server.get::<crate::types::Files>(&format!("/api/files?{q2}"));
            let nodes = server.get::<Vec<FlowNodes>>(&format!("/api/nodes?{q2}"));
            (files, nodes)
        });
        self.tasks.push(cx.spawn(async move |this, cx| {
            let (files, nodes) = job.await;
            this.update(cx, |this, cx| {
                if let Ok(f) = files {
                    this.tree = Some(Rc::new(file_tree(&f.files)));
                    this.cut = f.cut;
                    this.files = Some(Arc::new(f.files));
                }
                if let Ok(n) = nodes {
                    let named: HashSet<String> = n
                        .iter()
                        .flat_map(|f| f.nodes.iter().flat_map(|x| x.places.iter().map(|p| p.path.clone())))
                        .collect();
                    this.named = Rc::new(named);
                    this.nodes = Some(Arc::new(n));
                }
                cx.notify()
            })
            .ok();
        }));
    }

    /// The route's file: read it, colour it off the main thread, and its outline; the blame and history as they're asked for.
    fn follow(&mut self, cx: &mut Context<Self>) {
        let (route, name) = {
            let w = self.ws.read(cx);
            (w.route.clone(), w.name.clone())
        };
        if self.files.is_none() && !name.is_empty() && self.tasks.is_empty() {
            self.load_lists(cx);
        }
        if route.view != View::Files {
            return;
        }
        if let Some(q) = &route.find
            && self.search.read(cx).text() != q
        {
            let q = q.clone();
            self.search.update(cx, |s, cx| s.set_text(q, cx));
            self.searching = true;
        }
        if route.file != self.path || self.at(cx) != self.shown_at {
            self.open_path(route.file.clone(), cx);
        }
        if let Some(line) = route.line
            && self.lines.len() as u32 >= line
        {
            self.list.scroll_to_item(line.saturating_sub(4) as usize, ScrollStrategy::Top);
        }
        cx.notify();
    }

    /// The side of a change the file shows: the route's, when the file is one the change touched; else the working tree (Files.tsx).
    fn at(&self, cx: &App) -> Option<(String, Side)> {
        let w = self.ws.read(cx);
        let r = &w.route;
        let (e, s) = (r.entry.clone()?, r.side?);
        let path = r.file.as_ref()?;
        w.reviews
            .get(&e)?
            .files
            .iter()
            .any(|f| &f.path == path || f.from.as_ref() == Some(path))
            .then_some((e, s))
    }

    fn open_path(&mut self, path: Option<String>, cx: &mut Context<Self>) {
        self.path = path.clone();
        self.shown_at = self.at(cx);
        self.lines = Rc::default();
        self.colours.clear();
        self.blame = None;
        self.outline = None;
        self.history = None;
        self.peek = None;
        self.picked = None;
        let Some(path) = path else { return };
        let at = self.at(cx);
        let p = path.clone();
        self.ws.update(cx, |w, cx| {
            let me = cx.entity();
            let _ = me;
            w.read_file(&p, at.as_ref().map(|(e, s)| (e.as_str(), *s)), cx, |_, _, _| {});
        });
        // Read through the store, which keeps it; then here
        let server = self.ws.read(cx).server.clone();
        let name = self.name(cx);
        let side = at
            .as_ref()
            .map(|(e, s)| format!("&entry={}&side={}", enc(e), s.as_str()))
            .unwrap_or_default();
        let q = format!("/api/file?{}&path={}{side}", of(&name), enc(&path));
        let oq = format!("/api/outline?{}&path={}{side}", of(&name), enc(&path));
        let job = cx.background_spawn(async move {
            let text = server.text(&q).ok().flatten();
            let outline = server.get::<Vec<OutlineSymbol>>(&oq).ok();
            (text, outline)
        });
        let p2 = path.clone();
        self.tasks.push(cx.spawn(async move |this, cx| {
            let (text, outline) = job.await;
            this.update(cx, |this, cx| {
                if this.path.as_deref() != Some(&p2) {
                    return;
                }
                let lines: Vec<SharedString> = text
                    .as_deref()
                    .unwrap_or("")
                    .split('\n')
                    .map(|l| SharedString::from(l.to_string()))
                    .collect();
                this.lines = Rc::new(lines);
                this.outline = outline.map(Arc::new);
                this.colour(cx);
                if let Some(l) = this.ws.read(cx).route.line {
                    this.list.scroll_to_item(l.saturating_sub(4) as usize, ScrollStrategy::Top);
                }
                cx.notify()
            })
            .ok();
        }));
    }

    /// Colours the file in both themes off the main thread; the plain text shows until then.
    fn colour(&mut self, cx: &mut Context<Self>) {
        let (Some(path), lines) = (self.path.clone(), self.lines.clone()) else {
            return;
        };
        let text: Vec<String> = lines.iter().map(|l| l.to_string()).collect();
        let job = cx.background_spawn(async move {
            let refs: Vec<&str> = text.iter().map(String::as_str).collect();
            (
                highlight::lines(&path, refs.iter().copied(), false),
                highlight::lines(&path, refs.iter().copied(), true),
            )
        });
        let p = self.path.clone();
        self.colouring = Some(cx.spawn(async move |this, cx| {
            let (light, dark) = job.await;
            this.update(cx, |this, cx| {
                if this.path == p {
                    if let Some(l) = light {
                        this.colours.insert(false, Arc::new(l));
                    }
                    if let Some(d) = dark {
                        this.colours.insert(true, Arc::new(d));
                    }
                    cx.notify()
                }
            })
            .ok();
        }));
    }

    /// Opens a file: on the side of the change it's in, else in the working tree (Files.tsx#open).
    fn open_file(&mut self, path: &str, line: Option<u32>, cx: &mut Context<Self>) {
        let p = path.to_string();
        let changed = self.changed(cx).contains(path);
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.view = View::Files;
                    r.file = Some(p);
                    r.line = line;
                    r.symbol = None;
                    r.side = if changed { r.side.or(Some(Side::Head)) } else { None };
                },
                cx,
            )
        });
    }

    fn toggle_blame(&mut self, cx: &mut Context<Self>) {
        self.blame_on = !self.blame_on;
        if self.blame_on
            && self.blame.is_none()
            && let Some(path) = self.path.clone()
        {
            let name = self.name(cx);
            let side = self
                .at(cx)
                .map(|(e, s)| format!("&entry={}&side={}", enc(&e), s.as_str()))
                .unwrap_or_default();
            let q = format!("/api/blame?{}&path={}{side}", of(&name), enc(&path));
            let server = self.ws.read(cx).server.clone();
            let job = cx.background_spawn(async move { server.get::<Blame>(&q) });
            self.tasks.push(cx.spawn(async move |this, cx| {
                let r = job.await;
                this.update(cx, |this, cx| {
                    match r {
                        Ok(b) => this.blame = Some(Arc::new(b)),
                        Err(e) => this.ws.update(cx, |w, cx| w.toast(e, cx)),
                    }
                    cx.notify()
                })
                .ok();
            }));
        }
        cx.notify();
    }

    /// The history beside the file: the commits of the lines picked, else of the symbol aimed at, else of the file.
    fn load_history(&mut self, cx: &mut Context<Self>) {
        let Some(path) = self.path.clone() else { return };
        let name = self.name(cx);
        let symbol = self.ws.read(cx).route.symbol.clone();
        let (key, q) = match (self.picked, symbol) {
            (Some((a, b)), _) => (
                format!("{a}-{b}"),
                format!("/api/history?{}&path={}&lines={a},{b}", of(&name), enc(&path)),
            ),
            (None, Some(s)) => (
                s.clone(),
                format!("/api/history?{}&path={}&symbol={}", of(&name), enc(&path), enc(&s)),
            ),
            (None, None) => (String::new(), format!("/api/log?{}&path={}", of(&name), enc(&path))),
        };
        if self.history.as_ref().is_some_and(|(k, _)| *k == key) {
            return;
        }
        let server = self.ws.read(cx).server.clone();
        let whole = key.is_empty();
        let job = cx.background_spawn(async move {
            if whole {
                server.get::<Vec<Commit>>(&q)
            } else {
                server
                    .get_opt::<crate::types::History>(&q)
                    .map(|h| h.map(|h| h.commits).unwrap_or_default())
            }
        });
        self.tasks.push(cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                if let Ok(c) = r {
                    this.history = Some((key, Arc::new(c)));
                    cx.notify()
                }
            })
            .ok();
        }));
    }

    fn run_search(&mut self, cx: &mut Context<Self>) {
        let q = self.search.read(cx).text().trim().to_string();
        if q.is_empty() {
            self.hits = None;
            return cx.notify();
        }
        let (pattern, regex, case, paths, _) = query_of(&q);
        let name = self.name(cx);
        let side = self
            .at(cx)
            .map(|(e, s)| format!("&entry={}&side={}", enc(&e), s.as_str()))
            .unwrap_or_default();
        let url = format!(
            "/api/grep?{}&pattern={}{}{}{}{side}",
            of(&name),
            enc(&pattern),
            if regex { "&regex=1" } else { "" },
            if case { "&case=1" } else { "" },
            paths.iter().map(|p| format!("&path={}", enc(p))).collect::<String>()
        );
        let server = self.ws.read(cx).server.clone();
        let job = cx.background_spawn(async move { server.get::<Hits>(&url) });
        self.tasks.push(cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                match r {
                    Ok(h) => {
                        this.hits = Some((q, Arc::new(h)));
                        this.hit_error = None;
                    }
                    Err(e) => this.hit_error = Some(e),
                }
                cx.notify()
            })
            .ok();
        }));
    }

    /// A peek at a name: its definitions, or with `uses` the lines that use it, under the line it was asked from.
    fn peek(&mut self, line: u32, word: String, uses: bool, cx: &mut Context<Self>) {
        let name = self.name(cx);
        let from = self.path.clone().unwrap_or_default();
        let side = self
            .at(cx)
            .map(|(e, s)| format!("&entry={}&side={}", enc(&e), s.as_str()))
            .unwrap_or_default();
        let server = self.ws.read(cx).server.clone();
        self.peek = Some(Peeked {
            line,
            name: word.clone(),
            uses,
            defs: None,
            hits: None,
            tab: 0,
            error: None,
        });
        let w2 = word.clone();
        let job = cx.background_spawn(async move {
            if uses {
                server
                    .get::<Hits>(&format!("/api/grep?{}&pattern={}&word=1&case=1{side}", of(&name), enc(&w2)))
                    .map(|h| (None, Some(h)))
            } else {
                server
                    .get::<Defs>(&format!("/api/defs?{}&name={}&from={}{side}", of(&name), enc(&w2), enc(&from)))
                    .map(|d| (Some(d), None))
            }
        });
        self.tasks.push(cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| {
                if let Some(p) = this.peek.as_mut().filter(|p| p.name == word && p.line == line) {
                    match r {
                        Ok((d, h)) => {
                            // Asked from its own definition, a peek lists the uses
                            let own = d.as_ref().is_some_and(|d| {
                                d.defs.len() == 1
                                    && this.path.as_deref() == Some(&d.defs[0].path)
                                    && d.defs[0].lines.0 <= line
                                    && line <= d.defs[0].lines.1
                            });
                            p.defs = d.map(Arc::new);
                            p.hits = h.map(Arc::new);
                            if own {
                                let w = p.name.clone();
                                return this.peek(line, w, true, cx);
                            }
                        }
                        Err(e) => p.error = Some(e),
                    }
                    cx.notify()
                }
            })
            .ok();
        }));
        cx.notify();
    }

    /// The nodes naming code in this file, each the lines its symbol or line holds, by the outline.
    fn covers(&self) -> Vec<Cover> {
        let (Some(path), Some(nodes)) = (&self.path, &self.nodes) else {
            return vec![];
        };
        let mut out = vec![];
        let mut hue = 0;
        for flow in nodes.iter() {
            for n in &flow.nodes {
                for p in n.places.iter().filter(|p| p.path == *path) {
                    let lines = match (&p.symbol, p.line) {
                        (Some(s), _) => {
                            let last = s.rsplit('.').next().unwrap_or(s);
                            match self.outline.iter().flat_map(|o| o.iter()).find(|o| o.name == *s || o.name == last) {
                                Some(o) => o.line..o.end + 1,
                                None => continue,
                            }
                        }
                        (None, Some(l)) => l..l + 1,
                        (None, None) => continue,
                    };
                    out.push(Cover {
                        doc: flow.doc.clone(),
                        node: n.id.clone(),
                        name: n.name.clone(),
                        lines,
                        hue: hue % 7,
                    });
                    hue += 1;
                }
            }
        }
        out
    }

    /// The changed files of the review on screen, dotted in the tree.
    fn changed(&self, cx: &App) -> HashSet<String> {
        let w = self.ws.read(cx);
        w.shown()
            .and_then(|e| w.reviews.get(&e).map(|r| r.files.iter().map(|f| f.path.clone()).collect()))
            .unwrap_or_default()
    }

    /// The folders open: a whole repo's closed, but around what's named, changed or open; each toggled the other way.
    fn is_open(&self, dir: &str, changed: &HashSet<String>) -> bool {
        let around = |p: &String| p.starts_with(&format!("{dir}/"));
        let default = self.path.as_ref().is_some_and(around) || changed.iter().any(around);
        default != self.toggled.contains(dir)
    }

    fn open_walked(&mut self, cx: &mut Context<Self>) {
        let q = self.filter.read(cx).text().to_lowercase();
        if q.is_empty() {
            return;
        }
        if let Some(p) = self
            .files
            .as_ref()
            .and_then(|f| f.iter().filter(|p| p.to_lowercase().contains(&q)).nth(self.walk))
            .cloned()
        {
            self.open_file(&p, None, cx);
        }
    }

    fn sidebar(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let mode = if self.searching { 1 } else { 0 };
        let m1 = me.clone();
        let head = div().p(u(8.)).flex().flex_col().gap(u(8.)).child(ui::segmented(
            "files-mode",
            &["Files", "Search"],
            mode,
            132.,
            t,
            move |i, window, cx| {
                m1.update(cx, |v, cx| {
                    v.searching = i == 1;
                    let f = if v.searching {
                        v.search.focus_handle(cx)
                    } else {
                        v.filter.focus_handle(cx)
                    };
                    window.focus(&f, cx);
                    cx.notify()
                })
            },
        ));
        let body = if self.searching {
            self.search_pane(t, cx)
        } else {
            self.tree_pane(t, window, cx)
        };
        div()
            .w(u(300.))
            .flex_none()
            .h_full()
            .flex()
            .flex_col()
            .bg(t.bg2)
            .border_r_1()
            .border_color(t.border)
            .child(head)
            .child(body)
            .into_any_element()
    }

    fn field(input: &Entity<TextInput>, t: &Theme, glyph: &str) -> AnyElement {
        div()
            .h(u(32.))
            .mx(u(8.))
            .px(u(8.))
            .flex()
            .items_center()
            .gap(u(8.))
            .rounded(u(theme::RADIUS_S))
            .border_1()
            .border_color(t.border)
            .bg(t.surface)
            .text_size(u(MD))
            .child(icon(glyph, 14., t.fg3))
            .child(input.clone())
            .into_any_element()
    }

    fn tree_pane(&mut self, t: &Theme, _window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let q = self.filter.read(cx).text().to_lowercase();
        let changed = Rc::new(self.changed(cx));
        let count = self.files.as_ref().map_or(0, |f| f.len());
        let header = div().px(u(12.)).text_size(u(SM)).text_color(t.fg3).child(format!(
            "{}{}",
            ui::plural(count, "file"),
            if self.cut { ", and more" } else { "" }
        ));
        // Filtered: the matches as a list, the one walked lit; else the folders as VS Code lists them
        let rows: Rc<Vec<(bool, String, String, usize, bool)>> = Rc::new(if q.is_empty() {
            match &self.tree {
                Some(d) => rows_of(d, &|p| self.is_open(p, &changed), 0)
                    .into_iter()
                    .map(|r| (r.dir, r.path, r.name, r.depth, r.open))
                    .collect(),
                None => vec![],
            }
        } else {
            self.files
                .iter()
                .flat_map(|f| f.iter())
                .filter(|p| p.to_lowercase().contains(&q))
                .take(500)
                .map(|p| (false, p.clone(), p.clone(), 0, false))
                .collect()
        });
        let (named, open, walk, filtering) = (self.named.clone(), self.path.clone(), self.walk, !q.is_empty());
        let me = cx.entity();
        let list = uniform_list("files-tree", rows.len(), {
            let t = *t;
            move |range: Range<usize>, _: &mut Window, cx: &mut App| {
                let indent = theme::prefs(cx).indent;
                range
                    .map(|i| {
                        let (dir, path, name, depth, is_open) = rows[i].clone();
                        let on = open.as_deref() == Some(&path) || (filtering && i == walk);
                        let shaded = !dir && !named.contains(&path);
                        let me = me.clone();
                        let p2 = path.clone();
                        btn(ElementId::NamedInteger("file-row".into(), i as u64), Kind::Row)
                            .on(on)
                            .with(move |d| d.h(u(28.)).w_full().pl(u(8. + 14. * depth as f32 * indent)))
                            .when(dir, |b| {
                                b.child(icon(if is_open { "chevron-down" } else { "chevron-right" }, 14., t.fg3))
                            })
                            .child(ui::file_icon(&path, dir, is_open, 16., &t))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .text_size(u(MD))
                                    .text_color(if shaded { t.fg3 } else { t.fg })
                                    .child(name),
                            )
                            .when(changed.contains(&path), |b| b.child(ui::dot(t.green)))
                            .click(move |_, _, cx| {
                                let p = p2.clone();
                                me.update(cx, |v, cx| {
                                    if dir {
                                        if !v.toggled.remove(&p) {
                                            v.toggled.insert(p);
                                        }
                                        cx.notify()
                                    } else {
                                        v.open_file(&p, None, cx)
                                    }
                                })
                            })
                            .into_any_element()
                    })
                    .collect()
            }
        })
        .track_scroll(&self.tree_list)
        .flex_1();
        div()
            .flex_1()
            .min_h_0()
            .flex()
            .flex_col()
            .gap(u(8.))
            .child(Self::field(&self.filter, t, "search"))
            .child(header)
            .child(div().flex_1().min_h_0().px(u(4.)).child(list.size_full()))
            .into_any_element()
    }

    fn search_pane(&mut self, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let at = self.at(cx);
        let mut rows: Vec<(Option<u32>, String, SharedString)> = vec![];
        if let Some((_, h)) = &self.hits {
            let mut last = String::new();
            for hit in &h.hits {
                if hit.path != last {
                    rows.push((None, hit.path.clone(), hit.path.clone().into()));
                    last = hit.path.clone();
                }
                rows.push((Some(hit.line), hit.path.clone(), hit.text.trim().to_string().into()));
            }
        }
        let rows = Rc::new(rows);
        let summary = match (&self.hits, &self.hit_error) {
            (_, Some(e)) => e.clone(),
            (Some((_, h)), None) => format!(
                "{} in {}{}",
                ui::plural(h.hits.len(), "line"),
                ui::plural(h.hits.iter().map(|x| &x.path).collect::<HashSet<_>>().len(), "file"),
                if h.cut { ", and more" } else { "" }
            ),
            _ => "Enter searches; a capital tells case apart".into(),
        };
        let list = uniform_list("files-hits", rows.len(), {
            let t = *t;
            let rows = rows.clone();
            move |range: Range<usize>, _: &mut Window, _: &mut App| {
                range
                    .map(|i| {
                        let (line, path, text) = rows[i].clone();
                        let me = me.clone();
                        let row = btn(ElementId::NamedInteger("hit".into(), i as u64), Kind::Row).with(|d| d.h(u(26.)).w_full());
                        match line {
                            None => row.child(ui::file_icon(&path, false, false, 16., &t)).child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .text_size(u(MD))
                                    .font_weight(FontWeight::MEDIUM)
                                    .child(path.clone()),
                            ),
                            Some(n) => row
                                .child(div().w(u(36.)).flex_none().text_color(t.fg3).text_size(u(SM)).child(n.to_string()))
                                .child(
                                    div()
                                        .flex_1()
                                        .min_w_0()
                                        .truncate()
                                        .font_family(MONO)
                                        .text_size(u(SM))
                                        .text_color(t.fg2)
                                        .child(text),
                                ),
                        }
                        .click(move |_, _, cx| {
                            let p = path.clone();
                            me.update(cx, |v, cx| v.open_file(&p, line, cx))
                        })
                        .into_any_element()
                    })
                    .collect()
            }
        })
        .flex_1();
        div()
            .flex_1()
            .min_h_0()
            .flex()
            .flex_col()
            .gap(u(8.))
            .child(Self::field(&self.search, t, "search"))
            .child(div().px(u(12.)).text_size(u(SM)).text_color(t.fg3).child(match at {
                Some((_, s)) => format!("{summary} · the review's {}", if s == Side::Base { "base" } else { "head" }),
                None => format!("{summary} · the working tree"),
            }))
            .child(div().flex_1().min_h_0().px(u(4.)).child(list.size_full()))
            .into_any_element()
    }

    fn header(&mut self, t: &Theme, covers: &[Cover], cx: &mut Context<Self>) -> AnyElement {
        let Some(path) = self.path.clone() else {
            return div().into_any_element();
        };
        let me = cx.entity();
        let parts: Vec<&str> = path.split('/').collect();
        let crumbs = div()
            .flex()
            .items_center()
            .gap(u(4.))
            .min_w_0()
            .overflow_hidden()
            .children(parts.iter().enumerate().map(|(i, p)| {
                let last = i + 1 == parts.len();
                div()
                    .flex()
                    .items_center()
                    .gap(u(4.))
                    .when(i > 0, |d| d.child(icon("chevron-right", 12., t.fg3)))
                    .when(last, |d| d.child(ui::file_icon(&path, false, false, 16., t)))
                    .child(
                        div()
                            .text_size(u(MD))
                            .text_color(if last { t.fg } else { t.fg2 })
                            .when(last, |d| d.font_weight(FontWeight::MEDIUM))
                            .child(p.to_string()),
                    )
            }));
        let md = path.ends_with(".md") || path.ends_with(".markdown");
        let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me.clone());
        let ws = self.ws.clone();
        let ws2 = self.ws.clone();
        let chips: Vec<(String, String, String)> = {
            let mut seen = HashSet::new();
            covers
                .iter()
                .filter(|c| seen.insert((c.doc.clone(), c.node.clone())))
                .map(|c| (c.doc.clone(), c.node.clone(), c.name.clone()))
                .take(6)
                .collect()
        };
        let p_vs = path.clone();
        div()
            .h(u(48.))
            .flex_none()
            .px(u(16.))
            .flex()
            .items_center()
            .gap(u(8.))
            .border_b_1()
            .border_color(t.border)
            .child(crumbs)
            .children(chips.into_iter().enumerate().map(|(i, (doc, node, name))| {
                let ws = ws.clone();
                btn(ElementId::NamedInteger("cover-chip".into(), i as u64), Kind::Ghost)
                    .small()
                    .tip(format!("{doc}: open its node in the Docs"))
                    .with(move |d| d.h(u(24.)).px(u(8.)).text_size(u(SM)))
                    .child(div().size(u(6.)).rounded_full().bg(t.lines[i % 7]))
                    .child(name)
                    .click(move |_, _, cx| {
                        let (doc, node) = (doc.clone(), node.clone());
                        ws.update(cx, |w, cx| {
                            w.go(
                                Route {
                                    view: View::Docs,
                                    doc: Some(doc),
                                    node: Some(node),
                                    ..Default::default()
                                },
                                cx,
                            )
                        })
                    })
            }))
            .child(div().flex_1())
            .when(md, |d| {
                d.child(
                    btn("md-source", Kind::Ghost)
                        .small()
                        .on(self.source)
                        .child(if self.source { "Rendered" } else { "Source" })
                        .click(move |_, _, cx| {
                            m1.update(cx, |v, cx| {
                                v.source = !v.source;
                                cx.notify()
                            })
                        }),
                )
            })
            .child(
                btn("blame", Kind::Ghost)
                    .small()
                    .on(self.blame_on)
                    .tip("Who last changed each line (b)")
                    .child(icon("history", 14., t.fg2))
                    .child("Blame")
                    .click(move |_, _, cx| m2.update(cx, |v, cx| v.toggle_blame(cx))),
            )
            .child(
                btn("open-vscode", Kind::Ghost)
                    .small()
                    .tip("Open in VS Code (.)")
                    .child(icon("external", 14., t.fg2))
                    .click(move |_, _, cx| {
                        let p = p_vs.clone();
                        ws2.update(cx, |w, cx| {
                            let root = w.project.as_ref().and_then(|p| p.root.clone()).unwrap_or_default();
                            let line = w.route.line.unwrap_or(1);
                            cx.open_url(&format!("vscode://file/{root}/{p}:{line}"));
                        })
                    }),
            )
            .child(
                btn("side-toggle", Kind::Icon)
                    .on(self.side_open)
                    .tip("Its outline and history")
                    .child(icon("panel-right", 16., t.fg2))
                    .click(move |_, _, cx| {
                        m3.update(cx, |v, cx| {
                            v.side_open = !v.side_open;
                            cx.notify()
                        })
                    }),
            )
            .when(false, |d| {
                d.child(
                    div()
                        .id("never")
                        .on_click(move |_: &ClickEvent, _, cx| m4.update(cx, |_, cx| cx.notify())),
                )
            })
            .into_any_element()
    }

    fn code(&mut self, t: &Theme, covers: Rc<Vec<Cover>>, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let lines = self.lines.clone();
        let colours = self.colours.get(&t.dark).cloned();
        let blame = self.blame.clone().filter(|_| self.blame_on);
        let code_px = theme::prefs(cx).code;
        let row_h = (code_px * 1.6 * theme::prefs(cx).space).round();
        let aim = self.ws.read(cx).route.line.map(|l| (l, l)).or(self.picked);
        let touched = self.touched(cx);
        let me = cx.entity();
        let peek_at = self.peek.as_ref().map(|p| p.line);
        // Each commit's age among the file's, newest warmest
        let ages: Rc<HashMap<String, f32>> = Rc::new(blame.as_ref().map_or_else(HashMap::new, |b| {
            let times: Vec<(String, i64)> = b.commits.iter().map(|(r, c)| (r.clone(), parse_time(&c.date))).collect();
            let (lo, hi) = times.iter().fold((i64::MAX, i64::MIN), |(lo, hi), (_, t)| (lo.min(*t), hi.max(*t)));
            times
                .into_iter()
                .map(|(r, t)| (r, if hi > lo { (t - lo) as f32 / (hi - lo) as f32 } else { 1. }))
                .collect()
        }));
        let n = lines.len();
        let gutter = if blame.is_some() { 260. } else { 0. };
        let list = uniform_list("file-lines", n, {
            let t = *t;
            move |range: Range<usize>, _: &mut Window, _cx: &mut App| {
                range
                    .map(|i| {
                        let line_no = i as u32 + 1;
                        let text = lines[i].clone();
                        let spans = colours.as_ref().and_then(|c| c.get(i)).cloned().unwrap_or_default();
                        let cover = covers.iter().find(|c| c.lines.contains(&line_no));
                        let on_aim = aim.is_some_and(|(a, b)| line_no >= a && line_no <= b);
                        let me2 = me.clone();
                        let me3 = me.clone();
                        let me4 = me.clone();
                        let word_ranges = words(&text);
                        let text2 = text.clone();
                        let styled = StyledText::new(text.clone()).with_highlights(spans);
                        let interactive = InteractiveText::new(ElementId::NamedInteger("src".into(), i as u64), styled)
                            .on_click(word_ranges.clone(), {
                                let text = text2.clone();
                                move |ix, window, cx| {
                                    let m = window.modifiers();
                                    if m.control || m.platform {
                                        let w = text[word_ranges[ix].clone()].to_string();
                                        me2.update(cx, |v, cx| v.peek(line_no, w, m.shift, cx));
                                    }
                                }
                            })
                            .on_hover({
                                let text = text2.clone();
                                move |ix, _, _, cx| {
                                    if let Some(ix) = ix {
                                        let r = words(&text).into_iter().find(|r| r.start <= ix && ix < r.end);
                                        let w = r.map(|r| text[r].to_string());
                                        me4.update(cx, |v, _| v.hovered_word = w.map(|w| (line_no, w)));
                                    }
                                }
                            });
                        let who = blame.as_ref().and_then(|b| {
                            let l = b.lines.get(i)?;
                            let first = i == 0 || b.lines.get(i - 1).is_none_or(|p| p.rev != l.rev);
                            Some((l.rev.clone(), first, b.commits.get(&l.rev).cloned()))
                        });
                        div()
                            .id(ElementId::NamedInteger("fl".into(), i as u64))
                            .h(px(row_h * theme::zoom()))
                            .w_full()
                            .flex()
                            .items_center()
                            .font_family(MONO)
                            .text_size(u(code_px))
                            .when(on_aim, |d| d.bg(t.accent_soft2))
                            .when(!on_aim && touched.contains(&line_no), |d| d.bg(t.add_bg))
                            .when_some(who, |d, (rev, first, c)| {
                                let warm = ages.get(&rev).copied().unwrap_or(1.);
                                let me = me3.clone();
                                d.child(
                                    div()
                                        .id(ElementId::NamedInteger("bl".into(), i as u64))
                                        .w(u(gutter))
                                        .h_full()
                                        .flex_none()
                                        .flex()
                                        .items_center()
                                        .gap(u(6.))
                                        .px(u(8.))
                                        .border_l(px(3.))
                                        .border_color(theme::mix(t.amber_fill, t.border, warm))
                                        .font_family(theme::SANS)
                                        .text_size(u(SM))
                                        .text_color(t.fg2)
                                        .when(first, |d| {
                                            let c = c.clone();
                                            d.when_some(c, |d, c| {
                                                d.child(ui::avatar(&c.author, 16.))
                                                    .child(div().flex_1().min_w_0().truncate().child(c.subject.clone()))
                                                    .child(div().text_color(t.fg3).child(ui::ago(&c.date)))
                                            })
                                            .cursor_pointer()
                                            .on_click(move |_, _, cx| {
                                                let rev = rev.clone();
                                                me.update(cx, |v, cx| {
                                                    v.ws.update(cx, |w, cx| {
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
                                            })
                                        }),
                                )
                            })
                            .child(
                                div()
                                    .id(ElementId::NamedInteger("ln".into(), i as u64))
                                    .w(u(52.))
                                    .flex_none()
                                    .pr(u(12.))
                                    .flex()
                                    .justify_end()
                                    .text_color(if on_aim { t.accent } else { t.fg3 })
                                    .cursor_pointer()
                                    .hover(|s| s.text_color(t.accent))
                                    .on_mouse_down(MouseButton::Left, {
                                        let me = me.clone();
                                        move |e, _, cx| {
                                            let shift = e.modifiers.shift;
                                            me.update(cx, |v, cx| v.pick_line(line_no, shift, cx))
                                        }
                                    })
                                    .child(line_no.to_string()),
                            )
                            .child(
                                div()
                                    .w(u(3.))
                                    .h_full()
                                    .flex_none()
                                    .when_some(cover, |d, c| d.bg(theme::fade(t.lines[c.hue], 0.7))),
                            )
                            .child(div().pl(u(12.)).pr(u(24.)).whitespace_nowrap().text_color(t.fg).child(interactive))
                            .when(peek_at == Some(line_no), |d| d)
                            .into_any_element()
                    })
                    .collect()
            }
        })
        .with_horizontal_sizing_behavior(ListHorizontalSizingBehavior::Unconstrained)
        .with_width_from_item(longest(&self.lines))
        .track_scroll(&self.list);
        let scopes = self.scopes(t, row_h, cx);
        let _ = window;
        div()
            .relative()
            .flex_1()
            .min_h_0()
            .child(list.size_full())
            .children(scopes)
            .into_any_element()
    }

    /// The first lines of the scopes the view is inside, held at its top, each a way back up to its scope.
    fn scopes(&self, t: &Theme, row_h: f32, cx: &mut Context<Self>) -> Option<AnyElement> {
        let outline = self.outline.as_ref()?;
        let top = (-f32::from(self.list.0.borrow().base_handle.offset().y) / (row_h * theme::zoom())) as u32 + 1;
        let mut inside: Vec<&OutlineSymbol> = outline
            .iter()
            .filter(|o| o.kind != "heading" && o.line < top && top <= o.end)
            .collect();
        inside.sort_by_key(|o| o.line);
        if inside.is_empty() {
            return None;
        }
        let me = cx.entity();
        Some(
            div()
                .absolute()
                .top_0()
                .left_0()
                .right_0()
                .bg(t.bg)
                .border_b_1()
                .border_color(t.border)
                .font_family(MONO)
                .text_size(u(theme::prefs(cx).code))
                .children(inside.into_iter().take(4).enumerate().map(|(k, o)| {
                    let line = o.line;
                    let text = self.lines.get(line as usize - 1).cloned().unwrap_or_default();
                    let me = me.clone();
                    div()
                        .id(ElementId::NamedInteger("scope".into(), k as u64))
                        .h(px(row_h * theme::zoom()))
                        .flex()
                        .items_center()
                        .cursor_pointer()
                        .hover(|s| s.bg(t.hover))
                        .on_click(move |_, _, cx| {
                            me.update(cx, |v, _| {
                                v.list.scroll_to_item(line.saturating_sub(1) as usize, ScrollStrategy::Top)
                            })
                        })
                        .child(
                            div()
                                .w(u(52.))
                                .pr(u(12.))
                                .flex()
                                .justify_end()
                                .text_color(t.fg3)
                                .child(line.to_string()),
                        )
                        .child(div().pl(u(15.)).whitespace_nowrap().text_color(t.fg2).child(text))
                }))
                .into_any_element(),
        )
    }

    fn pick_line(&mut self, line: u32, shift: bool, cx: &mut Context<Self>) {
        self.picked = match (self.picked, shift) {
            (Some((a, _)), true) => Some((a.min(line), a.max(line))),
            _ => Some((line, line)),
        };
        let (a, b) = self.picked.unwrap_or((line, line));
        let file = self.path.clone();
        // A line number pressed puts those lines in the review session
        self.ws.update(cx, |w, cx| {
            w.pin(
                crate::types::Anchor {
                    file,
                    lines: Some((a, b)),
                    ..Default::default()
                },
                cx,
            );
        });
        if self.side == Side_::History {
            self.load_history(cx);
        }
        cx.notify();
    }

    /// The lines the review on screen changed in this file, after the change.
    fn touched(&self, cx: &App) -> Rc<HashSet<u32>> {
        let w = self.ws.read(cx);
        let Some(path) = &self.path else { return Rc::default() };
        let Some(r) = w.shown().and_then(|e| w.reviews.get(&e).cloned()) else {
            return Rc::default();
        };
        let mut out = HashSet::new();
        for f in r.files.iter().filter(|f| f.path == *path) {
            for h in &f.hunks {
                let mut n = h.new;
                for l in &h.lines {
                    match l.as_bytes().first() {
                        Some(b'+') => {
                            out.insert(n);
                            n += 1
                        }
                        Some(b'-') | Some(b'\\') => {}
                        _ => n += 1,
                    }
                }
            }
        }
        Rc::new(out)
    }

    fn side(&mut self, t: &Theme, covers: &[Cover], cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity();
        let picked = if self.side == Side_::Outline { 0 } else { 1 };
        let m1 = me.clone();
        let head = div().p(u(8.)).child(ui::segmented(
            "file-side",
            &["Outline", "History"],
            picked,
            120.,
            t,
            move |i, _, cx| {
                m1.update(cx, |v, cx| {
                    v.side = if i == 0 { Side_::Outline } else { Side_::History };
                    if v.side == Side_::History {
                        v.load_history(cx);
                    }
                    cx.notify()
                })
            },
        ));
        let body: AnyElement = match self.side {
            Side_::Outline => {
                let touched = self.touched(cx);
                let line_now = self.ws.read(cx).route.line;
                let items: Vec<OutlineSymbol> = self.outline.as_ref().map(|o| o.to_vec()).unwrap_or_default();
                let covers: Vec<Cover> = covers.to_vec();
                div()
                    .id("outline")
                    .flex_1()
                    .overflow_y_scroll()
                    .px(u(4.))
                    .children(items.into_iter().enumerate().map(|(i, o)| {
                        let me = me.clone();
                        let naming: Vec<&Cover> = covers.iter().filter(|c| c.lines.start == o.line).collect();
                        let changed = (o.line..=o.end).any(|l| touched.contains(&l));
                        let lit = line_now.is_some_and(|l| o.line <= l && l <= o.end);
                        let (line, name) = (o.line, o.name.clone());
                        btn(ElementId::NamedInteger("outline-row".into(), i as u64), Kind::Row)
                            .on(lit)
                            .with(move |d| d.w_full().h(u(28.)).pl(u(8. + 12. * o.depth as f32)))
                            .child(
                                div()
                                    .text_color(t.fg3)
                                    .text_size(u(XS))
                                    .font_family(MONO)
                                    .child(o.kind.chars().take(2).collect::<String>()),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .text_size(u(MD))
                                    .font_family(MONO)
                                    .child(name.clone()),
                            )
                            .child(
                                div().flex().gap(u(2.)).children(
                                    naming
                                        .into_iter()
                                        .take(2)
                                        .map(|c| div().size(u(6.)).rounded_full().bg(t.lines[c.hue])),
                                ),
                            )
                            .when(changed, |b| b.child(ui::dot(t.green)))
                            .click(move |_, _, cx| {
                                let n = name.clone();
                                me.update(cx, |v, cx| {
                                    v.ws.update(cx, |w, cx| {
                                        w.patch(
                                            |r| {
                                                r.line = Some(line);
                                                r.symbol = Some(n)
                                            },
                                            cx,
                                        )
                                    })
                                })
                            })
                    }))
                    .into_any_element()
            }
            Side_::History => {
                let commits = self.history.as_ref().map(|(_, c)| c.clone());
                let what = match (self.picked, &self.ws.read(cx).route.symbol) {
                    (Some((a, b)), _) => format!("lines {a}–{b}"),
                    (None, Some(s)) => s.clone(),
                    _ => "the file".into(),
                };
                div()
                    .id("history")
                    .flex_1()
                    .overflow_y_scroll()
                    .px(u(4.))
                    .child(
                        div()
                            .px(u(8.))
                            .pb(u(8.))
                            .text_size(u(SM))
                            .text_color(t.fg3)
                            .child(format!("The commits that changed {what}")),
                    )
                    .children(commits.iter().flat_map(|c| c.iter()).enumerate().map(|(i, c)| {
                        let me = me.clone();
                        let rev = c.rev.clone();
                        btn(ElementId::NamedInteger("history-row".into(), i as u64), Kind::Row)
                            .with(|d| d.w_full().h(u(44.)))
                            .child(ui::avatar(&c.author, 18.))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .flex()
                                    .flex_col()
                                    .child(div().truncate().text_size(u(MD)).child(ui::emoji_text(&c.subject, MD)))
                                    .child(
                                        div()
                                            .text_size(u(SM))
                                            .text_color(t.fg3)
                                            .child(format!("{} · {}", c.short, ui::ago(&c.date))),
                                    ),
                            )
                            .click(move |_, _, cx| {
                                let rev = rev.clone();
                                me.update(cx, |v, cx| {
                                    v.ws.update(cx, |w, cx| {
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
                            })
                    }))
                    .into_any_element()
            }
        };
        div()
            .w(u(300.))
            .flex_none()
            .h_full()
            .flex()
            .flex_col()
            .border_l_1()
            .border_color(t.border)
            .bg(t.bg2)
            .child(head)
            .child(body)
            .into_any_element()
    }

    fn peek_panel(&mut self, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = self.peek.as_ref()?;
        let me = cx.entity();
        let m1 = me.clone();
        let title = if p.uses {
            format!("Uses of {}", p.name)
        } else {
            format!("Where {} is defined", p.name)
        };
        let body: AnyElement = if let Some(e) = &p.error {
            div().text_color(t.red).child(e.clone()).into_any_element()
        } else if let Some(h) = &p.hits {
            div()
                .flex()
                .flex_col()
                .gap(u(2.))
                .children(h.hits.iter().take(200).enumerate().map(|(i, hit)| {
                    let me = me.clone();
                    let (path, line) = (hit.path.clone(), hit.line);
                    btn(ElementId::NamedInteger("use".into(), i as u64), Kind::Row)
                        .with(|d| d.w_full().h(u(24.)))
                        .child(
                            div()
                                .w(u(220.))
                                .truncate()
                                .text_size(u(SM))
                                .text_color(t.fg2)
                                .child(format!("{}:{}", hit.path, hit.line)),
                        )
                        .child(
                            div()
                                .flex_1()
                                .truncate()
                                .font_family(MONO)
                                .text_size(u(SM))
                                .child(hit.text.trim().to_string()),
                        )
                        .click(move |_, _, cx| {
                            let p = path.clone();
                            me.update(cx, |v, cx| {
                                v.peek = None;
                                v.open_file(&p, Some(line), cx)
                            })
                        })
                }))
                .into_any_element()
        } else if let Some(d) = &p.defs {
            if d.defs.is_empty() {
                div().text_color(t.fg3).child("No definition found by its name").into_any_element()
            } else {
                let def = &d.defs[p.tab.min(d.defs.len() - 1)];
                let tabs = d.defs.iter().enumerate().map(|(i, x)| {
                    let me = me.clone();
                    btn(ElementId::NamedInteger("def-tab".into(), i as u64), Kind::Ghost)
                        .small()
                        .on(i == p.tab)
                        .child(format!("{}:{}", x.path, x.lines.0))
                        .click(move |_, _, cx| {
                            me.update(cx, |v, cx| {
                                if let Some(p) = v.peek.as_mut() {
                                    p.tab = i;
                                }
                                cx.notify()
                            })
                        })
                });
                let (path, line) = (def.path.clone(), def.lines.0);
                let m2 = me.clone();
                div()
                    .flex()
                    .flex_col()
                    .gap(u(8.))
                    .child(div().flex().gap(u(4.)).children(tabs))
                    .child(
                        div()
                            .p(u(8.))
                            .rounded(u(theme::RADIUS_S))
                            .bg(t.bg2)
                            .font_family(MONO)
                            .text_size(u(SM))
                            .children(def.text.lines().take(40).map(|l| div().whitespace_nowrap().child(l.to_string()))),
                    )
                    .child(
                        div()
                            .flex()
                            .gap(u(8.))
                            .child(div().text_size(u(SM)).text_color(t.fg3).child("Matched by name"))
                            .child(btn("def-open", Kind::Ghost).small().child("Open").click(move |_, _, cx| {
                                let p = path.clone();
                                m2.update(cx, |v, cx| {
                                    v.peek = None;
                                    v.open_file(&p, Some(line), cx)
                                })
                            })),
                    )
                    .into_any_element()
            }
        } else {
            div().text_color(t.fg3).child("Looking…").into_any_element()
        };
        Some(
            ui::panel(t)
                .id("peek")
                .absolute()
                .bottom(u(16.))
                .left(u(16.))
                .right(u(16.))
                .max_h(relative(0.5))
                .overflow_y_scroll()
                .p(u(12.))
                .flex()
                .flex_col()
                .gap(u(8.))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .child(div().flex_1().font_weight(FontWeight::SEMIBOLD).child(title))
                        .child(btn("peek-close", Kind::Icon).child(icon("x", 14., t.fg2)).click(move |_, _, cx| {
                            m1.update(cx, |v, cx| {
                                v.peek = None;
                                cx.notify()
                            })
                        })),
                )
                .child(body)
                .into_any_element(),
        )
    }

    /// A Markdown file as it renders: its prose, its trees drawn as trees (parsed by the server, as the core reads them).
    fn markdown(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let text = self.lines.iter().map(|l| l.as_ref()).collect::<Vec<_>>().join("\n");
        let mut blocks: Vec<(bool, String)> = vec![];
        let mut fence = false;
        let mut cur = String::new();
        for l in text.lines() {
            let t_ = l.trim_start();
            if t_.starts_with("```") || t_.starts_with("~~~") {
                if fence {
                    blocks.push((true, std::mem::take(&mut cur)));
                } else if !cur.is_empty() {
                    blocks.push((false, std::mem::take(&mut cur)));
                }
                fence = !fence;
                continue;
            }
            cur.push_str(l);
            cur.push('\n');
        }
        if !cur.is_empty() {
            blocks.push((fence, cur));
        }
        // Trees the server hasn't parsed yet: asked for once
        let missing: Vec<String> = blocks
            .iter()
            .filter(|(code, b)| *code && b.lines().any(|l| l.contains("├── ") || l.contains("└── ")) && !self.trees.contains_key(b))
            .map(|(_, b)| b.clone())
            .collect();
        if !missing.is_empty() && self.tasks.len() < 64 {
            let server = self.ws.read(cx).server.clone();
            let name = self.name(cx);
            for m in &missing {
                self.trees.insert(m.clone(), Arc::new(Tree::default()));
            }
            let job = cx.background_spawn(async move {
                #[derive(serde::Deserialize)]
                struct Out {
                    trees: Vec<Tree>,
                }
                let out: crate::api::Result<Out> =
                    server.post(&format!("/api/parse?{}", of(&name)), &serde_json::json!({ "trees": missing }));
                out.map(|o| missing.into_iter().zip(o.trees).collect::<Vec<_>>())
            });
            self.tasks.push(cx.spawn(async move |this, cx| {
                if let Ok(pairs) = job.await {
                    this.update(cx, |this, cx| {
                        for (k, v) in pairs {
                            this.trees.insert(k, Arc::new(v));
                        }
                        cx.notify()
                    })
                    .ok();
                }
            }));
        }
        let path = self.path.clone().unwrap_or_default();
        div()
            .id("md")
            .flex_1()
            .overflow_y_scroll()
            .child(
                div()
                    .max_w(u(820.))
                    .mx_auto()
                    .px(u(32.))
                    .py(u(24.))
                    .flex()
                    .flex_col()
                    .gap(u(16.))
                    .children(blocks.into_iter().enumerate().map(|(i, (code, b))| {
                        let id = ElementId::NamedInteger(format!("md-{path}").into(), i as u64);
                        match self.trees.get(&b).filter(|t| code && !t.roots.is_empty()) {
                            Some(tree) => div()
                                .p(u(16.))
                                .rounded(u(theme::RADIUS_L))
                                .border_1()
                                .border_color(t.border)
                                .bg(t.surface)
                                .child(FlowTree::new(format!("md-tree-{i}"), groups(tree, &HashSet::new(), None)).render(window, cx).pb(u(8.)))
                                .into_any_element(),
                            None if code => div()
                                .p(u(12.))
                                .rounded(u(theme::RADIUS_S))
                                .bg(t.bg2)
                                .font_family(MONO)
                                .text_size(u(SM))
                                .children(b.lines().map(|l| div().whitespace_nowrap().child(l.to_string())))
                                .into_any_element(),
                            None => md::prose(&id, &b, t),
                        }
                    })),
            )
            .into_any_element()
    }
}

/// The longest line's index, for the list's width.
fn longest(lines: &[SharedString]) -> Option<usize> {
    lines.iter().enumerate().max_by_key(|(_, l)| l.len()).map(|(i, _)| i)
}

/// An ISO 8601 time as seconds, for ordering.
fn parse_time(iso: &str) -> i64 {
    iso.chars()
        .filter(char::is_ascii_digit)
        .take(14)
        .collect::<String>()
        .parse()
        .unwrap_or(0)
}

impl Render for FilesView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let covers = Rc::new(self.covers());
        let me = cx.entity();
        let sidebar = self.sidebar(&t, window, cx);
        let md = self.path.as_deref().is_some_and(|p| p.ends_with(".md") || p.ends_with(".markdown")) && !self.source && !self.blame_on;
        let main: AnyElement = match &self.path {
            None => div()
                .flex_1()
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .gap(u(8.))
                .text_color(t.fg3)
                .child(icon("code", 28., t.fg3))
                .child("Pick a file, or search the code")
                .into_any_element(),
            Some(_) => {
                let header = self.header(&t, &covers, cx);
                let body = if md {
                    self.markdown(&t, window, cx)
                } else {
                    self.code(&t, covers.clone(), window, cx)
                };
                let side = self.side_open.then(|| self.side(&t, &covers, cx));
                let peek = self.peek_panel(&t, cx);
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .child(header)
                    .child(
                        div()
                            .flex_1()
                            .min_h_0()
                            .flex()
                            .relative()
                            .child(div().flex_1().min_w_0().flex().flex_col().child(body))
                            .children(side)
                            .children(peek),
                    )
                    .into_any_element()
            }
        };
        let (m1, m2, m3, m4, m5, m6) = (me.clone(), me.clone(), me.clone(), me.clone(), me.clone(), me.clone());
        div()
            .id("files")
            .key_context("Files")
            .track_focus(&self.focus)
            .on_action(move |_: &ToggleBlame, _, cx| m1.update(cx, |v, cx| v.toggle_blame(cx)))
            .on_action(move |_: &Peek, _, cx| {
                m2.update(cx, |v, cx| {
                    if let Some((l, w)) = v.hovered_word.clone() {
                        v.peek(l, w, false, cx)
                    }
                })
            })
            .on_action(move |_: &Uses, _, cx| {
                m3.update(cx, |v, cx| {
                    if let Some((l, w)) = v.hovered_word.clone() {
                        v.peek(l, w, true, cx)
                    }
                })
            })
            .on_action(move |_: &Down, _, cx| {
                m4.update(cx, |v, cx| {
                    v.walk += 1;
                    cx.notify()
                })
            })
            .on_action(move |_: &Up, _, cx| {
                m5.update(cx, |v, cx| {
                    v.walk = v.walk.saturating_sub(1);
                    cx.notify()
                })
            })
            .on_action(move |_: &Open, _, cx| m6.update(cx, |v, cx| v.open_walked(cx)))
            .flex_1()
            .min_w_0()
            .flex()
            .child(sidebar)
            .child(main)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_names_a_click_reads() {
        let l = "  const total = rows.reduce((sum, r) => sum + r.id, 0)";
        let w: Vec<&str> = words(l).into_iter().map(|r| &l[r]).collect();
        assert_eq!(w, ["const", "total", "rows", "reduce", "sum", "r", "sum", "r", "id"]);
    }

    #[test]
    fn reads_a_search_as_the_box_does() {
        assert_eq!(
            query_of("send path:src/"),
            ("send".into(), false, false, vec!["src/".into()], false)
        );
        assert_eq!(query_of("/se.d/"), ("se.d".into(), true, false, vec![], false));
        assert_eq!(query_of("Send").2, true);
        assert_eq!(query_of("symbol:send").4, true);
    }
}

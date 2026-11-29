//! The box (⌘/Ctrl+K, or /), as the web app's (apps/local/app/ui/Palette.tsx, apps/local/app/lib/box.ts): one box for every place and
//! command, opening on the ones you opened from it last (kept per project, the newest first, eight at most). A prefix narrows it, as
//! VS Code's Quick Open does: `>` the commands, each with its key; `@` the symbols of the file open in Files or of the change picked, `:`
//! a line of it; `#` symbols anywhere (the ones tree docs name as you type, a whole name looked up where the code defines it); a number
//! a PR; `?` the prefixes; `contents:`, `message:` and `path:` search the history, each commit opening its review. Tab and Shift+Tab
//! cycle the scopes, keeping what you typed. It opens from the top on a spring; its list is virtualized. A file's outline and the trees'
//! nodes come from the server (/api/outline, /api/nodes), which runs the core as the web app does in the page.
//!
//! Also where you'd edit (apps/local/app/ui/where.ts, apps/local/app/lib/editor.ts): `.` and the box open VS Code at the line you're
//! on, or GitHub there.

use crate::api::{enc, of};
use crate::input::{InputEvent, TextInput};
use crate::store::{Mode, Route, View, Workspace};
use crate::theme::{self, BASE, LG, MD, RADIUS_L, RADIUS_S, RADIUS_XS, SM, SPRING, Theme, XS, u};
use crate::types::*;
use crate::ui::{self, icon};
use gpui::{
    AnimationExt, App, AppContext, BoxShadow, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, HighlightStyle,
    InteractiveElement, IntoElement, KeyBinding, Keystroke, ParentElement, Pixels, Render, ScrollStrategy, SharedString, SpringAnimation,
    StatefulInteractiveElement, Styled, StyledText, Subscription, Task, UniformListScrollHandle, Window, actions, div, point,
    prelude::FluentBuilder, px, uniform_list,
};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

// The box's rules, ported from apps/local/app/lib/box.ts with its tests

/// What the box searches, by the prefix its query starts with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    All,
    Commands,
    File,
    Symbols,
    Line,
    History,
    Pr,
    Help,
}

/// The scopes Tab cycles, in its order, each with its prefix.
pub const SCOPES: [(Scope, &str, &str); 6] = [
    (Scope::All, "", "Everything"),
    (Scope::Commands, ">", "Commands"),
    (Scope::File, "@", "In this file"),
    (Scope::Symbols, "#", "Symbols"),
    (Scope::Line, ":", "Line"),
    (Scope::History, "contents:", "History"),
];

/// A query read by its prefix: `>` commands, `@` symbols in the open file, `#` symbols anywhere, `:` a line, `?` the prefixes, a
/// number a PR; `contents:` or `message:` anywhere in it, a history search.
pub fn read(q: &str) -> (Scope, String) {
    let s = q.trim();
    if let Some((scope, prefix, _)) = SCOPES.iter().find(|(_, p, _)| !p.is_empty() && s.starts_with(p)) {
        return (*scope, s[prefix.len()..].trim().to_string());
    }
    let history = s
        .split_whitespace()
        .any(|w| w.starts_with("contents:") || w.starts_with("message:"))
        || s.starts_with("contents:")
        || s.starts_with("message:");
    if history {
        return (Scope::History, s.to_string());
    }
    if s.starts_with('?') {
        return (Scope::Help, String::new());
    }
    let pr = !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    (if pr { Scope::Pr } else { Scope::All }, s.to_string())
}

/// A history search, as Sublime Merge writes it: `contents:` what lines added or removed held, `message:`, `path:`; each runs to the
/// next.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct HistoryQuery {
    pub contents: Option<String>,
    pub message: Option<String>,
    pub paths: Vec<String>,
}

pub fn history_of(q: &str) -> HistoryQuery {
    let mut out = HistoryQuery::default();
    // Each key starts at the query's start or after whitespace, and runs to the next key
    let keys = ["contents:", "message:", "path:"];
    let mut marks: Vec<(usize, usize, &str)> = vec![];
    for (i, _) in q.char_indices() {
        if i > 0 && !q[..i].ends_with(char::is_whitespace) {
            continue;
        }
        if let Some(k) = keys.iter().find(|k| q[i..].starts_with(**k)) {
            marks.push((i, i + k.len(), k.trim_end_matches(':')));
        }
    }
    for (n, (_, from, key)) in marks.iter().enumerate() {
        let to = marks.get(n + 1).map_or(q.len(), |m| m.0);
        let value = q[*from..to].trim();
        if value.is_empty() {
            continue;
        }
        match *key {
            "path" => out.paths.extend(value.split_whitespace().map(str::to_string)),
            "contents" => out.contents = Some(value.to_string()),
            _ => out.message = Some(value.to_string()),
        }
    }
    out
}

/// The query with the next scope's prefix in place of its own, or the one before: what was typed stays.
pub fn cycle(q: &str, back: bool) -> String {
    let (scope, text) = read(q);
    let i = SCOPES.iter().position(|s| s.0 == scope).unwrap_or(0);
    let n = SCOPES.len();
    format!("{}{text}", SCOPES[(i + if back { n - 1 } else { 1 }) % n].1)
}

/// A place a route names, as the box keeps it among your recents.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Place {
    pub view: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entry: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub doc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side: Option<Side>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pr: Option<String>,
}

impl Place {
    pub fn of(r: &Route) -> Place {
        Place {
            view: r.view.label().to_lowercase(),
            entry: r.entry.clone(),
            doc: r.doc.clone(),
            node: r.node.clone(),
            file: r.file.clone(),
            line: r.line,
            symbol: r.symbol.clone(),
            side: r.side,
            pr: r.pr.clone(),
        }
    }
    pub fn route(&self) -> Route {
        Route {
            view: View::ALL
                .into_iter()
                .find(|v| v.label().eq_ignore_ascii_case(&self.view))
                .unwrap_or_default(),
            entry: self.entry.clone(),
            doc: self.doc.clone(),
            node: self.node.clone(),
            file: self.file.clone(),
            line: self.line,
            symbol: self.symbol.clone(),
            side: self.side,
            pr: self.pr.clone(),
            ..Default::default()
        }
    }
}

/// A place or a command the box opened, kept for next time: a place by its route, a command by its label.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Recent {
    pub group: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub route: Option<Place>,
    /// The file a place opens, for its icon.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

/// The recents with one more: the newest first, each once, at most `max`.
pub fn remember(list: &[Recent], r: Recent, max: usize) -> Vec<Recent> {
    let mut out = vec![r.clone()];
    out.extend(
        list.iter()
            .filter(|x| x.group != r.group || x.label != r.label || x.hint != r.hint)
            .cloned(),
    );
    out.truncate(max);
    out
}

/// A subsequence match of `q` in `s`, in any case: a score (higher is better) and the characters matched; None when it doesn't match
/// (apps/local/app/lib/util.ts#fuzzy).
pub fn fuzzy(q: &str, s: &str) -> Option<(f32, Vec<usize>)> {
    if q.is_empty() {
        return Some((0., vec![]));
    }
    let low = |x: &str| -> Vec<char> { x.chars().map(|c| c.to_lowercase().next().unwrap_or(c)).collect() };
    let (a, b) = (low(q), low(s));
    let gap = |c: char| c.is_whitespace() || matches!(c, '/' | '.' | '_' | '-');
    if let Some(whole) = (0..=b.len().saturating_sub(a.len())).find(|&i| b.len() >= a.len() && b[i..i + a.len()] == a[..]) {
        let start = whole == 0 || gap(b[whole - 1]);
        let score = 1000. - whole as f32 * 2. - (b.len() - a.len()) as f32 * 0.1 + if start { 200. } else { 0. };
        return Some((score, (whole..whole + a.len()).collect()));
    }
    let (mut hits, mut score, mut j) = (Vec::<usize>::new(), 0f32, 0);
    for (i, &c) in b.iter().enumerate() {
        if j == a.len() {
            break;
        }
        if c != a[j] {
            continue;
        }
        score += if i == 0 || gap(b[i - 1]) {
            12.
        } else if hits.last() == Some(&(i.wrapping_sub(1))) {
            8.
        } else {
            1.
        };
        hits.push(i);
        j += 1;
    }
    (j == a.len()).then(|| (score - b.len() as f32 * 0.05, hits))
}

// Where you'd edit, ported from apps/local/app/lib/editor.ts with its tests

/// Percent-encodes a path as encodeURI does.
fn enc_uri(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b";,/?:@&=+$-_.!~*'()#".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// A file at a line in VS Code, by its absolute path: `vscode://file/<path>:<line>`, a Windows drive's path too.
pub fn vscode_url(root: &str, path: &str, line: u32) -> String {
    format!("vscode://file/{}:{line}", enc_uri(format!("{root}/{path}").trim_start_matches('/')))
}

/// A file on GitHub at a commit or branch, at a line when given.
pub fn github_url(repo: &str, rev: &str, path: &str, line: Option<u32>) -> String {
    let p: Vec<String> = path.split('/').map(enc).collect();
    format!(
        "{repo}/blob/{rev}/{}{}",
        p.join("/"),
        line.map(|l| format!("#L{l}")).unwrap_or_default()
    )
}

/// The first changed line of a hunk, as the web app finds it: its new side's first line, stepped past what didn't change.
fn first_changed(h: &Hunk) -> u32 {
    let mut n = h.new;
    for l in &h.lines {
        match l.as_bytes().first() {
            Some(b'+') => break,
            Some(b'-') | Some(b'\\') => {}
            _ => n += 1,
        }
    }
    n.max(1)
}

/// Where you are, as a file and a line, when the route alone says it: Files' line, or a review's change picked (its first changed
/// line). A node is at its first code place, which the server's trees name: see `place_here`.
fn route_place(ws: &Workspace) -> Option<(String, u32)> {
    let r = &ws.route;
    if r.view == View::Files {
        return r.file.clone().map(|f| (f, r.line.unwrap_or(1)));
    }
    let review = r.entry.as_ref().and_then(|e| ws.reviews.get(e));
    if r.view == View::Review
        && let (Some(rv), Some(file)) = (review, &r.file)
        && let Some(f) = rv.files.iter().find(|x| &x.path == file)
    {
        let line = r.hunk.and_then(|h| f.hunks.get(h)).map_or(1, first_changed);
        return Some((f.path.clone(), line));
    }
    None
}

/// Where you are, then `then` with it: the route's place, else the node picked at its first code place (a symbol where the core
/// finds it).
pub fn place_here(
    ws: &mut Workspace,
    cx: &mut Context<Workspace>,
    then: impl FnOnce(&mut Workspace, Option<(String, u32)>, &mut Context<Workspace>) + 'static,
) {
    if let Some(p) = route_place(ws) {
        return then(ws, Some(p), cx);
    }
    let r = ws.route.clone();
    let (Some(doc), Some(node)) = (r.doc.clone(), r.node.clone()) else {
        return then(ws, None, cx);
    };
    if r.view != View::Review && r.view != View::Docs {
        return then(ws, None, cx);
    }
    let q = format!(
        "/api/nodes?{}{}",
        of(&ws.name),
        r.entry
            .filter(|_| r.view == View::Review)
            .map(|e| format!("&entry={}", enc(&e)))
            .unwrap_or_default()
    );
    let name = ws.name.clone();
    ws.fetch(
        cx,
        move |s| {
            let flows = s.get::<Vec<FlowNodes>>(&q)?;
            let pl = flows
                .into_iter()
                .find(|f| f.doc == doc)
                .and_then(|f| f.nodes.into_iter().find(|n| n.id == node))
                .and_then(|n| n.places.into_iter().next());
            let Some(pl) = pl else { return Ok(None) };
            let line = match (pl.line, &pl.symbol) {
                (Some(l), _) => l,
                (None, Some(sym)) => s
                    .get::<Vec<OutlineSymbol>>(&format!("/api/outline?{}&path={}", of(&name), enc(&pl.path)))
                    .ok()
                    .and_then(|o| o.into_iter().find(|d| &d.path == sym).map(|d| d.line))
                    .unwrap_or(1),
                _ => 1,
            };
            Ok(Some((pl.path, line)))
        },
        move |ws, r, cx| then(ws, r.ok().flatten(), cx),
    );
}

/// `.`: VS Code at the line you're on, in the working tree it's in: a worktree's, or the one its branch is checked out in.
pub fn open_in_editor(ws: &mut Workspace, cx: &mut Context<Workspace>) {
    let Some(root) = ws.project.as_ref().and_then(|p| p.root.clone()) else {
        return ws.toast("Opening VS Code needs the repo's folder", cx);
    };
    place_here(ws, cx, move |ws, at, cx| {
        let Some((path, line)) = at else {
            return ws.toast("Point at a line in Files, or pick a change or a node, first", cx);
        };
        let e = ws.route.entry.as_ref().and_then(|e| ws.entry(e));
        let dir = match e.map(|e| (&e.target, &e.worktree)) {
            Some((Target::Worktree { path }, _)) => path.clone(),
            Some((_, Some(w))) => w.clone(),
            _ => root,
        };
        cx.open_url(&vscode_url(&dir, &path, line));
    });
}

/// The same place on GitHub: the line at its commit or branch, else the PR, commit or branch picked, else the repo.
pub fn open_on_github(ws: &mut Workspace, cx: &mut Context<Workspace>) {
    let Some(p) = ws.project.clone() else { return };
    let Some(hub) = p.github.clone() else {
        return ws.toast("This repo's origin isn't on GitHub", cx);
    };
    let r = ws.route.clone();
    if r.view == View::Prs
        && let Some(n) = r.pr.as_deref().and_then(|x| x.strip_prefix("pr:"))
    {
        return cx.open_url(&format!("{hub}/pull/{n}"));
    }
    place_here(ws, cx, move |ws, at, cx| {
        let entry = ws.route.entry.clone().unwrap_or_default();
        let (kind, rest) = entry.split_once(':').unwrap_or(("", ""));
        let rev = if ws.route.side == Some(Side::Base) && at.is_some() {
            ws.reviews
                .get(&entry)
                .and_then(|rv| rv.repos.iter().find(|x| x.path.is_empty()).map(|x| x.base.clone()))
        } else if kind == "branch" || kind == "commit" {
            Some(rest.to_string())
        } else {
            Some(p.head.branch.clone().unwrap_or(p.head.rev.clone()))
        };
        let url = match (at, rev) {
            (Some((path, line)), Some(rev)) => github_url(&hub, &rev, &path, Some(line)),
            (_, Some(rev)) if kind == "commit" => format!("{hub}/commit/{rev}"),
            (_, Some(rev)) if kind == "branch" => format!("{hub}/tree/{rev}"),
            _ => hub.clone(),
        };
        let _ = ws;
        cx.open_url(&url);
    });
}

// The box itself

actions!(palette, [NextScope, PrevScope]);

pub fn bind_keys(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new("tab", NextScope, Some("Palette")),
        KeyBinding::new("shift-tab", PrevScope, Some("Palette")),
    ]);
}

/// A command the box runs.
#[derive(Clone, Debug, PartialEq)]
pub enum Cmd {
    Theme,
    FilterFiles,
    Settings,
    Session,
    Keys,
    Editor,
    GitHub,
    SearchCode,
    Blame,
    Mode(Mode),
    Prefix(&'static str),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Glyph {
    Icon(&'static str),
    File(String),
    /// A symbol's kind, as an outline marks it
    Kind(String),
}

#[derive(Clone, Debug)]
pub struct Item {
    pub group: SharedString,
    pub label: SharedString,
    pub hint: Option<SharedString>,
    pub keys: Vec<SharedString>,
    pub glyph: Glyph,
    pub route: Option<Route>,
    pub run: Option<Cmd>,
    pub path: Option<String>,
    pub kept: Option<Recent>,
}

impl Item {
    fn place(group: &str, label: impl Into<SharedString>, glyph: Glyph, route: Route) -> Item {
        Item {
            group: group.to_string().into(),
            label: label.into(),
            hint: None,
            keys: vec![],
            glyph,
            route: Some(route),
            run: None,
            path: None,
            kept: None,
        }
    }
    fn hint(mut self, h: impl Into<SharedString>) -> Self {
        self.hint = Some(h.into());
        self
    }
    fn path(mut self, p: &str) -> Self {
        self.path = Some(p.to_string());
        self
    }
}

/// What each scope's query asks for, said in the box while it's empty.
fn ask(scope: Scope) -> &'static str {
    match scope {
        Scope::All => "Search changes, flows, nodes, files…  > commands  @ in this file  # symbols  : line",
        Scope::Commands => "Run a command…",
        Scope::File => "Go to a symbol in this file…",
        Scope::Symbols => "Go to a symbol: the ones tree docs name, or where a whole name is defined…",
        Scope::Line => "Go to a line in this file…",
        Scope::History => "The commits whose added or removed lines held it: contents:word  path:src/  message:word…",
        Scope::Pr => "A PR by its number…",
        Scope::Help => "The prefixes, each its own search…",
    }
}

/// The main modifier as the keys show it.
pub fn mod_key() -> &'static str {
    if cfg!(target_os = "macos") { "⌘" } else { "Ctrl" }
}

fn keys(k: &[&str]) -> Vec<SharedString> {
    k.iter().map(|x| SharedString::from(x.to_string())).collect()
}

/// The file open where the box was opened (Files, or a change picked in a review), and the side of a review it's read on.
fn open_file(ws: &Workspace) -> Option<(String, Option<(String, Side)>)> {
    let r = &ws.route;
    if r.view != View::Files && r.view != View::Review {
        return None;
    }
    let file = r.file.clone()?;
    let changed = r
        .entry
        .as_ref()
        .and_then(|e| ws.reviews.get(e))
        .is_some_and(|rv| rv.files.iter().any(|f| f.path == file));
    let at = match (&r.entry, r.view) {
        (Some(e), View::Review) if changed => Some((e.clone(), Side::Head)),
        (Some(e), View::Files) if changed => r.side.map(|s| (e.clone(), s)),
        _ => None,
    };
    Some((file, at))
}

/// What an outline was read for: a file, on a side of a review or in the working tree.
fn outline_key(path: &str, at: &Option<(String, Side)>) -> String {
    match at {
        Some((e, s)) => format!("{path}\0{e}\0{}", s.as_str()),
        None => path.to_string(),
    }
}

/// The recents kept for each project, in box.json beside the settings.
fn recents_file() -> std::path::PathBuf {
    crate::settings::dir().join("box.json")
}

fn load_recents(project: &str) -> Vec<Recent> {
    std::fs::read(recents_file())
        .ok()
        .and_then(|b| serde_json::from_slice::<BTreeMap<String, Vec<Recent>>>(&b).ok())
        .and_then(|mut all| all.remove(project))
        .unwrap_or_default()
}

fn save_recents(project: &str, list: &[Recent]) {
    let f = recents_file();
    let mut all: BTreeMap<String, Vec<Recent>> = std::fs::read(&f)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    all.insert(project.to_string(), list.to_vec());
    let tmp = f.with_extension("json.tmp");
    let _ = std::fs::create_dir_all(crate::settings::dir());
    if serde_json::to_vec_pretty(&all).is_ok_and(|b| std::fs::write(&tmp, b).is_ok()) {
        let _ = std::fs::rename(&tmp, &f);
    }
}

/// Every item a word can find: the views, the changes, the flows and their nodes, the files they name, the commands.
fn items(ws: &Workspace, nodes: &[FlowNodes], cx: &App) -> Vec<Item> {
    let Some(p) = ws.project.as_ref() else { return vec![] };
    let r = &ws.route;
    let mut out = vec![];
    for (view, glyph, key) in [
        (View::Overview, "pulse", "o"),
        (View::Review, "columns", "r"),
        (View::Wizard, "wand", "w"),
        (View::Prs, "branch", "p"),
        (View::Files, "code", "f"),
        (View::Docs, "orbit", "d"),
    ] {
        let entry = r.entry.clone().or_else(|| {
            matches!(view, View::Review | View::Wizard)
                .then(|| {
                    p.entries
                        .iter()
                        .find(|e| !matches!(e.target, Target::Commit { .. }))
                        .or(p.entries.first())
                })
                .flatten()
                .map(|e| e.id.clone())
        });
        let mut it = Item::place(
            "Go to",
            view.label(),
            Glyph::Icon(glyph),
            Route {
                view,
                entry,
                ..Default::default()
            },
        );
        it.keys = keys(&["g", key]);
        out.push(it);
    }
    for e in &p.entries {
        let glyph = match e.target {
            Target::Branch { .. } => "branch",
            Target::Worktree { .. } => "worktree",
            Target::Commit { .. } => "commit",
        };
        let mut it = Item::place(
            "Changes",
            e.label.clone(),
            Glyph::Icon(glyph),
            Route {
                view: View::Review,
                entry: Some(e.id.clone()),
                ..Default::default()
            },
        );
        it.hint = e.subject.clone().map(Into::into);
        out.push(it);
    }
    let mut seen = HashSet::new();
    let mut files = vec![];
    for f in &p.catalog.flows {
        out.push(
            Item::place(
                "Flows",
                f.title.clone(),
                Glyph::Icon("book"),
                Route {
                    view: View::Docs,
                    doc: Some(f.path.clone()),
                    ..Default::default()
                },
            )
            .hint(f.path.clone()),
        );
        for n in nodes.iter().filter(|x| x.doc == f.path).flat_map(|x| x.nodes.iter()) {
            if !n.name.is_empty() {
                out.push(
                    Item::place(
                        "Nodes",
                        n.name.clone(),
                        Glyph::Icon("tree"),
                        Route {
                            view: View::Docs,
                            doc: Some(f.path.clone()),
                            node: Some(n.id.clone()),
                            ..Default::default()
                        },
                    )
                    .hint(f.title.clone()),
                );
            }
            for pl in &n.places {
                if seen.insert(pl.path.clone()) {
                    files.push(
                        Item::place(
                            "Files",
                            pl.path.clone(),
                            Glyph::File(pl.path.clone()),
                            Route {
                                view: View::Files,
                                file: Some(pl.path.clone()),
                                ..Default::default()
                            },
                        )
                        .path(&pl.path),
                    );
                }
            }
        }
    }
    out.append(&mut files);
    if let Some(cur) = r.entry.as_ref().and_then(|e| ws.reviews.get(e)) {
        for f in &cur.files {
            if seen.insert(f.path.clone()) {
                out.push(
                    Item::place(
                        "Files",
                        f.path.clone(),
                        Glyph::File(f.path.clone()),
                        Route {
                            view: View::Files,
                            file: Some(f.path.clone()),
                            entry: r.entry.clone(),
                            side: Some(Side::Head),
                            ..Default::default()
                        },
                    )
                    .hint("changed")
                    .path(&f.path),
                );
            }
        }
    }
    let mut act = |label: &str, glyph: &'static str, run: Cmd, k: &[&str]| {
        out.push(Item {
            group: "Commands".into(),
            label: label.to_string().into(),
            hint: None,
            keys: keys(k),
            glyph: Glyph::Icon(glyph),
            route: None,
            run: Some(run),
            path: None,
            kept: None,
        })
    };
    let m = mod_key();
    act("Switch theme: system, light or dark", "monitor", Cmd::Theme, &[]);
    act("Filter the files", "code", Cmd::FilterFiles, &["t"]);
    act("Settings", "gear", Cmd::Settings, &[","]);
    act("Write in the review session", "message", Cmd::Session, &["⇧", "N"]);
    act("Keyboard shortcuts", "keyboard", Cmd::Keys, &["?"]);
    act("Open in VS Code, at the line you are on", "external", Cmd::Editor, &["."]);
    if p.github.is_some() {
        act("Open on GitHub", "external", Cmd::GitHub, &[]);
    }
    act(
        "Search the code: words, /regex/, path:, symbol:",
        "search",
        Cmd::SearchCode,
        &["⇧", m, "F"],
    );
    if r.view == View::Files {
        act("Blame: who last changed each line", "history", Cmd::Blame, &["b"]);
    }
    if r.view == View::Review {
        act("Show the flags and the PR body", "command", Cmd::Mode(Mode::Flags), &["f"]);
        act("Show the coverage map", "command", Cmd::Mode(Mode::Map), &["m"]);
        act("Show flows beside code", "command", Cmd::Mode(Mode::Split), &["s"]);
    }
    let _ = cx;
    out
}

/// The symbols tree docs name, for #.
fn named(nodes: &[FlowNodes]) -> Vec<Item> {
    let mut seen = HashSet::new();
    let mut out = vec![];
    for pl in nodes.iter().flat_map(|f| f.nodes.iter()).flat_map(|n| n.places.iter()) {
        if let Some(sym) = &pl.symbol
            && seen.insert(format!("{}#{sym}", pl.path))
        {
            out.push(
                Item::place(
                    "Symbols tree docs name",
                    sym.clone(),
                    Glyph::Icon("code"),
                    Route {
                        view: View::Files,
                        file: Some(pl.path.clone()),
                        symbol: Some(sym.clone()),
                        ..Default::default()
                    },
                )
                .hint(pl.path.clone())
                .path(&pl.path),
            );
        }
    }
    out
}

/// A history search's answer, for the query it answers.
enum Found {
    Commits(String, Vec<Commit>),
    Why(String, String),
}

/// A row of the list: a group's heading, or an item shown.
#[derive(Clone, Copy)]
enum Row {
    Head(usize),
    Item(usize),
}

pub struct Palette {
    ws: Entity<Workspace>,
    pub input: Entity<TextInput>,
    focus: FocusHandle,
    /// Where focus was when the box opened: it goes back there
    back: Option<FocusHandle>,
    q: String,
    at: usize,
    recents: Vec<Recent>,
    recents_of: String,
    /// The trees' nodes and places, for the project and its catalog read last
    nodes: Arc<Vec<FlowNodes>>,
    nodes_of: Option<(String, usize)>,
    items: Vec<Item>,
    named: Vec<Item>,
    built_of: Option<(usize, usize, Option<String>, View, usize)>,
    outline: Option<(String, Vec<Item>)>,
    outline_asked: Option<String>,
    /// The changes the server had told when the outline was read
    outline_changes: u64,
    defs: Option<(String, Vec<Def>)>,
    found: Option<Found>,
    shown: Vec<(Item, Vec<usize>)>,
    rows: Vec<Row>,
    heads: Vec<SharedString>,
    scroll: UniformListScrollHandle,
    scopes: Rc<RefCell<Vec<gpui::Bounds<Pixels>>>>,
    /// How many times it opened: each opening springs in anew
    opened: u64,
    wait: Option<Task<()>>,
    reads: Vec<Task<()>>,
    _subs: Vec<Subscription>,
    /// A timing run's start of the last opening and of the last search
    pub t_open: Option<std::time::Instant>,
    pub t_search: Option<std::time::Instant>,
}

impl Focusable for Palette {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Palette {
    pub fn new(ws: Entity<Workspace>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let input = cx.new(|cx| TextInput::new(ask(Scope::All), cx));
        let subs = vec![
            cx.subscribe_in(&input, window, |this, input, ev: &InputEvent, window, cx| match ev {
                InputEvent::Changed => {
                    this.q = input.read(cx).text().to_string();
                    this.at = 0;
                    this.t_search = Some(std::time::Instant::now());
                    this.refresh(cx);
                }
                InputEvent::Submit => this.pick(this.at, window, cx),
                InputEvent::Cancel => this.close(window, cx),
                InputEvent::Up => this.walk(-1, cx),
                InputEvent::Down => this.walk(1, cx),
            }),
            cx.observe(&ws, |this, _, cx| {
                if this.is_open(cx) {
                    this.refresh(cx);
                }
                this.warm(cx);
            }),
        ];
        let mut p = Palette {
            ws,
            input,
            focus: cx.focus_handle(),
            back: None,
            q: String::new(),
            at: 0,
            recents: vec![],
            recents_of: String::new(),
            nodes: Arc::default(),
            nodes_of: None,
            items: vec![],
            named: vec![],
            built_of: None,
            outline: None,
            outline_asked: None,
            outline_changes: 0,
            defs: None,
            found: None,
            shown: vec![],
            rows: vec![],
            heads: vec![],
            scroll: UniformListScrollHandle::new(),
            scopes: Rc::default(),
            opened: 0,
            wait: None,
            reads: vec![],
            _subs: subs,
            t_open: None,
            t_search: None,
        };
        p.warm(cx);
        p
    }

    /// How many items it shows, and whether every answer it asked for came: what a timing run waits on.
    pub fn shown_count(&self) -> usize {
        self.shown.len()
    }

    pub fn settled(&self) -> bool {
        self.wait.as_ref().is_none_or(|t| t.is_ready()) && self.reads.iter().all(|t| t.is_ready())
    }

    fn is_open(&self, cx: &App) -> bool {
        self.ws.read(cx).palette
    }

    /// Reads the trees' nodes ahead, once a project and catalog: the box opens on them at once.
    fn warm(&mut self, cx: &mut Context<Self>) {
        let ws = self.ws.read(cx);
        let Some(p) = ws.project.as_ref() else { return };
        let key = (ws.name.clone(), Arc::as_ptr(p) as usize);
        if self.nodes_of.as_ref().is_some_and(|k| k.0 == key.0 && k.1 == key.1) {
            return;
        }
        // The same catalog keeps its nodes: only a new one reads them again
        let same = self.nodes_of.as_ref().is_some_and(|k| k.0 == key.0)
            && !self.nodes.is_empty()
            && self.nodes.len() == p.catalog.flows.len()
            && self.nodes.iter().zip(&p.catalog.flows).all(|(n, f)| n.doc == f.path);
        self.nodes_of = Some(key.clone());
        if same && ws.changes == 0 {
            return;
        }
        let path = format!("/api/nodes?{}", of(&key.0));
        self.read(path, cx, move |this, r: crate::api::Result<Vec<FlowNodes>>, cx| {
            if let Ok(n) = r
                && this.nodes_of.as_ref().is_some_and(|k| k.0 == key.0)
            {
                this.nodes = Arc::new(n);
                this.built_of = None;
                if this.is_open(cx) {
                    this.refresh(cx);
                }
            }
        });
    }

    /// A read on the background executor, then `then` here.
    fn read<T: serde::de::DeserializeOwned + Send + 'static>(
        &mut self,
        path: String,
        cx: &mut Context<Self>,
        then: impl FnOnce(&mut Self, crate::api::Result<T>, &mut Context<Self>) + 'static,
    ) {
        let server = self.ws.read(cx).server.clone();
        let job = cx.background_spawn(async move { server.get::<T>(&path) });
        let task = cx.spawn(async move |this, cx| {
            let r = job.await;
            this.update(cx, |this, cx| then(this, r, cx)).ok();
        });
        self.reads.retain(|t| !t.is_ready());
        self.reads.push(task);
    }

    /// Opens the box on an empty query, its field focused; focus goes back where it was when it closes.
    pub fn open(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.t_open.get_or_insert_with(std::time::Instant::now);
        self.back = window.focused(cx);
        self.opened += 1;
        self.q.clear();
        self.at = 0;
        // A file's outline read before stays while nothing changed since: @ answers at once
        let changes = self.ws.read(cx).changes;
        if self.outline_changes != changes {
            self.outline = None;
            self.outline_asked = None;
            self.outline_changes = changes;
        }
        self.found = None;
        self.input.update(cx, |i, cx| i.set_text("", cx));
        let name = self.ws.read(cx).name.clone();
        if self.recents_of != name {
            self.recents = load_recents(&name);
            self.recents_of = name;
        }
        window.focus(&self.input.focus_handle(cx), cx);
        self.refresh(cx);
    }

    pub fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.ws.update(cx, |w, cx| {
            w.palette = false;
            cx.notify()
        });
        self.give_back(window, cx);
    }

    fn give_back(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(f) = self.back.take() {
            window.focus(&f, cx);
        }
    }

    fn set_query(&mut self, q: String, window: &mut Window, cx: &mut Context<Self>) {
        self.input.update(cx, |i, cx| i.set_text(q, cx));
        window.focus(&self.input.focus_handle(cx), cx);
    }

    fn walk(&mut self, by: isize, cx: &mut Context<Self>) {
        if self.shown.is_empty() {
            return;
        }
        self.at = (self.at as isize + by).clamp(0, self.shown.len() as isize - 1) as usize;
        if let Some(row) = self.rows.iter().position(|r| matches!(r, Row::Item(i) if *i == self.at)) {
            // Its heading comes into view with the first item under it
            let row = if row == 1 { 0 } else { row };
            self.scroll.scroll_to_item(row, ScrollStrategy::Nearest);
        }
        cx.notify();
    }

    /// Builds what the box shows for the query, asking the server for what it needs: the outline, a name's definitions, the PRs, the
    /// history.
    fn refresh(&mut self, cx: &mut Context<Self>) {
        let (scope, text) = read(&self.q);
        let ws = self.ws.read(cx);
        let key = (
            ws.project.as_ref().map_or(0, |p| Arc::as_ptr(p) as usize),
            Arc::as_ptr(&self.nodes) as usize,
            ws.route.entry.clone(),
            ws.route.view,
            ws.route
                .entry
                .as_ref()
                .and_then(|e| ws.reviews.get(e))
                .map_or(0, |r| Arc::as_ptr(r) as usize),
        );
        if self.built_of.as_ref() != Some(&key) {
            self.items = items(ws, &self.nodes, cx);
            self.named = named(&self.nodes);
            self.built_of = Some(key);
        }
        let open = open_file(ws);
        let name = ws.name.clone();
        let has_prs = ws.prs.is_some();
        let server = ws.server.clone();
        // The open file's outline, for @ (and its kinds in the list), read when asked
        if scope == Scope::File
            && let Some((path, at)) = open.clone()
            && self.outline.as_ref().is_none_or(|o| o.0 != outline_key(&path, &at))
            && self.outline_asked.as_ref() != Some(&outline_key(&path, &at))
        {
            self.outline_asked = Some(outline_key(&path, &at));
            let key = outline_key(&path, &at);
            let q = format!(
                "/api/outline?{}&path={}{}",
                of(&name),
                enc(&path),
                at.as_ref()
                    .map(|(e, s)| format!("&entry={}&side={}", enc(e), s.as_str()))
                    .unwrap_or_default()
            );
            let p2 = path.clone();
            self.read(q, cx, move |this, r: crate::api::Result<Vec<OutlineSymbol>>, cx| {
                let list = r.unwrap_or_default();
                let items = list
                    .into_iter()
                    .map(|s| {
                        Item::place(
                            &p2,
                            s.path.clone(),
                            Glyph::Kind(s.kind.clone()),
                            Route {
                                view: View::Files,
                                file: Some(p2.clone()),
                                symbol: Some(s.path.clone()),
                                entry: at.as_ref().map(|a| a.0.clone()),
                                side: at.as_ref().map(|a| a.1),
                                ..Default::default()
                            },
                        )
                        .hint(format!("line {}", s.line))
                        .path(&p2)
                    })
                    .collect();
                this.outline = Some((key, items));
                this.refresh(cx);
            });
        }
        // Where a whole name is defined, for #, asked a moment after the typing stops
        let word = !text.is_empty()
            && text.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_' || c == '$')
            && text.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
            && text.chars().count() > 1;
        if scope == Scope::Symbols && word && self.defs.as_ref().is_none_or(|d| d.0 != text) {
            let server = server.clone();
            let q = format!("/api/defs?{}&name={}", of(&name), enc(&text));
            let t2 = text.clone();
            self.wait = Some(cx.spawn(async move |this, cx| {
                cx.background_executor().timer(Duration::from_millis(220)).await;
                let r = cx.background_spawn(async move { server.get::<Defs>(&q) }).await;
                this.update(cx, |this, cx| {
                    this.defs = Some((t2, r.map(|d| d.defs).unwrap_or_default()));
                    this.refresh(cx);
                })
                .ok();
            }));
        }
        // The PRs, for a number
        if scope == Scope::Pr && !has_prs {
            self.ws.update(cx, |w, cx| w.load_prs(false, cx));
        }
        // History search: the commits whose lines or message held it, asked a moment after the typing stops
        let h = history_of(&self.q);
        if scope == Scope::History
            && (h.contents.is_some() || h.message.is_some())
            && !matches!(&self.found, Some(Found::Commits(q, _)) | Some(Found::Why(q, _)) if *q == self.q)
        {
            let mut path = format!("/api/commits?{}", of(&name));
            if let Some(c) = &h.contents {
                path += &format!("&contents={}", enc(c));
            }
            if let Some(m) = &h.message {
                path += &format!("&message={}", enc(m));
            }
            for p in &h.paths {
                path += &format!("&path={}", enc(p));
            }
            let q = self.q.clone();
            self.wait = Some(cx.spawn(async move |this, cx| {
                cx.background_executor().timer(Duration::from_millis(300)).await;
                let r = cx.background_spawn(async move { server.get::<CommitList>(&path) }).await;
                this.update(cx, |this, cx| {
                    this.found = Some(match r {
                        Ok(c) => Found::Commits(q, c.commits),
                        Err(e) => Found::Why(q, e),
                    });
                    this.refresh(cx);
                })
                .ok();
            }));
        }
        self.show(scope, &text, open, cx);
        self.input.update(cx, |i, cx| {
            i.set_placeholder(ask(scope));
            cx.notify()
        });
        cx.notify();
    }

    /// What the list shows for a scope and its text.
    fn show(&mut self, scope: Scope, text: &str, open: Option<(String, Option<(String, Side)>)>, cx: &App) {
        let fuzzy_match = |pool: &[Item], max: usize| -> Vec<(Item, Vec<usize>)> {
            let mut m: Vec<(f32, &Item, Vec<usize>)> = pool.iter().filter_map(|i| fuzzy(text, &i.label).map(|(s, h)| (s, i, h))).collect();
            m.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
            m.into_iter().take(max).map(|(_, i, h)| (i.clone(), h)).collect()
        };
        let plain = |pool: Vec<Item>| -> Vec<(Item, Vec<usize>)> { pool.into_iter().map(|i| (i, vec![])).collect() };
        let shown: Vec<(Item, Vec<usize>)> = match scope {
            Scope::Help => {
                let mut list: Vec<Item> = SCOPES
                    .iter()
                    .filter(|s| !s.1.is_empty())
                    .map(|(s, prefix, label)| Item {
                        group: "Prefixes".into(),
                        label: format!("{prefix}  {label}").into(),
                        hint: Some(
                            match s {
                                Scope::File => "symbols of the file open",
                                Scope::Symbols => "symbols in the whole repo",
                                Scope::Line => "a line of the file open",
                                Scope::History => "with path: and message:, commits by what they changed",
                                _ => "each with its key",
                            }
                            .into(),
                        ),
                        keys: vec![],
                        glyph: Glyph::Icon("search"),
                        route: None,
                        run: Some(Cmd::Prefix(prefix)),
                        path: None,
                        kept: None,
                    })
                    .collect();
                list.push(Item {
                    group: "Prefixes".into(),
                    label: "123  A PR".into(),
                    hint: Some("its number".into()),
                    keys: vec![],
                    glyph: Glyph::Icon("branch"),
                    route: None,
                    run: Some(Cmd::Prefix("")),
                    path: None,
                    kept: None,
                });
                plain(list)
            }
            Scope::Commands => {
                let cmds: Vec<Item> = self.items.iter().filter(|i| i.group == "Commands").cloned().collect();
                fuzzy_match(&cmds, 100)
            }
            Scope::File => match &self.outline {
                Some((k, o)) if open.as_ref().is_some_and(|x| outline_key(&x.0, &x.1) == *k) => fuzzy_match(o, 200),
                _ => vec![],
            },
            Scope::Symbols => {
                let mut out = fuzzy_match(&self.named, 60);
                if let Some((w, defs)) = &self.defs
                    && w == text
                {
                    out.extend(plain(
                        defs.iter()
                            .map(|d| {
                                Item::place(
                                    "Defined in the code, by name",
                                    text.to_string(),
                                    Glyph::Icon("code"),
                                    Route {
                                        view: View::Files,
                                        file: Some(d.path.clone()),
                                        symbol: Some(text.to_string()),
                                        ..Default::default()
                                    },
                                )
                                .hint(format!("{}:{}", d.path, d.lines.0))
                                .path(&d.path)
                            })
                            .collect(),
                    ));
                }
                out
            }
            Scope::Line => match (&open, text.parse::<u32>()) {
                (Some((path, at)), Ok(n)) if n > 0 => plain(vec![
                    Item::place(
                        "Line",
                        format!("Line {n}"),
                        Glyph::Icon("file-icon"),
                        Route {
                            view: View::Files,
                            file: Some(path.clone()),
                            line: Some(n),
                            entry: at.as_ref().map(|a| a.0.clone()),
                            side: at.as_ref().map(|a| a.1),
                            ..Default::default()
                        },
                    )
                    .hint(path.clone())
                    .path(path),
                ]),
                _ => vec![],
            },
            Scope::History => match &self.found {
                Some(Found::Commits(q, list)) if *q == self.q => plain(
                    list.iter()
                        .map(|c| {
                            Item::place(
                                "Commits",
                                c.subject.clone(),
                                Glyph::Icon("commit"),
                                Route {
                                    view: View::Review,
                                    entry: Some(format!("commit:{}", c.rev)),
                                    ..Default::default()
                                },
                            )
                            .hint(format!(
                                "{} · {} · {}",
                                c.short,
                                c.author,
                                crate::views::session::ago(&c.date)
                            ))
                        })
                        .collect(),
                ),
                _ => vec![],
            },
            Scope::Pr => {
                let prs = self.ws.read(cx).prs.clone();
                let mut list: Vec<&Pr> = prs
                    .iter()
                    .flat_map(|g| g.prs.iter())
                    .filter(|x| x.number.is_some_and(|n| n.to_string().starts_with(text)))
                    .collect();
                list.sort_by_key(|x| x.number);
                let pr = |n: String, title: &str, state: Option<&str>| {
                    let mut it = Item::place(
                        "PRs",
                        format!("#{n} {title}"),
                        Glyph::Icon("branch"),
                        Route {
                            view: View::Prs,
                            pr: Some(format!("pr:{n}")),
                            ..Default::default()
                        },
                    );
                    it.hint = state.map(|s| s.to_string().into());
                    it
                };
                plain(if list.is_empty() {
                    vec![pr(text.to_string(), if prs.is_some() { "is not in the list" } else { "" }, None)]
                } else {
                    list.iter()
                        .take(40)
                        .map(|x| pr(x.number.unwrap_or(0).to_string(), &x.title, Some(&x.state)))
                        .collect()
                })
            }
            Scope::All if !text.is_empty() => {
                let mut pool = self.items.clone();
                pool.extend(self.named.iter().cloned());
                fuzzy_match(&pool, 60)
            }
            Scope::All => {
                // Nothing typed: your recent places and commands, then where to go and what to run, then the changes and flows
                let mut list: Vec<Item> = self
                    .recents
                    .iter()
                    .flat_map(|x| match &x.route {
                        Some(pl) => vec![Item {
                            group: "Recent".into(),
                            label: x.label.clone().into(),
                            hint: x.hint.clone().map(Into::into),
                            keys: vec![],
                            glyph: x.path.clone().map_or(Glyph::Icon("history"), Glyph::File),
                            route: Some(pl.route()),
                            run: None,
                            path: x.path.clone(),
                            kept: Some(x.clone()),
                        }],
                        None => self
                            .items
                            .iter()
                            .filter(|i| i.group == "Commands" && i.label.as_ref() == x.label)
                            .map(|i| Item {
                                group: "Recent".into(),
                                kept: Some(x.clone()),
                                ..i.clone()
                            })
                            .collect(),
                    })
                    .collect();
                for g in ["Go to", "Commands", "Changes", "Flows"] {
                    list.extend(self.items.iter().filter(|i| i.group == g).cloned());
                }
                plain(list)
            }
        };
        // The rows: each group's heading before its first item
        let (mut rows, mut heads) = (vec![], vec![]);
        let mut last: Option<SharedString> = None;
        for (i, (it, _)) in shown.iter().enumerate() {
            if last.as_ref() != Some(&it.group) {
                heads.push(it.group.clone());
                rows.push(Row::Head(heads.len() - 1));
                last = Some(it.group.clone());
            }
            rows.push(Row::Item(i));
        }
        self.at = self.at.min(shown.len().saturating_sub(1));
        self.shown = shown;
        self.rows = rows;
        self.heads = heads;
    }

    fn pick(&mut self, i: usize, window: &mut Window, cx: &mut Context<Self>) {
        let Some((item, _)) = self.shown.get(i).cloned() else { return };
        if let Some(Cmd::Prefix(p)) = &item.run {
            return self.set_query(p.to_string(), window, cx);
        }
        let kept = item.kept.clone().unwrap_or_else(|| match &item.route {
            Some(r) => Recent {
                group: item.group.to_string(),
                label: item.label.to_string(),
                hint: item.hint.as_ref().map(|h| h.to_string()),
                route: Some(Place::of(r)),
                path: item.path.clone(),
            },
            None => Recent {
                group: "Commands".into(),
                label: item.label.to_string(),
                ..Default::default()
            },
        });
        self.recents = remember(&self.recents, kept, 8);
        save_recents(&self.recents_of, &self.recents);
        self.close(window, cx);
        if let Some(r) = item.route {
            self.ws.update(cx, |w, cx| w.go(r, cx));
        } else if let Some(c) = item.run {
            run(c, &self.ws, window, cx);
        }
    }
}

/// Runs a command the box lists, as its key does.
pub fn run(c: Cmd, ws: &Entity<Workspace>, window: &mut Window, cx: &mut App) {
    let key = |k: &'static str, window: &mut Window, cx: &mut App| {
        if let Some(k) = Keystroke::parse(k).ok() {
            window.dispatch_keystroke(k, cx);
        }
    };
    match c {
        Cmd::Theme => theme::set(cx, |s| {
            s.theme = match s.theme.as_str() {
                "system" => "light",
                "light" => "dark",
                _ => "system",
            }
            .into()
        }),
        Cmd::FilterFiles => window.dispatch_action(Box::new(crate::shell::FilterFiles), cx),
        Cmd::Settings => ws.update(cx, |w, cx| {
            w.settings = true;
            cx.notify()
        }),
        Cmd::Session => ws.update(cx, |w, cx| {
            w.session_open = true;
            cx.notify()
        }),
        Cmd::Keys => ws.update(cx, |w, cx| {
            w.help = true;
            cx.notify()
        }),
        Cmd::Editor => ws.update(cx, open_in_editor),
        Cmd::GitHub => ws.update(cx, open_on_github),
        Cmd::SearchCode => window.dispatch_action(Box::new(crate::shell::SearchCode), cx),
        // The Files view's own key
        Cmd::Blame => key("b", window, cx),
        Cmd::Mode(m) => ws.update(cx, |w, cx| w.patch(|r| r.mode = m, cx)),
        Cmd::Prefix(_) => {}
    }
}

/// A symbol's kind as a letter in a coloured tile, as an outline marks it: a class, a function, a value, a type, a heading.
pub fn kind_tile(kind: &str, t: &Theme) -> impl IntoElement {
    let c = [
        "class",
        "interface",
        "struct",
        "enum",
        "trait",
        "impl",
        "object",
        "record",
        "module",
        "namespace",
    ]
    .iter()
    .any(|k| kind.contains(k));
    let (letter, fg, bg) = if c {
        ("C", t.amber, t.amber_soft)
    } else if kind == "heading" {
        ("#", t.fg2, t.hover)
    } else if kind == "field" || ["const", "let", "var", "val"].iter().any(|k| kind.contains(k)) {
        ("v", t.accent, t.accent_soft)
    } else if kind == "type" {
        ("T", t.teal, t.teal_soft)
    } else {
        ("ƒ", t.purple, t.purple_soft)
    };
    div()
        .size(u(16.))
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(u(RADIUS_XS))
        .bg(bg)
        .text_color(fg)
        .font_family(theme::MONO)
        .font_weight(FontWeight::BOLD)
        .text_size(u(XS))
        .child(letter)
}

/// Keys as the web app's kbds draw them.
pub fn kbds(keys: &[SharedString], t: &Theme) -> impl IntoElement {
    div()
        .flex()
        .flex_none()
        .gap(u(4.))
        .children(keys.iter().map(|k| ui::kbd(k.clone(), t)))
}

/// The hits of a fuzzy match, as byte ranges of the label to draw bold.
fn hit_ranges(label: &str, hits: &[usize]) -> Vec<(std::ops::Range<usize>, HighlightStyle)> {
    let set: HashSet<usize> = hits.iter().copied().collect();
    let bold = HighlightStyle {
        font_weight: Some(FontWeight::SEMIBOLD),
        ..Default::default()
    };
    label
        .char_indices()
        .enumerate()
        .filter(|(i, _)| set.contains(i))
        .map(|(_, (b, c))| (b..b + c.len_utf8(), bold))
        .collect()
}

impl Palette {
    fn empty_words(&self, cx: &App) -> String {
        let (scope, text) = read(&self.q);
        let ws = self.ws.read(cx);
        let open = open_file(ws);
        let asked = history_of(&self.q);
        match scope {
            Scope::History if asked.contents.is_none() && asked.message.is_none() => {
                "Type contents:word, with path:src/ or message:word: the commits whose added or removed lines held it.".into()
            }
            Scope::History => match &self.found {
                Some(Found::Why(q, why)) if *q == self.q => why.clone(),
                Some(Found::Commits(q, _)) if *q == self.q => "No commit matches that.".into(),
                _ => "Searching the history…".into(),
            },
            Scope::File if open.is_none() => "Open a file in Files, or pick a change, to go to its symbols.".into(),
            Scope::Line if open.is_none() => "Open a file in Files first: then :42 goes to its line 42.".into(),
            Scope::File
                if self
                    .outline
                    .as_ref()
                    .is_none_or(|o| open.as_ref().is_some_and(|x| outline_key(&x.0, &x.1) != o.0)) =>
            {
                "Reading the file…".into()
            }
            Scope::Symbols if text.is_empty() => {
                "Type a name: the symbols tree docs name match as you type, and a whole name is looked up in the code.".into()
            }
            _ => format!("Nothing matches “{}”.", if text.is_empty() { &self.q } else { &text }),
        }
    }
}

impl Render for Palette {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let (scope, text) = read(&self.q);
        let entity = cx.entity();
        // The scopes, the picked one's pill sliding to it
        let on = SCOPES.iter().position(|s| s.0 == scope);
        let drawn = self.scopes.borrow().clone();
        let cell = self.scopes.clone();
        let pill = on.and_then(|i| drawn.get(i).copied()).zip(drawn.first().map(|b| b.origin.x));
        let scopes = div()
            .relative()
            .flex()
            .items_center()
            .gap(px(2.))
            .px(u(12.))
            .py(u(8.))
            .border_b_1()
            .border_color(t.border)
            .bg(t.bg2)
            .on_children_prepainted(move |bounds, window, _| {
                let b: Vec<_> = bounds.into_iter().skip(1).take(SCOPES.len()).collect();
                if *cell.borrow() != b {
                    *cell.borrow_mut() = b;
                    window.refresh();
                }
            })
            // Always the row's first child, so the scopes' places keep their indexes
            .child(div().absolute().inset_0().children(pill.map(|(b, x0)| {
                let (left, w) = (b.origin.x - x0 + u(12.), b.size.width);
                div()
                    .absolute()
                    .top(u(8.))
                    .h(u(28.))
                    .rounded_full()
                    .bg(t.surface)
                    .border_1()
                    .border_color(t.border)
                    .shadow(vec![BoxShadow {
                        color: t.shadow2,
                        offset: point(px(0.), px(1.)),
                        blur_radius: u(3.),
                        spread_radius: px(0.),
                        inset: false,
                    }])
                    .with_spring(
                        "box-scope-pill",
                        SpringAnimation::new(SPRING).to(gpui::AnimationPhase(1.)),
                        move |el, _| el.left(left).w(w),
                    )
            })))
            .children(SCOPES.iter().enumerate().map(|(i, (s, prefix, label))| {
                let picked = *s == scope;
                let e = entity.clone();
                let (prefix, text) = (prefix.to_string(), text.clone());
                div()
                    .id(ElementId::NamedInteger("box-scope".into(), i as u64))
                    .relative()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .h(u(28.))
                    .px(u(12.))
                    .rounded_full()
                    .text_size(u(MD))
                    .text_color(if picked { t.fg } else { t.fg3 })
                    .hover(|d| d.text_color(t.fg))
                    .cursor_pointer()
                    .when(!prefix.is_empty(), |d| {
                        d.child(ui::kbd(prefix.clone(), &t).h(u(18.)).min_w(u(18.)).when(picked, |k| {
                            k.bg(t.accent_soft).text_color(t.accent).border_color(theme::fade(t.border, 0.))
                        }))
                    })
                    .child(label.to_string())
                    .on_click(move |_, window, cx| {
                        let q = format!("{prefix}{text}");
                        e.update(cx, |p, cx| p.set_query(q, window, cx))
                    })
            }))
            .child(
                div()
                    .ml_auto()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .text_size(u(SM))
                    .text_color(t.fg3)
                    .child(ui::kbd("Tab", &t))
                    .child("next"),
            );
        // The list: each row 36px, a heading or an item, virtualized
        let row_h = 36.;
        let n = self.rows.len();
        let max = (window.viewport_size().height * 0.56).min(u(440.));
        let list_h = (u(row_h) * n as f32 + u(16.)).min(max);
        let list = if self.shown.is_empty() {
            div()
                .p(u(32.))
                .flex()
                .justify_center()
                .text_color(t.fg3)
                .text_size(u(BASE))
                .child(self.empty_words(cx))
                .into_any_element()
        } else {
            uniform_list(
                "box-list",
                n,
                cx.processor(move |this, range: std::ops::Range<usize>, window, cx| {
                    let t = theme::current(window, cx);
                    range
                        .map(|r| match this.rows[r] {
                            Row::Head(h) => div()
                                .w_full()
                                .h(u(row_h))
                                .px(u(12.))
                                .pb(u(4.))
                                .flex()
                                .items_end()
                                .text_size(u(SM))
                                .text_color(t.fg3)
                                .child(this.heads[h].clone())
                                .into_any_element(),
                            Row::Item(i) => this.row(i, &t, cx).into_any_element(),
                        })
                        .collect()
                }),
            )
            .track_scroll(&self.scroll)
            .h(list_h - u(16.))
            .into_any_element()
        };
        let count = self.shown.len();
        let opened = self.opened;
        let footer = div()
            .flex()
            .items_center()
            .gap(u(16.))
            .px(u(16.))
            .py(u(12.))
            .border_t_1()
            .border_color(t.border)
            .bg(t.bg2)
            .text_size(u(SM))
            .text_color(t.fg3)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .child(kbds(&keys(&["↑", "↓"]), &t))
                    .child("move"),
            )
            .child(div().flex().items_center().gap(u(8.)).child(kbds(&keys(&["↵"]), &t)).child("open"))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .child(kbds(&keys(&["?"]), &t))
                    .child("prefixes"),
            )
            .child(div().ml_auto().child(ui::plural(count, "result")));
        let e2 = entity.clone();
        let w = (window.viewport_size().width - u(32.)).min(u(680.));
        div()
            .id("box-scrim")
            .key_context("Palette")
            .track_focus(&self.focus)
            .on_action(cx.listener(|p, _: &NextScope, window, cx| {
                let q = cycle(&p.q, false);
                p.set_query(q, window, cx)
            }))
            .on_action(cx.listener(|p, _: &PrevScope, window, cx| {
                let q = cycle(&p.q, true);
                p.set_query(q, window, cx)
            }))
            .absolute()
            .inset_0()
            .occlude()
            .flex()
            .flex_col()
            .items_center()
            .pt(window.viewport_size().height * 0.12)
            .px(u(16.))
            .on_mouse_down(gpui::MouseButton::Left, move |_, window, cx| {
                e2.update(cx, |p, cx| p.close(window, cx))
            })
            .with_spring(
                ElementId::NamedInteger("box-scrim-in".into(), opened),
                SpringAnimation::new(theme::SNAP).to(true).from(false),
                move |el, p| el.bg(theme::fade(t.scrim, p.0.clamp(0., 1.))),
            )
            .child(
                ui::panel(&t)
                    .id("box")
                    .w(w)
                    .overflow_hidden()
                    .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(12.))
                            .px(u(16.))
                            .h(u(56.))
                            .border_b_1()
                            .border_color(t.border)
                            .child(icon("search", 18., t.fg3))
                            .child(div().flex_1().min_w_0().text_size(u(LG)).text_color(t.fg).child(self.input.clone()))
                            .child(ui::kbd("esc", &t)),
                    )
                    .child(scopes)
                    .child(div().p(u(8.)).child(list))
                    .child(footer)
                    .with_spring(
                        ElementId::NamedInteger("box-in".into(), opened),
                        SpringAnimation::new(SPRING).to(true).from(false),
                        |el, p| el.opacity(p.0.clamp(0., 1.)).mt(u(-8. * (1. - p.0))),
                    ),
            )
    }
}

impl Palette {
    fn row(&self, i: usize, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let (it, hits) = &self.shown[i];
        let on = i == self.at;
        let e = cx.entity();
        let e2 = cx.entity();
        let glyph = match &it.glyph {
            Glyph::Icon(name) => icon(name, 16., if on { t.fg } else { t.fg3 }).into_any_element(),
            Glyph::File(path) => ui::file_icon(path, false, false, 16., t).into_any_element(),
            Glyph::Kind(k) => kind_tile(k, t).into_any_element(),
        };
        // A commit's subject or a PR's title may hold emoji, drawn in colour when nothing in it is marked
        let label = if hits.is_empty() {
            ui::emoji_text(it.label.clone(), BASE)
        } else {
            StyledText::new(it.label.clone())
                .with_highlights(hit_ranges(&it.label, hits))
                .into_any_element()
        };
        div()
            .id(ElementId::NamedInteger("box-row".into(), i as u64))
            .w_full()
            .h(u(36.))
            .flex()
            .items_center()
            .gap(u(12.))
            .px(u(12.))
            .rounded(u(RADIUS_S))
            .text_size(u(BASE))
            .cursor_pointer()
            .when(on, |d| d.bg(t.hover))
            .active(|d| d.bg(t.active))
            .on_mouse_move(move |_, _, cx| {
                e.update(cx, |p, cx| {
                    if p.at != i {
                        p.at = i;
                        cx.notify()
                    }
                })
            })
            .on_click(move |_, window, cx| e2.update(cx, |p, cx| p.pick(i, window, cx)))
            .child(div().flex_none().flex().child(glyph))
            .child(div().flex_1().min_w_0().truncate().child(label))
            .when_some(it.hint.clone(), |d, h| {
                d.child(
                    div()
                        .max_w(relative_45())
                        .truncate()
                        .text_color(t.fg3)
                        .text_size(u(SM))
                        .font_family(theme::MONO)
                        .child(ui::emoji_text(h, SM)),
                )
            })
            .when(!it.keys.is_empty(), |d| {
                d.child(div().flex_none().opacity(if on { 1. } else { 0.75 }).child(kbds(&it.keys, t)))
            })
    }
}

fn relative_45() -> gpui::DefiniteLength {
    gpui::relative(0.45)
}

#[allow(unused)]
const _RADIUS: f32 = RADIUS_L;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_query_by_its_prefix() {
        let r = |q: &str| read(q);
        assert_eq!(r(""), (Scope::All, "".into()));
        assert_eq!(r("review"), (Scope::All, "review".into()));
        assert_eq!(r(">theme"), (Scope::Commands, "theme".into()));
        assert_eq!(r(" > theme "), (Scope::Commands, "theme".into()));
        assert_eq!(r("@run"), (Scope::File, "run".into()));
        assert_eq!(r("#symbolLines"), (Scope::Symbols, "symbolLines".into()));
        assert_eq!(r(":42"), (Scope::Line, "42".into()));
        assert_eq!(r("?"), (Scope::Help, "".into()));
        assert_eq!(r("128"), (Scope::Pr, "128".into()));
        assert_eq!(r(" 7 "), (Scope::Pr, "7".into()));
        assert_eq!(r("12a"), (Scope::All, "12a".into()));
    }

    #[test]
    fn searches_the_history_as_sublime_merge_writes_it() {
        assert_eq!(read("contents:retryOnce path:src/"), (Scope::History, "retryOnce path:src/".into()));
        assert_eq!(read("path:src/ message:fix"), (Scope::History, "path:src/ message:fix".into()));
        assert_eq!(
            history_of("contents:retry once path:src/ web/ message:Fix the send"),
            HistoryQuery {
                contents: Some("retry once".into()),
                message: Some("Fix the send".into()),
                paths: vec!["src/".into(), "web/".into()],
            }
        );
        assert_eq!(
            history_of("path:src/"),
            HistoryQuery {
                paths: vec!["src/".into()],
                ..Default::default()
            }
        );
    }

    #[test]
    fn tab_cycles_the_scope_and_shift_tab_goes_back_keeping_what_was_typed() {
        let all: Vec<String> = ["run", ">run", "@run", "#run", ":run", "contents:run"]
            .iter()
            .map(|q| cycle(q, false))
            .collect();
        assert_eq!(all, [">run", "@run", "#run", ":run", "contents:run", "run"]);
        assert_eq!(cycle("run", true), "contents:run");
        assert_eq!(cycle(">", true), "");
        assert_eq!(cycle("42", false), ">42");
        assert_eq!(cycle("?", false), ">");
    }

    #[test]
    fn keeps_the_recents_newest_first_each_once_eight_at_most() {
        let at = |l: &str| Recent {
            group: "Files".into(),
            label: l.into(),
            ..Default::default()
        };
        let mut list = vec![];
        for l in ["a", "b", "c", "a"] {
            list = remember(&list, at(l), 8);
        }
        assert_eq!(list.iter().map(|r| r.label.as_str()).collect::<Vec<_>>(), ["a", "c", "b"]);
        for i in 0..10 {
            list = remember(&list, at(&format!("f{i}")), 8);
        }
        assert_eq!(
            list.iter().map(|r| r.label.as_str()).collect::<Vec<_>>(),
            ["f9", "f8", "f7", "f6", "f5", "f4", "f3", "f2"]
        );
        let cmd = Recent {
            group: "Commands".into(),
            label: "a".into(),
            ..Default::default()
        };
        assert_eq!(remember(&[cmd], at("a"), 8).len(), 2);
    }

    #[test]
    fn keeps_a_recent_place_as_its_route() {
        let r = Route {
            view: View::Files,
            file: Some("src/job.ts".into()),
            entry: Some("branch:wt/x".into()),
            side: Some(Side::Head),
            line: Some(4),
            ..Default::default()
        };
        let kept: Place = serde_json::from_str(&serde_json::to_string(&Place::of(&r)).unwrap()).unwrap();
        assert_eq!(kept.route(), r);
    }

    #[test]
    fn matches_in_any_case_a_whole_word_first_else_a_subsequence() {
        let (whole, hits) = fuzzy("rev", "Review").unwrap();
        assert_eq!(hits, [0, 1, 2]);
        // At a word's start, ahead of the same letters inside one
        assert!(whole > fuzzy("rev", "a preview").unwrap().0);
        let (sub, hits) = fuzzy("sjt", "src/job.ts").unwrap();
        assert_eq!(hits, [0, 4, 8]);
        assert!(sub < whole);
        assert_eq!(fuzzy("xyz", "src/job.ts"), None);
        assert_eq!(fuzzy("", "anything"), Some((0., vec![])));
        // Consecutive letters count more than scattered ones
        assert!(fuzzy("jb", "jbx").unwrap().0 > fuzzy("jb", "jxb").unwrap().0);
    }

    #[test]
    fn opens_where_you_would_edit() {
        assert_eq!(
            vscode_url("/home/me/shop", "src/job.ts", 12),
            "vscode://file/home/me/shop/src/job.ts:12"
        );
        assert_eq!(
            vscode_url("/home/me/my shop", "src/a b.ts", 1),
            "vscode://file/home/me/my%20shop/src/a%20b.ts:1"
        );
        assert_eq!(
            vscode_url("C:/work/shop", "src/job.ts", 3),
            "vscode://file/C:/work/shop/src/job.ts:3"
        );
        assert_eq!(
            github_url("https://github.com/someone/sample", "main", "src/job.ts", Some(12)),
            "https://github.com/someone/sample/blob/main/src/job.ts#L12"
        );
        assert_eq!(
            github_url("https://github.com/someone/sample", "wt/send", "docs/a b.md", None),
            "https://github.com/someone/sample/blob/wt/send/docs/a%20b.md"
        );
    }

    #[test]
    fn a_change_opens_at_its_first_changed_line() {
        let h = Hunk {
            old: 10,
            old_lines: 3,
            new: 10,
            new_lines: 3,
            context: String::new(),
            lines: vec![" a".into(), " b".into(), "-c".into(), "+d".into()],
        };
        assert_eq!(first_changed(&h), 12);
    }
}

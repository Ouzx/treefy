//! Trees as the web app draws them (apps/local/app/lib/tree.ts, apps/local/app/ui/Tree.tsx, apps/local/app/ui/outline.tsx): a tree as the
//! core parses it (POST /api/parse, never parsed here), laid out as Tidy draws it, a node and its notes one block; modern lines and dots,
//! each dot saying what it is, or the classic text rails (the `tree` setting). A node on one line, its name first and what it says
//! quieter; the picked one, or all with Details, in full, its code as chips. Its check empty, a pie as far as its changes are reviewed,
//! or done; hover and the pick tint its rows; folding; the indent setting; the legend. The Review, the Docs reader, the Wizard and
//! Files' Markdown draw their trees with it.

use crate::theme::{self, BASE, GLIDE, MD, RADIUS_S, RADIUS_XS, SM, SNAP, SPRING, Theme, u};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AnimationExt, AnyElement, App, Bounds, Div, ElementId, FontStyle, FontWeight, Hsla, InteractiveElement, IntoElement,
    MouseButton, ParentElement, PathBuilder, Pixels, SharedString, SpringAnimation, StatefulInteractiveElement, Styled, StyledText,
    UnderlineStyle, Window, canvas, div, point, prelude::FluentBuilder, px,
};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;
use std::sync::Arc;

// The core's tree (packages/core/src/parse.ts, spans.ts), as /api/parse answers it

/// In a diff tree: an added or a removed line.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
pub enum Diff {
    #[serde(rename = "+")]
    Add,
    #[serde(rename = "-")]
    Del,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SpanKind {
    Text,
    Quote,
    Marker,
    Ref,
    Arrow,
    Alt,
    Step,
    Leader,
    Code,
    Coderef,
    Wikilink,
    Label,
    Outcome,
    Aside,
    Xref,
}

/// A piece of a line: a leaf with its text (code without its backticks, a reference's place, a wikilink's doc), or a group of spans.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Span {
    pub kind: SpanKind,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub line: Option<u32>,
    #[serde(default)]
    pub symbol: Option<String>,
    #[serde(default)]
    pub doc: Option<String>,
    #[serde(default)]
    pub node: Option<String>,
    #[serde(default)]
    pub display: Option<String>,
    #[serde(default)]
    pub spans: Option<Vec<Span>>,
}

impl Span {
    fn leaf(kind: SpanKind, text: impl Into<String>) -> Span {
        Span {
            kind,
            text: text.into(),
            path: None,
            line: None,
            symbol: None,
            doc: None,
            node: None,
            display: None,
            spans: None,
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Default)]
pub struct Note {
    pub spans: Vec<Span>,
    #[serde(default)]
    pub diff: Option<Diff>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Default)]
pub struct Gap {
    #[serde(default)]
    pub diff: Option<Diff>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Default)]
pub struct Node {
    pub spans: Vec<Span>,
    #[serde(default)]
    pub notes: Vec<Note>,
    #[serde(default)]
    pub children: Vec<Node>,
    #[serde(default)]
    pub gap: Option<Gap>,
    #[serde(default)]
    pub diff: Option<Diff>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Default)]
pub struct Tree {
    #[serde(default)]
    pub roots: Vec<Node>,
}

/// The exact text spans came from (spans.ts#textOf).
pub fn text_of(list: &[Span]) -> String {
    let mut out = String::new();
    fn walk(list: &[Span], out: &mut String) {
        for s in list {
            match (&s.spans, s.kind) {
                (Some(inner), _) => walk(inner, out),
                (None, SpanKind::Code) => {
                    out.push('`');
                    out.push_str(&s.text);
                    out.push('`');
                }
                _ => out.push_str(&s.text),
            }
        }
    }
    walk(list, &mut out);
    out
}

/// A node's name, as its section's heading gives it: its words before its leader dots, an arrow or a cross-link, without its step
/// number, markers or asides (doc.ts#label).
pub fn label(n: &Node) -> String {
    let cut = n
        .spans
        .iter()
        .position(|s| matches!(s.kind, SpanKind::Leader | SpanKind::Arrow | SpanKind::Xref));
    fn words(list: &[Span]) -> String {
        list.iter()
            .map(|s| match (&s.spans, s.kind) {
                (_, SpanKind::Aside | SpanKind::Step | SpanKind::Marker) => String::new(),
                (Some(inner), _) => words(inner),
                _ => text_of(std::slice::from_ref(s)),
            })
            .collect()
    }
    let w = words(&n.spans[..cut.unwrap_or(n.spans.len())]);
    w.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A node's name: its label, else its whole text (tree.ts#named).
pub fn named(n: &Node) -> String {
    let l = label(n);
    if l.is_empty() { text_of(&n.spans).trim().to_string() } else { l }
}

/// Whether a node's own line, a note or its gap changed (tree.ts#touched).
pub fn touched(n: &Node) -> bool {
    n.diff.is_some() || n.notes.iter().any(|x| x.diff.is_some()) || n.gap.as_ref().is_some_and(|g| g.diff.is_some())
}

/// The ids above a node, the root first (tree.ts#ancestors).
pub fn ancestors(id: &str) -> Vec<String> {
    let parts: Vec<&str> = id.split('.').collect();
    (1..parts.len()).map(|i| parts[..i].join(".")).collect()
}

/// A code place a node names: a file, a line or a symbol in it, and the words that name it.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Deserialize)]
pub struct Place {
    pub path: String,
    #[serde(default)]
    pub line: Option<u32>,
    #[serde(default)]
    pub symbol: Option<String>,
    #[serde(default)]
    pub text: String,
}

/// Every code place a node names, on its line and its notes (tree.ts#places).
pub fn places(n: &Node) -> Vec<Place> {
    let mut out = vec![];
    fn walk(list: &[Span], out: &mut Vec<Place>) {
        for s in list {
            if let Some(inner) = &s.spans {
                walk(inner, out);
            } else if matches!(s.kind, SpanKind::Coderef | SpanKind::Code)
                && let Some(path) = &s.path
            {
                out.push(Place {
                    path: path.clone(),
                    line: s.line,
                    symbol: s.symbol.clone(),
                    text: s.text.clone(),
                });
            }
        }
    }
    walk(&n.spans, &mut out);
    for note in &n.notes {
        walk(&note.spans, &mut out);
    }
    out
}

/// A wikilink a node's text holds: the doc it opens, a node in it, the words shown.
#[derive(Clone, Debug, PartialEq)]
pub struct Wiki {
    pub doc: String,
    pub node: Option<String>,
    pub display: Option<String>,
}

/// A parsed tree with every node by id (children left out), each node's name, and the ids top to bottom (tree.ts#model).
pub struct Model {
    pub tree: Arc<Tree>,
    pub order: Vec<String>,
    pub by_id: HashMap<String, Node>,
    pub names: HashMap<String, String>,
}

impl Model {
    pub fn new(tree: Arc<Tree>) -> Model {
        let mut order = vec![];
        let mut by_id = HashMap::new();
        let mut names = HashMap::new();
        fn walk(n: &Node, id: String, order: &mut Vec<String>, by_id: &mut HashMap<String, Node>, names: &mut HashMap<String, String>) {
            names.insert(id.clone(), named(n));
            by_id.insert(
                id.clone(),
                Node {
                    children: vec![],
                    ..n.clone()
                },
            );
            order.push(id.clone());
            for (i, c) in n.children.iter().enumerate() {
                walk(c, format!("{id}.{i}"), order, by_id, names);
            }
        }
        for (i, r) in tree.roots.iter().enumerate() {
            walk(r, i.to_string(), &mut order, &mut by_id, &mut names);
        }
        Model { tree, order, by_id, names }
    }

    /// A node's name, else its id.
    pub fn name<'a>(&'a self, id: &'a str) -> &'a str {
        self.names.get(id).map_or(id, String::as_str)
    }
}

// Laid out as Tidy draws it (tree.ts#layout)

/// The characters a span list draws: code without its backticks, a wikilink by its words.
fn drawn(spans: &[Span]) -> usize {
    spans
        .iter()
        .map(|s| match (&s.spans, s.kind) {
            (Some(inner), _) => drawn(inner),
            (None, SpanKind::Wikilink) => s.display.as_deref().or(s.doc.as_deref()).unwrap_or("").chars().count(),
            _ => s.text.chars().count(),
        })
        .sum()
}

/// How far a line's text runs before its leader dots.
fn reach(spans: &[Span]) -> usize {
    spans
        .iter()
        .position(|s| s.kind == SpanKind::Leader)
        .map_or(0, |i| drawn(&spans[..i]))
}

/// A line's spans with its leader dots padded so its siblings' descriptions line up, as Tidy pads them.
pub fn lead(spans: &[Span], pad: usize) -> Vec<Span> {
    let r = reach(spans);
    spans
        .iter()
        .map(|s| {
            if s.kind == SpanKind::Leader {
                Span::leaf(
                    SpanKind::Leader,
                    format!(" {} ", ".".repeat((pad as i64 - r as i64 + 3).max(3) as usize)),
                )
            } else {
                s.clone()
            }
        })
        .collect()
}

struct Item<'a> {
    id: String,
    node: &'a Node,
    depth: usize,
    kids: Vec<Item<'a>>,
}

fn item(node: &Node, id: String, depth: usize) -> Item<'_> {
    let kids = node
        .children
        .iter()
        .enumerate()
        .map(|(i, c)| item(c, format!("{id}.{i}"), depth + 1))
        .collect();
    Item { id, node, depth, kids }
}

struct Line<'a> {
    rails: String,
    it: &'a Item<'a>,
    pad: usize,
    note: Option<&'a [Span]>,
    gap: bool,
    diff: Option<Diff>,
}

fn layout<'a>(roots: &'a [Item<'a>], open: &dyn Fn(&Item) -> bool, keep: &dyn Fn(&Item) -> bool) -> Vec<Line<'a>> {
    let mut out: Vec<Line<'a>> = vec![];
    fn notes<'a>(it: &'a Item<'a>, rail: &str, out: &mut Vec<Line<'a>>) {
        for n in &it.node.notes {
            out.push(Line {
                rails: format!("{rail}     "),
                it,
                pad: 0,
                note: Some(&n.spans),
                gap: false,
                diff: n.diff,
            });
        }
    }
    fn walk<'a>(all: &'a [Item<'a>], prefix: &str, open: &dyn Fn(&Item) -> bool, keep: &dyn Fn(&Item) -> bool, out: &mut Vec<Line<'a>>) {
        let kids: Vec<&Item> = all.iter().filter(|it| keep(it)).collect();
        let pad = kids.iter().map(|it| reach(&it.node.spans)).max().unwrap_or(0);
        for (i, it) in kids.iter().enumerate() {
            let last = i == kids.len() - 1;
            if let Some(g) = &it.node.gap {
                out.push(Line {
                    rails: format!("{prefix}│"),
                    it,
                    pad,
                    note: None,
                    gap: true,
                    diff: g.diff,
                });
            }
            out.push(Line {
                rails: format!("{prefix}{}", if last { "└── " } else { "├── " }),
                it,
                pad,
                note: None,
                gap: false,
                diff: it.node.diff,
            });
            notes(it, &format!("{prefix}{}", if last { " " } else { "│" }), out);
            if open(it) {
                walk(
                    &it.kids,
                    &format!("{prefix}{}", if last { "    " } else { "│   " }),
                    open,
                    keep,
                    out,
                );
            }
        }
    }
    for (i, root) in roots.iter().filter(|r| keep(r)).enumerate() {
        if i > 0 {
            out.push(Line {
                rails: String::new(),
                it: root,
                pad: 0,
                note: None,
                gap: true,
                diff: None,
            });
        }
        let bare = root.node.spans.is_empty();
        if !bare {
            out.push(Line {
                rails: String::new(),
                it: root,
                pad: 0,
                note: None,
                gap: false,
                diff: root.node.diff,
            });
        }
        notes(
            root,
            if root.kids.iter().any(|k| keep(k)) && open(root) {
                "│"
            } else {
                " "
            },
            &mut out,
        );
        if bare || open(root) {
            walk(&root.kids, "", open, keep, &mut out);
        }
    }
    out
}

/// A blank or rails-only line before a block, and how it changed.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct GapLine {
    #[serde(default)]
    pub diff: Option<Diff>,
    pub rails: String,
}

/// A note line of a block: its words, how it changed, the rails before it.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct NoteLine {
    pub spans: Vec<Span>,
    #[serde(default)]
    pub diff: Option<Diff>,
    pub rails: String,
}

/// A node and its notes, drawn as one block: where it sits (its depth, the lines of the nodes above that pass it, whether it is the last
/// of its siblings), its line and notes, and the text rails Tidy would draw them with (tree.ts#Group).
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub depth: usize,
    pub guides: Vec<bool>,
    #[serde(default)]
    pub last: Option<bool>,
    #[serde(default)]
    pub gap: Option<GapLine>,
    #[serde(default)]
    pub diff: Option<Diff>,
    pub spans: Vec<Span>,
    pub lead: Vec<Span>,
    pub rails: String,
    pub notes: Vec<NoteLine>,
    pub kids: bool,
    pub open: bool,
}

/// What a line's text rails say about where it sits: four characters a column, │ where a line passes, then ├── or └── for its own.
pub fn rails_of(rails: &str) -> (Vec<bool>, Option<bool>) {
    let chars: Vec<char> = rails.chars().collect();
    let mut cols: Vec<&[char]> = chars.chunks_exact(4).collect();
    let own = cols.pop();
    (cols.iter().map(|c| c[0] == '│').collect(), own.map(|c| c[0] == '└'))
}

/// A tree as blocks to draw, closed nodes folded and only the nodes `keep` keeps (tree.ts#groups).
pub fn groups(tree: &Tree, closed: &HashSet<String>, keep: Option<&dyn Fn(&str) -> bool>) -> Vec<Group> {
    let roots: Vec<Item> = tree.roots.iter().enumerate().map(|(i, n)| item(n, i.to_string(), 0)).collect();
    let shown = |it: &Item| keep.is_none_or(|k| k(&it.id));
    let mut out: Vec<Group> = vec![];
    let mut gap: Option<GapLine> = None;
    for l in layout(&roots, &|it| !closed.contains(&it.id), &shown) {
        if l.gap {
            gap = Some(GapLine {
                diff: l.diff,
                rails: l.rails,
            });
        } else if let Some(note) = l.note {
            if let Some(last) = out.last_mut().filter(|g| g.id == l.it.id) {
                last.notes.push(NoteLine {
                    spans: note.to_vec(),
                    diff: l.diff,
                    rails: l.rails,
                });
            }
        } else {
            let (guides, last) = rails_of(&l.rails);
            out.push(Group {
                id: l.it.id.clone(),
                name: named(l.it.node),
                depth: l.it.depth,
                guides,
                last,
                gap: gap.take(),
                diff: l.diff,
                spans: l.it.node.spans.clone(),
                lead: lead(&l.it.node.spans, l.pad),
                rails: l.rails,
                notes: vec![],
                kids: l.it.kids.iter().any(|k| keep.is_none_or(|f| f(&k.id))),
                open: !closed.contains(&l.it.id),
            });
        }
    }
    out
}

// A node's line read as its name, what it says, and its code (tree.ts#parts)

/// What code in parentheses or a list of code leaves behind once the code is out: brackets, commas, spaces.
fn bare(list: &[Span]) -> bool {
    list.iter()
        .all(|s| s.spans.is_none() && s.kind != SpanKind::Wikilink && s.text.chars().all(|c| c.is_whitespace() || "(),;".contains(c)))
}

/// Spans with their trailing spaces cut, into the last span that holds words.
fn trim_end(list: &[Span]) -> Vec<Span> {
    let Some(last) = list.last() else { return vec![] };
    let rest = &list[..list.len() - 1];
    if let Some(inner) = &last.spans {
        let mut out = rest.to_vec();
        out.push(Span {
            spans: Some(trim_end(inner)),
            ..last.clone()
        });
        return out;
    }
    if last.kind != SpanKind::Text {
        return list.to_vec();
    }
    let text = last.text.trim_end();
    if text.is_empty() {
        trim_end(rest)
    } else {
        let mut out = rest.to_vec();
        out.push(Span {
            text: text.to_string(),
            ..last.clone()
        });
        out
    }
}

/// A node's line read as three parts.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Parts {
    pub name: Vec<Span>,
    pub desc: Vec<Span>,
    pub refs: Vec<Span>,
}

/// A node's line read as three parts: its name, up to its leader dots or its first arrow; what it says about it, after them; and the
/// code it names, taken out of both, with the brackets, commas and arrows that only held code. A name that is only code stays code.
pub fn parts(spans: &[Span]) -> Parts {
    fn strip(list: &[Span], refs: &mut Vec<Span>) -> Vec<Span> {
        let mut out = vec![];
        for s in list {
            if s.kind == SpanKind::Coderef {
                refs.push(s.clone());
            } else if let Some(inner) = &s.spans {
                let inner = strip(inner, refs);
                if !bare(&inner) {
                    out.push(Span {
                        spans: Some(inner),
                        ..s.clone()
                    });
                }
            } else {
                out.push(s.clone());
            }
        }
        out
    }
    let cut = spans.iter().position(|s| matches!(s.kind, SpanKind::Leader | SpanKind::Arrow));
    let head = &spans[..cut.unwrap_or(spans.len())];
    let mut own = vec![];
    let named = strip(head, &mut own);
    let keep = bare(&named);
    let mut refs = if keep { vec![] } else { own };
    // An arrow stays only between words: not first, not last, not after another
    let mut desc: Vec<Span> = vec![];
    let tail = cut.map_or(&[][..], |c| &spans[c + 1..]);
    for s in strip(tail, &mut refs) {
        if s.kind != SpanKind::Arrow || desc.last().is_some_and(|d| d.kind != SpanKind::Arrow) {
            desc.push(s);
        }
    }
    while desc.last().is_some_and(|d| d.kind == SpanKind::Arrow) {
        desc.pop();
    }
    let said = trim_end(&desc);
    Parts {
        name: trim_end(if keep { head } else { &named }),
        desc: if bare(&said) { vec![] } else { said },
        refs,
    }
}

// The root tree as an outline (outline.tsx)

/// A tree doc as the outline shows it: its depth under the root, the rails before it, and whether the root tree can't reach it.
#[derive(Clone, Debug, PartialEq)]
pub struct OutlineRow {
    pub path: String,
    pub title: String,
    pub rails: String,
    pub depth: usize,
    pub loose: bool,
}

/// The docs reached from a root, through what each attaches (links.ts#reach).
pub fn reach_from(root: Option<&str>, attach: &HashMap<String, Vec<String>>) -> HashSet<String> {
    let mut seen = HashSet::new();
    let mut todo: std::collections::VecDeque<String> = root.map(str::to_string).into_iter().collect();
    while let Some(d) = todo.pop_front() {
        if !seen.insert(d.clone()) {
            continue;
        }
        todo.extend(attach.get(&d).cloned().unwrap_or_default());
    }
    seen
}

/// The docs that changed, and every doc whose nodes attach one of them at any depth: where a review's paths light up (links.ts#leads).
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
/// reach (outline.tsx#outline).
pub fn outline(cat: &crate::types::Catalog) -> Vec<OutlineRow> {
    let flows: HashMap<&str, &crate::types::Flow> = cat.flows.iter().map(|f| (f.path.as_str(), f)).collect();
    let mut out = vec![];
    let mut seen: HashSet<String> = HashSet::new();
    fn walk(
        path: &str,
        prefix: &str,
        rails: String,
        depth: usize,
        flows: &HashMap<&str, &crate::types::Flow>,
        seen: &mut HashSet<String>,
        out: &mut Vec<OutlineRow>,
    ) {
        let Some(f) = flows.get(path) else { return };
        if !seen.insert(path.to_string()) {
            return;
        }
        out.push(OutlineRow {
            path: path.to_string(),
            title: f.title.clone(),
            rails,
            depth,
            loose: false,
        });
        let mut kids: Vec<&str> = vec![];
        for a in &f.attach {
            if !kids.contains(&a.doc.as_str()) && flows.contains_key(a.doc.as_str()) && !seen.contains(&a.doc) {
                kids.push(&a.doc);
            }
        }
        for (i, d) in kids.iter().enumerate() {
            let last = i == kids.len() - 1;
            walk(
                d,
                &format!("{prefix}{}", if last { "    " } else { "│   " }),
                format!("{prefix}{}", if last { "└── " } else { "├── " }),
                depth + 1,
                flows,
                seen,
                out,
            );
        }
    }
    if let Some(root) = &cat.root {
        walk(root, "", String::new(), 0, &flows, &mut seen, &mut out);
    }
    let attach: HashMap<String, Vec<String>> = cat
        .flows
        .iter()
        .map(|f| (f.path.clone(), f.attach.iter().map(|a| a.doc.clone()).collect()))
        .collect();
    let reached = reach_from(cat.root.as_deref(), &attach);
    let mut rest: Vec<&crate::types::Flow> = cat.flows.iter().collect();
    rest.sort_by(|a, b| locale_cmp(&a.path, &b.path));
    for f in rest {
        if seen.insert(f.path.clone()) {
            out.push(OutlineRow {
                path: f.path.clone(),
                title: f.title.clone(),
                rails: String::new(),
                depth: 0,
                loose: cat.root.is_some() && !reached.contains(&f.path),
            });
        }
    }
    out
}

// Drawn as the web app draws it (Tree.tsx, outline.tsx, styles.css's .ftree)

/// How far a node, a doc or a list is reviewed: its check empty, part filled, or done (marks.ts#State).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Todo,
    Part,
    Done,
}

/// What a node shows beside its words (Tree.tsx#Decor).
#[derive(Clone, Debug, Default)]
pub struct Decor {
    /// How far it is reviewed; None when there is nothing of it to review.
    pub state: Option<State>,
    /// How much of it is reviewed, 0 to 1: how far a partly reviewed check fills.
    pub share: f32,
    /// Its line, notes or section changed.
    pub changed: bool,
    /// Its section, and whether its words changed.
    pub section: Option<bool>,
    /// Whether its section and flags show under it.
    pub open: bool,
    pub flags: usize,
    /// The code changes it explains.
    pub codes: usize,
    /// Open notes left on it.
    pub notes: usize,
    /// The nodes a fold hides under it.
    pub hidden: usize,
}

/// A press on a node, by its id.
pub type OnId = Rc<dyn Fn(&str, &mut Window, &mut App)>;

/// The sizes a tree is drawn at, from its style, the space between lines and how far a level steps in (styles.css's .ftree).
#[derive(Clone, Copy)]
pub struct Metrics {
    pub gut: f32,
    pub tw: f32,
    pub tl: f32,
    pub lh: f32,
    pub my: f32,
    pub font: f32,
    pub classic: bool,
    pub dense: bool,
    pub space: f32,
}

impl Metrics {
    pub fn of(classic: bool, dense: bool, cx: &App) -> Metrics {
        let s = theme::prefs(cx);
        let (space, indent) = (s.space, s.indent);
        let (gut, tw, lh, my, font) = match (classic, dense) {
            (true, d) => (
                if d { 8. } else { 20. },
                if d { 16. } else { 18. } * indent,
                24. * space,
                12. * space,
                MD,
            ),
            (false, true) => (8., 16. * indent, 28. * space, 14. * space, MD),
            (false, false) => (20., 20. * indent, 30. * space, 15. * space, BASE),
        };
        Metrics {
            gut,
            tw,
            tl: 8.,
            lh,
            my,
            font,
            classic,
            dense,
            space,
        }
    }
    /// Where a level's line runs, from the block's left.
    fn x(&self, k: usize) -> f32 {
        self.gut + k as f32 * self.tw + self.tl
    }
    /// Where a block's rows start.
    fn pad(&self, depth: usize) -> f32 {
        if self.classic {
            self.gut
        } else {
            self.gut + (depth + 1) as f32 * self.tw + 3.
        }
    }
}

/// A place a press on words opens.
#[derive(Clone)]
enum Click {
    Ref(Place),
    Wiki(Wiki),
}

/// What a run of words looks like, inherited from the group it sits in.
#[derive(Clone, Copy, Default)]
struct Ink {
    color: Option<Hsla>,
    weight: Option<FontWeight>,
    italic: bool,
}

/// Spans flattened to one text and its styled ranges (bits.tsx#Spans, styles.css's .s-*).
#[derive(Default)]
struct Runs {
    text: String,
    hl: Vec<(Range<usize>, gpui::HighlightStyle)>,
    mono: Vec<Range<usize>>,
    clicks: Vec<(Range<usize>, Click)>,
}

impl Runs {
    fn push(&mut self, text: &str, style: gpui::HighlightStyle, mono: bool) -> Range<usize> {
        let r = self.text.len()..self.text.len() + text.len();
        self.text.push_str(text);
        if !text.is_empty() {
            self.hl.push((r.clone(), style));
            if mono {
                self.mono.push(r.clone());
            }
        }
        r
    }

    fn spans(&mut self, list: &[Span], t: &Theme, modern: bool, ink: Ink) {
        for s in list {
            if let Some(inner) = &s.spans {
                let ink = match s.kind {
                    SpanKind::Outcome => Ink {
                        color: ink.color.or(Some(t.teal)),
                        ..ink
                    },
                    SpanKind::Aside => Ink { color: Some(t.fg3), ..ink },
                    SpanKind::Xref => Ink {
                        color: Some(t.fg2),
                        italic: true,
                        ..ink
                    },
                    SpanKind::Label if modern => Ink {
                        weight: Some(FontWeight::MEDIUM),
                        ..ink
                    },
                    _ => ink,
                };
                self.spans(inner, t, modern, ink);
                continue;
            }
            let mut st = gpui::HighlightStyle {
                color: ink.color,
                font_weight: ink.weight,
                font_style: ink.italic.then_some(FontStyle::Italic),
                ..Default::default()
            };
            let place = s.path.clone().map(|path| Place {
                path,
                line: s.line,
                symbol: s.symbol.clone(),
                text: s.text.clone(),
            });
            match s.kind {
                SpanKind::Coderef | SpanKind::Code if place.is_some() => {
                    st.color = Some(t.accent);
                    st.underline = Some(UnderlineStyle {
                        thickness: px(1.),
                        color: Some(theme::fade(t.accent, 0.35)),
                        wavy: false,
                    });
                    if s.kind == SpanKind::Code {
                        st.background_color = Some(t.hover);
                    }
                    let r = self.push(&s.text, st, modern || s.kind == SpanKind::Code);
                    self.clicks.push((r, Click::Ref(place.unwrap_or_else(|| unreachable!()))));
                }
                SpanKind::Wikilink => {
                    st.color = Some(t.purple);
                    st.underline = Some(UnderlineStyle {
                        thickness: px(1.),
                        color: Some(theme::fade(t.purple, 0.5)),
                        wavy: false,
                    });
                    let doc = s.doc.clone().unwrap_or_default();
                    let words = s.display.clone().unwrap_or_else(|| match &s.node {
                        Some(n) => format!("{doc} › {n}"),
                        None => doc.clone(),
                    });
                    let r = self.push(&words, st, false);
                    self.clicks.push((
                        r,
                        Click::Wiki(Wiki {
                            doc,
                            node: s.node.clone(),
                            display: s.display.clone(),
                        }),
                    ));
                }
                SpanKind::Code => {
                    st.background_color = Some(t.hover);
                    self.push(&s.text, st, true);
                }
                SpanKind::Quote => {
                    st.color = Some(t.green);
                    self.push(&s.text, st, false);
                }
                SpanKind::Marker => {
                    st.color = Some(t.accent);
                    st.font_weight = Some(FontWeight::SEMIBOLD);
                    self.push(&s.text, st, false);
                }
                SpanKind::Ref => {
                    st.color = Some(t.fg2);
                    self.push(&s.text, st, false);
                }
                SpanKind::Arrow | SpanKind::Leader => {
                    st.color = Some(t.fg3);
                    self.push(&s.text, st, false);
                }
                SpanKind::Alt => {
                    st.color = Some(t.amber);
                    st.font_weight = Some(FontWeight::SEMIBOLD);
                    self.push(&s.text, st, false);
                }
                SpanKind::Step => {
                    st.font_weight = Some(FontWeight::SEMIBOLD);
                    self.push(&s.text, st, false);
                }
                _ => {
                    self.push(&s.text, st, false);
                }
            }
        }
    }

    /// The words as one text element, its references and wikilinks pressable.
    fn element(
        self,
        id: ElementId,
        on_ref: Option<Rc<dyn Fn(&Place, &mut Window, &mut App)>>,
        on_wiki: Option<Rc<dyn Fn(&Wiki, &mut Window, &mut App)>>,
    ) -> AnyElement {
        self.element_at(id, on_ref, on_wiki, None)
    }

    /// The words, pickable and copyable, its references and wikilinks pressable; where they are, for the session.
    fn element_at(
        self,
        id: ElementId,
        on_ref: Option<Rc<dyn Fn(&Place, &mut Window, &mut App)>>,
        on_wiki: Option<Rc<dyn Fn(&Wiki, &mut Window, &mut App)>>,
        at: Option<crate::types::Anchor>,
    ) -> AnyElement {
        let mono = self.mono.iter().map(|r| (r.clone(), SharedString::from(theme::MONO)));
        let plain = SharedString::from(self.text);
        let text = StyledText::new(plain.clone()).with_highlights(self.hl).with_font_family_overrides(mono);
        let clicks: Vec<(Range<usize>, Click)> = self
            .clicks
            .into_iter()
            .filter(|(_, c)| match c {
                Click::Ref(_) => on_ref.is_some(),
                Click::Wiki(_) => on_wiki.is_some(),
            })
            .collect();
        let el = crate::select::selectable(format!("{id:?}"), 0, plain, text).at(at);
        if clicks.is_empty() {
            return el.into_any_element();
        }
        let ranges = clicks.iter().map(|(r, _)| r.clone()).collect();
        el.links(ranges, move |i, window, cx| match &clicks[i].1 {
            Click::Ref(p) => {
                if let Some(f) = &on_ref {
                    f(p, window, cx)
                }
            }
            Click::Wiki(w) => {
                if let Some(f) = &on_wiki {
                    f(w, window, cx)
                }
            }
        })
        .into_any_element()
    }
}

/// Spans as words (bits.tsx#Spans): code in its own type on a fill, references in blue and wikilinks in violet, each pressable.
pub fn spans(
    id: impl Into<ElementId>,
    list: &[Span],
    t: &Theme,
    on_ref: Option<Rc<dyn Fn(&Place, &mut Window, &mut App)>>,
    on_wiki: Option<Rc<dyn Fn(&Wiki, &mut Window, &mut App)>>,
) -> AnyElement {
    let mut r = Runs::default();
    r.spans(list, t, false, Ink::default());
    r.element(id.into(), on_ref, on_wiki)
}

/// A tree to draw: its blocks, what is picked and lit, what each node shows, what opens under it, and what a press does (Tree.tsx#TreeProps).
pub struct FlowTree {
    /// Unique among the trees on screen: every element's id starts with it.
    pub id: SharedString,
    pub groups: Vec<Group>,
    pub sel: Option<String>,
    pub linked: HashSet<String>,
    pub decor: Option<Rc<dyn Fn(&str) -> Decor>>,
    /// What opens under a node: its section, its flags.
    pub under: HashMap<String, AnyElement>,
    pub on_press: Option<OnId>,
    pub on_fold: Option<OnId>,
    pub on_check: Option<OnId>,
    pub on_open: Option<OnId>,
    pub on_comment: Option<OnId>,
    pub on_ref: Option<Rc<dyn Fn(&Place, &mut Window, &mut App)>>,
    pub on_wiki: Option<Rc<dyn Fn(&Wiki, &mut Window, &mut App)>>,
    pub dense: bool,
    /// The node unfolded last, and how many unfolds came before it: the nodes it shows grow in under it, a beat apart.
    pub grew: Option<(String, u64)>,
    /// The doc it's the tree of: words picked in a node are from there, for the session
    pub doc: Option<String>,
}

impl FlowTree {
    pub fn new(id: impl Into<SharedString>, groups: Vec<Group>) -> FlowTree {
        FlowTree {
            id: id.into(),
            groups,
            sel: None,
            linked: HashSet::new(),
            decor: None,
            under: HashMap::new(),
            on_press: None,
            on_fold: None,
            on_check: None,
            on_open: None,
            on_comment: None,
            on_ref: None,
            on_wiki: None,
            dense: false,
            grew: None,
            doc: None,
        }
    }

    /// Where a node's words are, for the session: the doc and the node, by its name.
    fn at_of(&self, g: &Group) -> Option<crate::types::Anchor> {
        self.doc.as_ref().map(|d| crate::types::Anchor {
            doc: Some(d.clone()),
            node: Some(g.name.clone()),
            ..Default::default()
        })
    }

    /// The tree as blocks, one a node with its notes, so whatever marks a node (pressed, linked, reviewed) covers its notes too.
    pub fn render(mut self, window: &mut Window, cx: &mut App) -> Div {
        let t = theme::current(window, cx);
        let classic = theme::prefs(cx).tree == "classic";
        let details = theme::prefs(cx).details;
        let m = Metrics::of(classic, self.dense, cx);
        let groups = std::mem::take(&mut self.groups);
        let mut grow = 0usize;
        let mut blocks = Vec::with_capacity(groups.len());
        for g in &groups {
            let k = self.grew.as_ref().filter(|(id, _)| g.id.starts_with(&format!("{id}."))).map(|_| {
                grow += 1;
                grow - 1
            });
            let extra = self.under.remove(&g.id);
            blocks.push(self.block(g, &m, &t, details, k, extra, window, cx));
        }
        div()
            .w_full()
            .flex()
            .flex_col()
            .font_family(if classic { theme::MONO } else { theme::SANS })
            .text_size(u(m.font))
            .text_color(t.fg)
            .when(!self.dense, |d| d.pt(u(8.)).pb(u(240.)))
            .children(blocks)
    }

    #[allow(clippy::too_many_arguments)]
    fn block(
        &self,
        g: &Group,
        m: &Metrics,
        t: &Theme,
        details: bool,
        grow: Option<usize>,
        extra: Option<AnyElement>,
        _window: &mut Window,
        cx: &mut App,
    ) -> AnyElement {
        let d = self.decor.as_ref().map(|f| f(&g.id)).unwrap_or_default();
        let sel = self.sel.as_deref() == Some(g.id.as_str());
        let linked = self.linked.contains(&g.id);
        let full = m.classic || sel || details;
        let done = d.state == Some(State::Done);
        let gap = g.gap.is_some();
        let my = if gap { m.lh / 2. + 8. } else { m.my };
        let bid = |what: &str| ElementId::Name(format!("{}·{}·{what}", self.id, g.id).into());
        let row_bg = |diff: Option<Diff>| match diff {
            Some(Diff::Add) => Some(t.add_bg),
            Some(Diff::Del) => Some(t.del_bg),
            None => None,
        };
        let sign = |diff: Option<Diff>| match diff {
            Some(Diff::Add) => "+",
            Some(Diff::Del) => "−",
            None => "",
        };
        let gm = |diff: Option<Diff>, lh: f32| {
            div()
                .absolute()
                .left_0()
                .top_0()
                .w(u(m.gut))
                .when(m.dense, |e| e.invisible())
                .flex()
                .justify_center()
                .font_family(theme::MONO)
                .font_weight(FontWeight::SEMIBOLD)
                .text_size(u(SM))
                .line_height(u(lh))
                .text_color(match diff {
                    Some(Diff::Add) => t.green,
                    Some(Diff::Del) => t.red,
                    None => t.fg3,
                })
                .child(sign(diff))
        };
        // The words: classic draws its line as the doc holds it, modern its name first
        let words: AnyElement = if m.classic {
            let mut r = Runs::default();
            r.spans(&g.lead, t, false, Ink::default());
            div()
                .flex_1()
                .min_w_0()
                .whitespace_normal()
                .when(g.diff == Some(Diff::Del), |e| e.text_color(t.fg2).line_through())
                .child(r.element_at(bid("w"), self.on_ref.clone(), self.on_wiki.clone(), self.at_of(g)))
                .into_any_element()
        } else {
            self.words(g, m, t, full, sel, done, bid("w"), cx)
        };
        let rails = |r: &str| div().flex_none().text_color(t.fg3).whitespace_nowrap().child(r.to_string());
        let gl = div()
            .relative()
            .flex()
            .items_start()
            .gap(u(8.))
            .min_h(u(m.lh))
            .pl(u(m.pad(g.depth)))
            .pr(u(if self.dense { 8. } else { 12. }))
            .line_height(u(m.lh))
            .when_some(row_bg(g.diff), |e, c| e.bg(c))
            .child(gm(g.diff, m.lh))
            .when(m.classic, |e| e.child(rails(&g.rails)))
            .child(words)
            .child(self.side(g, &d, sel, t, cx));
        let notes = full.then(|| {
            g.notes.iter().enumerate().map(|(i, n)| {
                let mut r = Runs::default();
                r.spans(&n.spans, t, !m.classic, Ink::default());
                let nlh = if m.classic { m.lh } else { 20. * m.space };
                div()
                    .relative()
                    .flex()
                    .pl(u(m.pad(g.depth)))
                    .pr(u(12.))
                    .when(!m.classic, |e| e.pb(u(4.)))
                    .text_size(u(MD))
                    .line_height(u(nlh))
                    .text_color(if n.diff == Some(Diff::Add) { t.fg } else { t.fg2 })
                    .when_some(row_bg(n.diff), |e, c| e.bg(c))
                    .child(gm(n.diff, nlh))
                    .when(m.classic, |e| e.child(rails(&n.rails)))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .when(n.diff == Some(Diff::Del), |e| e.line_through())
                            .child(r.element_at(bid(&format!("n{i}")), self.on_ref.clone(), self.on_wiki.clone(), self.at_of(g))),
                    )
            })
        });
        let classic_gap = (m.classic && gap).then(|| {
            let gp = g.gap.as_ref().unwrap_or_else(|| unreachable!());
            div()
                .relative()
                .flex()
                .h(u(m.lh))
                .pl(u(m.gut))
                .when_some(row_bg(gp.diff), |e, c| e.bg(c))
                .child(gm(gp.diff, m.lh))
                .child(rails(&gp.rails))
        });
        let gx = extra.map(|x| {
            div()
                .id(bid("gx"))
                .pl(u(if m.classic { m.gut + 16. } else { m.pad(g.depth) }))
                .pr(u(12.))
                .pt(u(2.))
                .pb(u(12.))
                .cursor_default()
                .on_click(|_, _, cx| cx.stop_propagation())
                .child(x)
        });
        // Hover and the pick tint its rows, a bar at its left on top
        let tint = if sel {
            Some(theme::fade(t.accent, 0.09))
        } else if linked {
            Some(theme::fade(t.accent, 0.05))
        } else {
            None
        };
        let press = self.on_press.clone();
        let id = g.id.clone();
        let hover_tint = theme::fade(t.fg, 0.04);
        let lit = tint.is_some();
        let block = div()
            .id(bid("grp"))
            .group("grp")
            .relative()
            .w_full()
            .when(gap && !m.classic, |e| e.pt(u(8.)))
            .when(!m.classic && full && !self.dense, |e| e.pb(u(8.)))
            .children(classic_gap)
            .child(gl)
            .children(notes.into_iter().flatten())
            .children(gx)
            .when(!m.classic, |e| e.child(guides(&bid("g"), g, &d, m, my, t, self.on_fold.clone())))
            // The tint, under the bar: over the rows, a few percent so the words keep their color
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .when_some(tint, |e, c| e.bg(c))
                    .when(!lit && press.is_some(), |e| e.group_hover("grp", |s| s.bg(hover_tint))),
            )
            .when(sel || linked, |e| {
                e.child(
                    div()
                        .absolute()
                        .left_0()
                        .top_0()
                        .bottom_0()
                        .w(px(if sel { 3. } else { 2. }))
                        .bg(if sel { t.accent } else { theme::fade(t.accent, 0.5) }),
                )
            })
            .when_some(press, |e, f| e.cursor_pointer().on_click(move |_, w, cx| f(&id, w, cx)));
        match grow {
            Some(k) => block
                .with_spring(
                    ElementId::Name(format!("{}·{}·grow{}", self.id, g.id, self.grew.as_ref().map_or(0, |x| x.1)).into()),
                    SpringAnimation::new(GLIDE).to(1.0f32).from(-0.18 * k.min(10) as f32),
                    |el, p| el.opacity(p.clamp(0., 1.)).top(u(-4. * (1. - p.clamp(0., 1.)))),
                )
                .into_any_element(),
            None => block.into_any_element(),
        }
    }

    /// A node's words, modern: its step as a badge, then its name; on one line, what it says follows a dot, quieter, and its code is
    /// left for when it opens; in full, what it says is a line of its own and its code a row of chips under it (Tree.tsx#Words).
    #[allow(clippy::too_many_arguments)]
    fn words(&self, g: &Group, m: &Metrics, t: &Theme, full: bool, sel: bool, done: bool, id: ElementId, _cx: &mut App) -> AnyElement {
        let p = parts(&g.spans);
        let del = g.diff == Some(Diff::Del);
        let add = g.diff == Some(Diff::Add);
        let step = p
            .name
            .first()
            .filter(|s| s.kind == SpanKind::Step)
            .map(|s| s.text.trim_end_matches('.').to_string());
        let mut name: Vec<Span> = p.name.clone();
        if step.is_some() {
            name.remove(0);
            if name.first().is_some_and(|s| s.kind == SpanKind::Text && s.text.trim().is_empty()) {
                name.remove(0);
            } else if let Some(s) = name.first_mut().filter(|s| s.kind == SpanKind::Text) {
                s.text = s.text.trim_start().to_string();
            }
        }
        let badge = step.map(|n| {
            div()
                .flex_none()
                .min_w(u(20.))
                .h(u(20.))
                .px(u(4.))
                .mt(u(((if full { 21. * m.space } else { m.lh }) - 20.) / 2.))
                .when(full, |e| e.mt(u(m.my - 10.)))
                .flex()
                .items_center()
                .justify_center()
                .rounded(u(RADIUS_S))
                .bg(if sel {
                    t.accent_fill
                } else if done {
                    t.green_soft
                } else {
                    t.hover
                })
                .text_color(if sel {
                    gpui::white()
                } else if done {
                    t.green
                } else {
                    t.fg2
                })
                .font_weight(FontWeight::SEMIBOLD)
                .text_size(u(SM))
                .line_height(u(20.))
                .child(n)
        });
        let base = if done || del { t.fg2 } else { t.fg };
        let quiet = if add {
            t.fg
        } else if full {
            t.fg2
        } else {
            t.fg3
        };
        let desc_ink = Ink {
            color: Some(quiet),
            ..Ink::default()
        };
        if !full {
            let mut r = Runs::default();
            r.spans(&name, t, true, Ink::default());
            if !p.desc.is_empty() {
                r.push(
                    "  ·  ",
                    gpui::HighlightStyle {
                        color: Some(t.fg3),
                        ..Default::default()
                    },
                    false,
                );
                r.spans(&p.desc, t, true, desc_ink);
            }
            return div()
                .flex_1()
                .min_w_0()
                .flex()
                .gap(u(8.))
                .children(badge)
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .text_color(base)
                        .when(del, |e| e.line_through())
                        .child(r.element_at(id, None, None, self.at_of(g))),
                )
                .into_any_element();
        }
        let lh = 21. * m.space;
        let mut r = Runs::default();
        r.spans(&name, t, true, Ink::default());
        let name_el = r.element_at(
            ElementId::Name(format!("{id:?}·n").into()),
            self.on_ref.clone(),
            self.on_wiki.clone(),
            self.at_of(g),
        );
        let desc = (!p.desc.is_empty()).then(|| {
            let mut r = Runs::default();
            r.spans(&p.desc, t, true, desc_ink);
            div().pt(u(1.)).pb(u(4.)).text_color(quiet).child(r.element_at(
                ElementId::Name(format!("{id:?}·d").into()),
                self.on_ref.clone(),
                self.on_wiki.clone(),
                self.at_of(g),
            ))
        });
        let refs = (!p.refs.is_empty()).then(|| {
            div()
                .flex()
                .flex_wrap()
                .gap_x(u(8.))
                .gap_y(u(4.))
                .pt(u(2.))
                .pb(u(8.))
                .children(p.refs.iter().enumerate().map(|(i, s)| {
                    let place = Place {
                        path: s.path.clone().unwrap_or_default(),
                        line: s.line,
                        symbol: s.symbol.clone(),
                        text: s.text.clone(),
                    };
                    let on_ref = self.on_ref.clone();
                    div()
                        .id(ElementId::Name(format!("{id:?}·r{i}").into()))
                        .h(u(20.))
                        .px(u(8.))
                        .flex()
                        .items_center()
                        .rounded(u(RADIUS_S))
                        .bg(t.accent_soft)
                        .hover(|e| e.bg(t.accent_soft2))
                        .text_color(t.accent)
                        .font_family(theme::MONO)
                        .font_weight(FontWeight::MEDIUM)
                        .text_size(u(SM))
                        .line_height(u(20.))
                        .whitespace_nowrap()
                        .when(on_ref.is_some(), |e| e.cursor_pointer())
                        .tooltip({
                            let tip: SharedString = format!(
                                "Open {}{}",
                                place.path,
                                place
                                    .symbol
                                    .as_ref()
                                    .map(|x| format!("#{x}"))
                                    .or(place.line.map(|l| format!(":{l}")))
                                    .unwrap_or_default()
                            )
                            .into();
                            move |_, cx| ui::tooltip(tip.clone(), cx)
                        })
                        .on_click(move |_, w, cx| {
                            cx.stop_propagation();
                            if let Some(f) = &on_ref {
                                f(&place, w, cx)
                            }
                        })
                        .child(s.text.clone())
                }))
        });
        div()
            .flex_1()
            .min_w_0()
            .flex()
            .flex_col()
            .line_height(u(lh))
            .pt(u((m.my - 10.5 * m.space).max(0.)))
            .text_color(base)
            .when(del, |e| e.line_through())
            .child(
                div()
                    .flex()
                    .items_start()
                    .gap(u(8.))
                    .children(badge)
                    .child(div().flex_1().min_w_0().child(name_el)),
            )
            .children(desc)
            .children(refs)
            .into_any_element()
    }

    /// What sits at the end of a node's line: its chips, a note button, its check (Tree.tsx#Side).
    fn side(&self, g: &Group, d: &Decor, sel: bool, t: &Theme, _cx: &mut App) -> Div {
        let bid = |what: &str| ElementId::Name(format!("{}·{}·{what}", self.id, g.id).into());
        let mut out = div()
            .flex()
            .flex_none()
            .items_center()
            .gap(u(4.))
            .min_h(u(Metrics::of(false, self.dense, _cx).lh));
        if d.section.is_some() || d.flags > 0 {
            let (bg, fg) = match d.section {
                Some(true) => (t.amber_soft, t.amber),
                Some(false) => (t.purple_soft, t.purple),
                None => (t.amber_soft, t.amber),
            };
            let tip = if d.open {
                "Close what hangs under it".to_string()
            } else {
                format!(
                    "Open {}{}{} (o)",
                    if d.section.is_some() { "its section" } else { "" },
                    if d.section.is_some() && d.flags > 0 { " and " } else { "" },
                    if d.flags > 0 { "its flags" } else { "" }
                )
            };
            let open = self.on_open.clone();
            let id = g.id.clone();
            out = out.child(
                chip(bid("sec"), bg, fg, d.open)
                    .when(d.section.is_some(), |e| e.child("§"))
                    .when(d.flags > 0, |e| e.child(icon("flag", 11., fg)).child(d.flags.to_string()))
                    .tooltip(move |_, cx| ui::tooltip(tip.clone().into(), cx))
                    .on_click(move |_, w, cx| {
                        cx.stop_propagation();
                        if let Some(f) = &open {
                            f(&id, w, cx)
                        }
                    }),
            );
        }
        if d.codes > 0 {
            out = out.child(
                chip(bid("codes"), t.accent_soft, t.accent, false)
                    .cursor_default()
                    .tooltip(|_, cx| ui::tooltip("Code changes it explains".into(), cx))
                    .child(d.codes.to_string()),
            );
        }
        if d.hidden > 0 {
            out = out.child(
                chip(bid("hidden"), t.hover, t.fg2, false)
                    .cursor_default()
                    .child(format!("+{}", d.hidden)),
            );
        }
        if let Some(f) = self.on_comment.clone() {
            let id = g.id.clone();
            out = out.child(comment_button(bid("cm"), d.notes, sel, t, move |w, cx| f(&id, w, cx)));
        }
        if let (Some(st), Some(f)) = (d.state, self.on_check.clone()) {
            let id = g.id.clone();
            out = out.child(check_button(bid("ck"), st, d.share, 18., "its changes", t, move |w, cx| {
                f(&id, w, cx)
            }));
        }
        out
    }
}

/// A chip (.chip): a pill of a few words in a colour, a hairline of its own colour inside it.
pub fn chip(id: ElementId, bg: Hsla, fg: Hsla, on: bool) -> gpui::Stateful<Div> {
    div()
        .id(id)
        .flex()
        .flex_none()
        .items_center()
        .gap(u(2.))
        .h(u(20.))
        .px(u(8.))
        .rounded_full()
        .bg(bg)
        .text_color(fg)
        .text_size(u(SM))
        .font_family(theme::SANS)
        .font_weight(FontWeight::MEDIUM)
        .line_height(u(20.))
        .whitespace_nowrap()
        .border_1()
        .border_color(theme::fade(fg, if on { 1. } else { 0.22 }))
        .hover(move |s| s.border_color(theme::fade(fg, if on { 1. } else { 0.5 })))
        .cursor_pointer()
}

/// The button that adds something to the review session (.cm): faint until its row is hovered or picked, blue with a count of the open
/// notes on it.
pub fn comment_button(
    id: ElementId,
    notes: usize,
    shown: bool,
    t: &Theme,
    f: impl Fn(&mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let has = notes > 0;
    div()
        .id(id)
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .gap(u(4.))
        .h(u(24.))
        .min_w(u(24.))
        .px(u(4.))
        .rounded(u(RADIUS_S))
        .text_size(u(SM))
        .text_color(if has { t.accent } else { t.fg3 })
        .when(!has && !shown, |e| e.opacity(0.).group_hover("grp", |s| s.opacity(1.)))
        .hover(|s| s.bg(t.hover).text_color(t.fg).opacity(1.))
        .cursor_pointer()
        .tooltip(|_, cx| ui::tooltip("Add it to the review session (c)".into(), cx))
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .on_click(move |_, w, cx| {
            cx.stop_propagation();
            f(w, cx)
        })
        .child(icon("message", 13., if has { t.accent } else { t.fg3 }))
        .when(has, |e| e.child(notes.to_string()))
}

/// The press and hover a check remembers between frames.
#[derive(Default)]
struct Touch {
    hover: bool,
    press: bool,
}

/// A round check (Tree.tsx#CheckButton, .ck): empty, a pie filled as far as it is reviewed, or done, its mark drawn in; it gives under a
/// press and springs back.
pub fn check_button(
    id: ElementId,
    state: State,
    share: f32,
    size: f32,
    label: &str,
    t: &Theme,
    click: impl Fn(&mut Window, &mut App) + 'static,
) -> impl IntoElement {
    CheckButton {
        id,
        state,
        share,
        size,
        label: label.to_string(),
        t: *t,
        click: Rc::new(click),
    }
}

#[derive(IntoElement)]
struct CheckButton {
    id: ElementId,
    state: State,
    share: f32,
    size: f32,
    label: String,
    t: Theme,
    click: Rc<dyn Fn(&mut Window, &mut App)>,
}

impl gpui::RenderOnce for CheckButton {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = self.t;
        let touch = window.use_keyed_state(self.id.clone(), cx, |_, _| Touch::default());
        let (hover, press) = {
            let s = touch.read(cx);
            (s.hover, s.press)
        };
        let done = self.state == State::Done;
        let part = self.state == State::Part;
        let tip: SharedString = match self.state {
            State::Done => "Reviewed (x to undo)".into(),
            State::Part => "Partly reviewed: mark the rest (x)".into(),
            State::Todo => "Mark reviewed (x)".into(),
        };
        let _ = &self.label;
        let size = self.size;
        let edge = if done || part {
            t.green_fill
        } else if hover {
            t.green
        } else {
            t.fg3
        };
        let share = self.share.clamp(0.12, 0.88);
        let (fill, soft) = (t.green_fill, theme::mix(t.green_fill, t.surface, 0.14));
        let (h1, h2, h3) = (touch.clone(), touch.clone(), touch.clone());
        let click = self.click.clone();
        let mark = if done {
            Some(gpui::white())
        } else if hover {
            Some(theme::fade(t.green, 0.6))
        } else {
            None
        };
        let body = div()
            .id(self.id.clone())
            .size(u(size))
            .flex_none()
            .relative()
            .rounded_full()
            .border(px(1.5))
            .border_color(edge)
            .bg(if part { soft } else { t.surface })
            .cursor_pointer()
            .flex()
            .items_center()
            .justify_center()
            .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
            .on_hover(move |on, _, cx| {
                h1.update(cx, |s, cx| {
                    s.hover = *on;
                    if !on {
                        s.press = false
                    }
                    cx.notify()
                })
            })
            .on_mouse_down(MouseButton::Left, move |_, _, cx| {
                cx.stop_propagation();
                h2.update(cx, |s, cx| {
                    s.press = true;
                    cx.notify()
                })
            })
            .on_mouse_up(MouseButton::Left, move |_, _, cx| {
                h3.update(cx, |s, cx| {
                    s.press = false;
                    cx.notify()
                })
            })
            .on_click(move |_, w, cx| {
                cx.stop_propagation();
                click(w, cx)
            })
            // A part reviewed: a pie, at least a sliver, that grows as marks land
            .when(part, |e| {
                e.child(div().absolute().inset_0().with_spring(
                    ElementId::Name(format!("{:?}·pie", self.id).into()),
                    SpringAnimation::new(SPRING).to(share),
                    move |el, p| el.child(pie(p, fill)),
                ))
            })
            .when_some(mark, |e, c| e.child(icon("check", (size * 0.62).round(), c)));
        // Done fills green; a press dips it
        let rest = if part { soft } else { t.surface };
        let body = body.with_spring(
            ElementId::Name(format!("{:?}·done", self.id).into()),
            SpringAnimation::new(SPRING).to(done),
            move |el, p| el.bg(p.interpolate_clamped(rest, fill)),
        );
        div()
            .size(u(size))
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .child(div().child(body).with_spring(
                ElementId::Name(format!("{:?}·press", self.id).into()),
                SpringAnimation::new(SNAP).to(if press { 0.86f32 } else { 1. }),
                move |el, p| el.size(u(size * p)),
            ))
    }
}

/// A pie from the top, clockwise, as far as `share` of the circle, filling its box.
fn pie(share: f32, color: Hsla) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |b: Bounds<Pixels>, _, window, _| {
            let r = b.size.width.min(b.size.height) / 2.;
            let c = b.center();
            let a = share.clamp(0., 1.) * std::f32::consts::TAU;
            if a <= 0. {
                return;
            }
            let mut p = PathBuilder::fill();
            p.move_to(c);
            p.line_to(point(c.x, c.y - r));
            let end = point(c.x + r * a.sin(), c.y - r * a.cos());
            if a >= std::f32::consts::TAU - 0.001 {
                p.arc_to(point(r, r), px(0.), false, true, point(c.x, c.y + r));
                p.arc_to(point(r, r), px(0.), false, true, point(c.x, c.y - r));
            } else {
                p.arc_to(point(r, r), px(0.), a > std::f32::consts::PI, true, end);
            }
            p.close();
            if let Ok(path) = p.build() {
                window.paint_path(path, color);
            }
        },
    )
    .size_full()
}

/// A ring as far as `share` of it, from the top, on its track (bits.tsx#Ring): the review's progress.
pub fn ring(share: f32, size: f32, t: &Theme) -> impl IntoElement {
    let (track, fill) = (t.border, t.green);
    div().size(u(size)).flex_none().with_spring(
        "progress-ring",
        SpringAnimation::new(GLIDE).to(share.clamp(0., 1.)),
        move |el, p| {
            el.child(
                canvas(
                    |_, _, _| (),
                    move |b: Bounds<Pixels>, _, window, _| {
                        let w = b.size.width * (3. / 26.);
                        let r = (b.size.width - w) / 2.;
                        let c = b.center();
                        let mut track_p = PathBuilder::stroke(w);
                        track_p.move_to(point(c.x, c.y - r));
                        track_p.arc_to(point(r, r), px(0.), false, true, point(c.x, c.y + r));
                        track_p.arc_to(point(r, r), px(0.), false, true, point(c.x, c.y - r));
                        if let Ok(path) = track_p.build() {
                            window.paint_path(path, track);
                        }
                        let a = p * std::f32::consts::TAU;
                        if a > 0.01 {
                            let mut f = PathBuilder::stroke(w);
                            f.move_to(point(c.x, c.y - r));
                            if a >= std::f32::consts::TAU - 0.01 {
                                f.arc_to(point(r, r), px(0.), false, true, point(c.x, c.y + r));
                                f.arc_to(point(r, r), px(0.), false, true, point(c.x - px(0.01), c.y - r));
                            } else {
                                f.arc_to(
                                    point(r, r),
                                    px(0.),
                                    a > std::f32::consts::PI,
                                    true,
                                    point(c.x + r * a.sin(), c.y - r * a.cos()),
                                );
                            }
                            if let Ok(path) = f.build() {
                                window.paint_path(path, fill);
                            }
                        }
                    },
                )
                .size_full(),
            )
        },
    )
}

/// What a dot says, by its kind (Tree.tsx#DOTS): its tooltip, and the legend's words.
pub fn dot_words(kind: &str) -> &'static str {
    match kind {
        "root" => "The root of the tree",
        "code" => "Same text, but code it names changed",
        "chg" => "Its text changed",
        "add" => "Added in this change",
        "del" => "Removed in this change",
        "done" => "Reviewed",
        "lit" => "On the way to a doc this change touches",
        "warn" => "Code no node explains",
        _ => "Untouched by this change",
    }
}

/// A dot of a kind, as the legend and the guides draw it (.tm): its size, edge and fill.
pub fn dot(kind: &str, root: bool, t: &Theme) -> Div {
    let (s, edge, fill) = match kind {
        "done" => (14., t.green_fill, t.green_fill),
        "code" => (10., t.accent, theme::mix(t.accent, t.bg, 0.22)),
        "chg" => (10., t.amber_fill, t.amber_fill),
        "add" => (10., t.green, t.green),
        "del" => (10., t.red, t.bg),
        "lit" => (10., t.amber_fill, t.bg),
        "warn" => (10., t.amber_fill, t.amber_soft),
        _ if root => (12., t.fg, t.fg),
        _ => (10., t.fg3, t.bg),
    };
    div()
        .size(u(s))
        .flex_none()
        .rounded_full()
        .border(px(1.5))
        .border_color(edge)
        .bg(fill)
        .flex()
        .items_center()
        .justify_center()
        .when(kind == "done", |e| e.child(icon("check", 9., gpui::white())))
}

/// Where a line sits in a tree, as its guides draw it (Tree.tsx#Geo).
pub struct Geo<'a> {
    pub depth: usize,
    pub guides: &'a [bool],
    pub last: Option<bool>,
    pub kids: bool,
    pub open: bool,
    pub diff: Option<Diff>,
}

/// The lines of the levels above a node, its connector, the line down to its children, and its dot: a fold button when it has children
/// (Tree.tsx#Guides).
pub fn guides(id: &ElementId, g: &Group, d: &Decor, m: &Metrics, my: f32, t: &Theme, on_fold: Option<OnId>) -> AnyElement {
    let geo = Geo {
        depth: g.depth,
        guides: &g.guides,
        last: g.last,
        kids: g.kids,
        open: g.open,
        diff: g.diff,
    };
    guide_lines(id, &g.id, &geo, d, None, m, my, t, on_fold)
}

/// The guides of a line, its dot of a given kind or the one its decor and diff say.
#[allow(clippy::too_many_arguments)]
pub fn guide_lines(
    id: &ElementId,
    node: &str,
    g: &Geo,
    d: &Decor,
    as_kind: Option<&str>,
    m: &Metrics,
    my: f32,
    t: &Theme,
    on_fold: Option<OnId>,
) -> AnyElement {
    let kind = if d.state == Some(State::Done) {
        "done"
    } else if let Some(k) = as_kind {
        k
    } else {
        match g.diff {
            Some(Diff::Add) => "add",
            Some(Diff::Del) => "del",
            None if d.changed => "chg",
            None if d.codes > 0 => "code",
            None => "",
        }
    };
    let guide = t.border2;
    let line = |x: f32| div().absolute().top_0().bottom_0().w(px(1.)).left(u(x)).bg(guide);
    let mut layer = div().absolute().inset_0();
    for (k, on) in g.guides.iter().enumerate() {
        if *on {
            layer = layer.child(line(m.x(k)));
        }
    }
    if g.depth > 0 && g.last == Some(false) {
        layer = layer.child(line(m.x(g.depth - 1)));
    }
    if g.depth > 0 {
        let edge = match g.diff {
            Some(Diff::Add) => theme::mix(t.green, guide, 0.65),
            Some(Diff::Del) => theme::mix(t.red, guide, 0.55),
            None => guide,
        };
        layer = layer.child(
            div()
                .absolute()
                .top_0()
                .h(u(my))
                .left(u(m.x(g.depth - 1)))
                .w(u(m.tw - 4.))
                .border_l_1()
                .border_b_1()
                .border_color(edge)
                .rounded_bl(u(8.)),
        );
    }
    if g.kids && g.open {
        layer = layer.child(div().absolute().top(u(my)).bottom_0().w(px(1.)).left(u(m.x(g.depth))).bg(guide));
    }
    let can = g.kids && on_fold.is_some();
    let say = dot_words(if kind.is_empty() {
        if g.depth == 0 { "root" } else { "" }
    } else {
        kind
    });
    let tip: SharedString = format!(
        "{say}{}{}",
        if g.kids && !g.open {
            format!(
                "; {} folded under it",
                if d.hidden > 0 {
                    format!("{} nodes", d.hidden)
                } else {
                    "its children".into()
                }
            )
        } else {
            String::new()
        },
        if can {
            format!(". Press to {} its children", if g.open { "fold" } else { "unfold" })
        } else {
            String::new()
        }
    )
    .into();
    let root = g.depth == 0;
    let base = dot(kind, root, t);
    let s = match kind {
        "done" => 14.,
        _ if root && kind.is_empty() => 12.,
        _ => 10.,
    };
    let cx_ = m.x(g.depth) + 0.5;
    let shut = g.kids && !g.open;
    let touch_id = ElementId::Name(format!("{id:?}·dot").into());
    let open = g.open;
    let fold_id = node.to_string();
    let mut dot_el = base
        .id(touch_id.clone())
        .absolute()
        .when(shut, |e| {
            e.shadow(vec![gpui::BoxShadow {
                color: theme::fade(t.fg3, 0.28),
                offset: point(px(0.), px(0.)),
                blur_radius: px(0.),
                spread_radius: px(3.),
                inset: false,
            }])
        })
        .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx));
    if let Some(f) = on_fold.filter(|_| can) {
        let (surface, fg2, fg) = (t.surface, t.fg2, t.fg);
        dot_el = dot_el
            .cursor_pointer()
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, w, cx| {
                cx.stop_propagation();
                f(&fold_id, w, cx)
            })
            .hover(move |st| st.bg(surface).border_color(fg2))
            .group("dot")
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .flex()
                    .items_center()
                    .justify_center()
                    .invisible()
                    .group_hover("dot", |st| st.visible())
                    .child(icon(if open { "chevron-down" } else { "chevron-right" }, 9., fg)),
            );
    }
    layer
        .child(dot_el.with_spring(
            ElementId::Name(format!("{id:?}·dotsize").into()),
            SpringAnimation::new(SNAP).to(s),
            move |el, size| el.size(u(size)).left(u(cx_ - size / 2.)).top(u(my - size / 2.)),
        ))
        .into_any_element()
}

/// Every node in full, or each on one line with the picked one in full (Tree.tsx#DetailsToggle).
pub fn details_toggle(t: &Theme, cx: &App) -> impl IntoElement {
    let on = theme::prefs(cx).details;
    let (fg, fg2) = (t.fg, t.fg2);
    btn("details-toggle", Kind::Ghost)
        .small()
        .on(on)
        .tip(if on {
            "Show each node on one line"
        } else {
            "Show every node in full: what it says, and its code"
        })
        .with(move |d| d.text_color(if on { fg } else { fg2 }))
        .child("Details")
        .click(move |_, _, cx| theme::set(cx, |s| s.details = !on))
}

/// What the dots, the checks, the colors and the chips mean, in a popover behind a button (Tree.tsx#Legend).
pub fn legend(id: &str, t: &Theme, window: &mut Window, cx: &mut App) -> impl IntoElement {
    let open = window.use_keyed_state(ElementId::Name(format!("{id}·legend").into()), cx, |_, _| false);
    let shown = *open.read(cx);
    let o1 = open.clone();
    let o2 = open.clone();
    let row = |mark: AnyElement, words: &str| {
        div()
            .flex()
            .items_center()
            .gap(u(8.))
            .min_h(u(28.))
            .text_color(t.fg2)
            .child(div().w(u(36.)).flex().justify_center().child(mark))
            .child(words.to_string())
    };
    let h4 = |s: &str| {
        div()
            .mt(u(12.))
            .mb(u(4.))
            .text_size(u(SM))
            .font_weight(FontWeight::SEMIBOLD)
            .text_color(t.fg3)
            .child(s.to_uppercase())
    };
    let d = |k: &str| dot(k, k == "root", t).into_any_element();
    let shut = dot("", false, t)
        .shadow(vec![gpui::BoxShadow {
            color: theme::fade(t.fg3, 0.28),
            offset: point(px(0.), px(0.)),
            blur_radius: px(0.),
            spread_radius: px(3.),
            inset: false,
        }])
        .into_any_element();
    let ck = |state: State| {
        let soft = theme::mix(t.green_fill, t.surface, 0.14);
        div()
            .size(u(16.))
            .rounded_full()
            .border(px(1.5))
            .border_color(if state == State::Todo { t.fg3 } else { t.green_fill })
            .bg(match state {
                State::Done => t.green_fill,
                State::Part => soft,
                State::Todo => t.surface,
            })
            .flex()
            .items_center()
            .justify_center()
            .when(state == State::Part, |e| {
                e.relative().child(div().absolute().inset_0().child(pie(0.5, t.green_fill)))
            })
            .when(state == State::Done, |e| e.child(icon("check", 10., gpui::white())))
            .into_any_element()
    };
    let bar = |bg: Hsla, edge: Option<(f32, Hsla)>| {
        div()
            .w(u(28.))
            .h(u(16.))
            .rounded(u(RADIUS_XS))
            .bg(bg)
            .relative()
            .when_some(edge, |e, (w, c)| {
                e.child(div().absolute().left_0().top_0().bottom_0().w(px(w)).bg(c))
            })
            .into_any_element()
    };
    let chipx = |bg: Hsla, fg: Hsla, label: AnyElement| {
        div()
            .h(u(20.))
            .px(u(8.))
            .flex()
            .items_center()
            .gap(u(2.))
            .rounded_full()
            .bg(bg)
            .text_color(fg)
            .text_size(u(SM))
            .font_weight(FontWeight::MEDIUM)
            .border_1()
            .border_color(theme::fade(fg, 0.22))
            .child(label)
            .into_any_element()
    };
    let panel = shown.then(|| {
        gpui::deferred(
            gpui::anchored().snap_to_window_with_margin(u(8.)).child(ui::opening(
                ElementId::Name(format!("{id}·legend-open").into()),
                ui::panel(t)
                    .id(ElementId::Name(format!("{id}·legend-panel").into()))
                    .occlude()
                    .on_mouse_down_out(move |_, _, cx| {
                        o2.update(cx, |v, cx| {
                            *v = false;
                            cx.notify()
                        })
                    })
                    .mt(u(36.))
                    .w(u(380.))
                    .max_h(u(620.))
                    .overflow_y_scroll()
                    .px(u(16.))
                    .pt(u(0.))
                    .pb(u(16.))
                    .text_size(u(MD))
                    .child(h4("A node's dot"))
                    .child(row(d("root"), dot_words("root")))
                    .child(row(d(""), dot_words("")))
                    .child(row(d("code"), dot_words("code")))
                    .child(row(d("chg"), dot_words("chg")))
                    .child(row(d("add"), dot_words("add")))
                    .child(row(d("del"), dot_words("del")))
                    .child(row(d("done"), dot_words("done")))
                    .child(row(shut, "Its children folded: press the dot to unfold them"))
                    .child(h4("In the root tree"))
                    .child(row(d("chg"), "The doc changed"))
                    .child(row(d("code"), "Same doc, but code its nodes name changed"))
                    .child(row(d("lit"), dot_words("lit")))
                    .child(row(d("warn"), dot_words("warn")))
                    .child(h4("Checks"))
                    .child(row(ck(State::Todo), "Not reviewed: press to mark it"))
                    .child(row(ck(State::Part), "Partly reviewed: some of what is under it"))
                    .child(row(ck(State::Done), "Reviewed"))
                    .child(h4("Lines"))
                    .child(row(bar(t.add_strong, None), "Added in this change"))
                    .child(row(bar(t.del_strong, None), "Removed in this change"))
                    .child(row(bar(theme::fade(t.accent, 0.12), Some((2., t.accent))), "Picked"))
                    .child(row(
                        bar(theme::fade(t.accent, 0.06), Some((2., theme::fade(t.accent, 0.5)))),
                        "Explains the change you picked",
                    ))
                    .child(h4("Chips"))
                    .child(row(
                        chipx(t.purple_soft, t.purple, div().child("§").into_any_element()),
                        "Its section: press to read it under the node",
                    ))
                    .child(row(
                        chipx(
                            t.amber_soft,
                            t.amber,
                            div()
                                .flex()
                                .items_center()
                                .gap(u(2.))
                                .child(icon("flag", 11., t.amber))
                                .child("1")
                                .into_any_element(),
                        ),
                        "Its flags: what treefy asks about it",
                    ))
                    .child(row(
                        chipx(t.accent_soft, t.accent, div().child("2").into_any_element()),
                        "The code changes it explains",
                    ))
                    .child(row(
                        div()
                            .flex()
                            .items_center()
                            .gap(u(4.))
                            .text_color(t.accent)
                            .text_size(u(SM))
                            .child(icon("message", 13., t.accent))
                            .child("1")
                            .into_any_element(),
                        "Open notes in your review session",
                    )),
            )),
        )
        .with_priority(1)
    });
    div()
        .relative()
        .child(
            btn(ElementId::Name(format!("{id}·legend-btn").into()), Kind::Icon)
                .on(shown)
                .tip("What the dots and colors mean")
                .child(icon("info", 15., t.fg2))
                .click(move |_, _, cx| {
                    o1.update(cx, |v, cx| {
                        *v = !*v;
                        cx.notify()
                    })
                }),
        )
        .children(panel)
}

/// One node on one line, as the map lists it: its levels' lines, its dot and its words (Tree.tsx#TreeLine).
pub fn tree_line(id: ElementId, g: &Group, d: &Decor, dense_lh: Option<f32>, t: &Theme, cx: &App) -> Div {
    let classic = theme::prefs(cx).tree == "classic";
    let mut m = Metrics::of(classic, true, cx);
    if let Some(lh) = dense_lh {
        m.lh = lh * m.space;
        m.my = lh / 2. * m.space;
    }
    let p = parts(&g.spans);
    let mut r = Runs::default();
    if classic {
        r.spans(&g.lead, t, false, Ink::default());
    } else {
        r.spans(&p.name, t, true, Ink::default());
        if !p.desc.is_empty() {
            r.push(
                "  ·  ",
                gpui::HighlightStyle {
                    color: Some(t.fg3),
                    ..Default::default()
                },
                false,
            );
            r.spans(
                &p.desc,
                t,
                true,
                Ink {
                    color: Some(t.fg3),
                    ..Ink::default()
                },
            );
        }
    }
    let done = d.state == Some(State::Done);
    div()
        .relative()
        .w_full()
        .font_family(if classic { theme::MONO } else { theme::SANS })
        .text_size(u(MD))
        .child(
            div()
                .relative()
                .flex()
                .items_center()
                .min_h(u(m.lh))
                .line_height(u(m.lh))
                .pl(u(m.pad(g.depth)))
                .pr(u(8.))
                .when(g.diff == Some(Diff::Add), |e| e.bg(t.add_bg))
                .when(g.diff == Some(Diff::Del), |e| e.bg(t.del_bg))
                .when(classic, |e| e.child(div().flex_none().text_color(t.fg3).child(g.rails.clone())))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .text_color(if done || g.diff == Some(Diff::Del) { t.fg2 } else { t.fg })
                        .child(r.element(ElementId::Name(format!("{id:?}·w").into()), None, None)),
                ),
        )
        .when(!classic, |e| e.child(guides(&id, g, d, &m, m.my, t, None)))
}

/// The outline as rows to press, drawn as the trees are: each doc's dot and the lines of the levels above it, or the text rails
/// (outline.tsx#Outline). `kind` colors a doc's dot (chg, code, lit), `done` checks it, `side` sits at the end of its row.
#[allow(clippy::too_many_arguments)]
pub fn outline_rows(
    id: &str,
    rows: &[OutlineRow],
    current: Option<&str>,
    kind: &dyn Fn(&OutlineRow) -> &'static str,
    done: &dyn Fn(&OutlineRow) -> bool,
    side: &mut dyn FnMut(&OutlineRow) -> Option<AnyElement>,
    on_open: Rc<dyn Fn(&str, &mut Window, &mut App)>,
    t: &Theme,
    cx: &App,
) -> Div {
    let classic = theme::prefs(cx).tree == "classic";
    let m = Metrics::of(classic, true, cx);
    div()
        .w_full()
        .flex()
        .flex_col()
        .font_family(if classic { theme::MONO } else { theme::SANS })
        .text_size(u(MD))
        .children(rows.iter().enumerate().map(|(i, row)| {
            let k = kind(row);
            let ok = done(row);
            let sel = current == Some(row.path.as_str());
            let (guides_, last) = rails_of(&row.rails);
            let kids = rows.get(i + 1).is_some_and(|n| n.depth > row.depth);
            let geo = Geo {
                depth: row.depth,
                guides: &guides_,
                last,
                kids,
                open: true,
                diff: None,
            };
            let rid = ElementId::Name(format!("{id}·{}", row.path).into());
            let path = row.path.clone();
            let open = on_open.clone();
            let color = if row.loose {
                t.red
            } else if sel {
                t.fg
            } else if ok {
                t.fg2
            } else if k.is_empty() {
                t.fg3
            } else {
                t.fg
            };
            let d = Decor {
                state: ok.then_some(State::Done),
                ..Decor::default()
            };
            let tip: SharedString = row.path.clone().into();
            div()
                .id(rid.clone())
                .group("grp")
                .relative()
                .w_full()
                .cursor_pointer()
                .on_click(move |_, w, cx| open(&path, w, cx))
                .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
                .child(
                    div()
                        .relative()
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .min_h(u(m.lh))
                        .pl(u(m.pad(row.depth)))
                        .pr(u(8.))
                        .when(classic, |e| {
                            e.child(div().flex_none().text_color(t.fg3).whitespace_nowrap().child(row.rails.clone()))
                        })
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .text_color(color)
                                .when(!k.is_empty() && !ok && !sel, |e| e.font_weight(FontWeight::MEDIUM))
                                .child(row.title.clone()),
                        )
                        .children(side(row).map(|s| div().flex().flex_none().items_center().gap(u(4.)).child(s))),
                )
                .when(!classic, |e| {
                    e.child(guide_lines(&rid, &row.path, &geo, &d, Some(k), &m, m.my, t, None))
                })
                .child(
                    div()
                        .absolute()
                        .inset_0()
                        .when(sel, |e| e.bg(theme::fade(t.accent, 0.09)))
                        .when(!sel, |e| {
                            let h = theme::fade(t.fg, 0.04);
                            e.group_hover("grp", move |s| s.bg(h))
                        }),
                )
                .when(sel, |e| {
                    e.child(div().absolute().left_0().top_0().bottom_0().w(px(3.)).bg(t.accent))
                })
        }))
}

/// Two strings in the order JavaScript's localeCompare puts them (ICU's root collation): spaces, then punctuation in its own order, then
/// digits, then letters whatever their case, the lowercase first on a tie.
pub fn locale_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    const PUNCT: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";
    let key = |c: char| -> (u8, u32) {
        if c.is_whitespace() {
            (0, c as u32)
        } else if let Some(i) = PUNCT.find(c) {
            (1, i as u32)
        } else if c.is_ascii_digit() {
            (2, c as u32)
        } else if c.is_alphabetic() {
            (3, c.to_lowercase().next().unwrap_or(c) as u32)
        } else {
            (4, c as u32)
        }
    };
    let primary = a.chars().map(key).cmp(b.chars().map(key));
    primary.then_with(|| {
        // The same letters: lowercase before uppercase
        a.chars().map(|c| !c.is_lowercase()).cmp(b.chars().map(|c| !c.is_lowercase()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    pub fn fixtures() -> Value {
        serde_json::from_str(include_str!("fixtures.json")).unwrap()
    }

    fn of<T: serde::de::DeserializeOwned>(v: &Value) -> T {
        serde_json::from_value(v.clone()).unwrap()
    }

    fn words(list: &[Span]) -> String {
        list.iter()
            .map(|s| s.spans.as_deref().map_or_else(|| s.text.clone(), words))
            .collect()
    }

    #[test]
    fn parts_a_node_as_its_name_what_it_says_and_its_code() {
        let f = fixtures();
        for p in f["parts"].as_array().unwrap() {
            let spans: Vec<Span> = of(&p["spans"]);
            let want: Parts = of(&p["parts"]);
            assert_eq!(parts(&spans), want, "{}", p["line"]);
        }
        // The web's own cases, by their words
        let p = |i: usize| parts(&of::<Vec<Span>>(&f["parts"][i]["spans"]));
        assert_eq!(words(&p(0).name), "1. treefy web [--port N]");
        assert_eq!(words(&p(0).desc), "the outermost repo here");
        assert_eq!(words(&p(1).name), "/api/project");
        assert_eq!(words(&p(2).desc), "refused: 127.0.0.1 only");
        assert!(p(3).desc.is_empty());
        assert_eq!(p(3).refs.len(), 2);
        assert_eq!(words(&p(4).name), "just a name");
        assert_eq!(words(&p(5).desc), "runs it again");
        assert_eq!(words(&p(6).name), "src/job.ts#retry");
        assert_eq!(words(&p(7).desc), "saved → listed ← see [[docs/notes]]");
        assert!(p(7).refs.is_empty());
    }

    #[test]
    fn lays_out_blocks_as_tidy_draws_them_folded_and_kept() {
        let f = fixtures();
        for t in f["trees"].as_array().unwrap() {
            let tree: Tree = of(&t["tree"]);
            let want: Vec<Group> = of(&t["groups"]);
            assert_eq!(groups(&tree, &HashSet::new(), None), want);
            let closed: HashSet<String> = ["0.0".to_string()].into();
            assert_eq!(groups(&tree, &closed, None), of::<Vec<Group>>(&t["closed"]));
            let keep = |id: &str| id == "0" || id.starts_with("0.0");
            assert_eq!(groups(&tree, &HashSet::new(), Some(&keep)), of::<Vec<Group>>(&t["kept"]));
            let m = Model::new(Arc::new(tree));
            assert_eq!(m.order, of::<Vec<String>>(&t["order"]));
            let names: Vec<String> = m.order.iter().map(|id| m.names[id].clone()).collect();
            assert_eq!(names, of::<Vec<String>>(&t["names"]));
            let pl: Vec<Vec<Place>> = m.order.iter().map(|id| places(&m.by_id[id])).collect();
            assert_eq!(pl, of::<Vec<Vec<Place>>>(&t["places"]));
        }
    }

    #[test]
    fn reads_ids_and_text_as_the_core_does() {
        assert_eq!(ancestors("0.1.2"), ["0", "0.1"]);
        assert!(ancestors("3").is_empty());
        assert_eq!(rails_of("│   └── "), (vec![true], Some(true)));
        assert_eq!(rails_of(""), (vec![], None));
        let code = Span::leaf(SpanKind::Code, "x");
        assert_eq!(text_of(&[Span::leaf(SpanKind::Text, "a "), code]), "a `x`");
    }

    #[test]
    fn sorts_paths_as_locale_compare_does() {
        let mut v = vec!["docs/b.md", "docs/B.md", "docs/a-b.md", "docs/a_b.md", "docs/a.md", "docs/2.md"];
        v.sort_by(|a, b| locale_cmp(a, b));
        assert_eq!(
            v,
            ["docs/2.md", "docs/a_b.md", "docs/a-b.md", "docs/a.md", "docs/b.md", "docs/B.md"]
        );
    }
}

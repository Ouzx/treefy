//! The changes: a review's code changes as cards, each a hunk with the nodes that explain it, as the web app's changes pane
//! (apps/local/app/ui/Review.tsx#ChangesPane, #ChangeCard, #Lines, apps/local/app/ui/Hunk.tsx, apps/local/app/ui/Noise.tsx). The Review
//! and the Wizard each hold one and tell it what to show; its keys are methods they bind.
//!
//! Every card is rows of one virtual list (GPUI's `list`, heights measured as rows near the view): its header, the line of nodes that
//! explain it, its lines, the rows that show more of its file. So thousands of changes open at once and scroll as one: only the rows
//! on screen are built. A card's header is held at the top while its lines scroll (drawn again over the list, pushed up by the card's
//! end, as CSS sticky does); each side of a hunk is coloured whole on the background executor, with the words a changed line differs by.

use super::lines::{self, Around, around, numbered, positions, rewritten, side_rows};
use super::review::derive::{DocView, State, Units, change_mark, count, span, state_of, units, where_};
use super::review::verdict::rev_of;
use super::moves::{Move, body, moves, respaced};
use super::noise::{Counts, Generated, NOISE, Noise, hides, tally};
use super::since::{self, Since, last_reviewed};
use super::words::word_marks;
use crate::highlight::{self, Spans};
use crate::sound;
use crate::store::{Mode, Route, View, Workspace, now_iso};
use crate::theme::{self, MD, RADIUS, RADIUS_S, RADIUS_XS, SM, SNAP, Theme, XS, u};
use crate::types::{Anchor, FileChange, Link, Marked, Note, Review, ReviewChange, Side, Target};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    Animation, AnimationExt, AnyElement, App, AppContext, Context, ElementId, Entity, EventEmitter, FontWeight, HighlightStyle, Hsla,
    InteractiveElement, IntoElement, ListAlignment, ListOffset, ListState, MouseButton, ParentElement, PathBuilder, Render, ScrollEvent,
    SharedString, SpringAnimation, StatefulInteractiveElement, Styled, StyledText, Task, Window, anchored, canvas, combine_highlights,
    deferred, div, list, point, prelude::FluentBuilder, px,
};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// The blocks a review moved, by file, then hunk, then line.
type MovesBy = HashMap<String, HashMap<usize, HashMap<usize, Move>>>;

/// A change: a hunk of a file, by their indices in the review's files and that file's hunks (-1's file-level change as hunk None).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Change {
    pub file: usize,
    pub hunk: Option<usize>,
}

/// What the pane tells its holder: a node chip pressed, and nothing left to review in the list after a check (so the Review goes on
/// to the next node).
#[derive(Clone, Debug, PartialEq)]
pub enum ChangesEvent {
    Node { doc: String, node: String },
    Done,
}

/// How the holder names what explains each change: each doc's node names by id, the nodes only before the change (`doc#id`), each
/// doc's title, and the flow it shows (whose chips leave out its title).
#[derive(Clone, Default)]
pub struct Names {
    pub names: HashMap<String, HashMap<String, String>>,
    pub removed: HashSet<String>,
    pub titles: HashMap<String, String>,
    pub cur: Option<String>,
}

/// What the holder draws at the top of the list: the Wizard's step, the Review's node.
pub type Draw = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;

/// The words a line-number press says, as the web app's title.
const PICK: &str = "Drag over line numbers to add those lines to the review session; shift-click takes the lines up to this one";

/// A node's name short enough for a chip or a title: a root's sentence cut at its colon, anything else at 60 characters
/// (Review.tsx#short).
pub fn short(name: &str) -> String {
    if name.chars().count() <= 60 {
        return name.to_string();
    }
    match name.find(": ") {
        Some(i) if i > 0 && name[..i].chars().count() <= 60 => name[..i].to_string(),
        _ => format!("{}…", name.chars().take(57).collect::<String>().trim_end()),
    }
}

/// The nodes that explain a change, once a name: a node reworded is in the diff tree twice, its old line and its new one, and the new
/// one wins (Review.tsx#ChangeCard's explains, #removedIn).
pub fn explains<'a>(links: impl IntoIterator<Item = &'a Link>, names: &Names) -> Vec<&'a Link> {
    let mut out: Vec<(String, &Link)> = vec![];
    let gone = |l: &Link| names.removed.contains(&format!("{}#{}", l.doc, l.node));
    for l in links {
        let name = names.names.get(&l.doc).and_then(|m| m.get(&l.node)).unwrap_or(&l.node);
        let key = format!("{}#{name}", l.doc);
        match out.iter_mut().find(|(k, _)| *k == key) {
            Some((_, prev)) => {
                if gone(prev) && !gone(l) {
                    *prev = l;
                }
            }
            None => out.push((key, l)),
        }
    }
    out.into_iter().map(|x| x.1).collect()
}

/// How long ago, as the web app says it (util.ts#ago): just now, 5m ago, 3h ago, 2d ago, then the date.
fn ago(iso: &str) -> String {
    let words = ui::ago(iso);
    let n: i64 = words.trim_end_matches(|c: char| c.is_ascii_alphabetic()).parse().unwrap_or(-1);
    match words.chars().last() {
        _ if n < 0 => words,
        Some('w') if n < 2 => format!("{}d ago", n * 7),
        Some('m' | 'h' | 'd') => format!("{words} ago"),
        _ => {
            // A date: the month's short name and the day
            let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            let m: usize = iso.get(5..7).and_then(|x| x.parse().ok()).unwrap_or(1);
            let d: u32 = iso.get(8..10).and_then(|x| x.parse().ok()).unwrap_or(1);
            format!("{} {d}", months[m.clamp(1, 12) - 1])
        }
    }
}

/// A line with its tabs set as a browser sets them (every 8 columns), and where each byte of it went.
fn detab(raw: &str) -> Option<(String, Vec<usize>)> {
    if !raw.contains('\t') {
        return None;
    }
    let mut out = String::with_capacity(raw.len() + 16);
    let mut map = Vec::with_capacity(raw.len() + 1);
    let mut col = 0;
    for c in raw.chars() {
        for _ in 0..c.len_utf8() {
            map.push(out.len());
        }
        if c == '\t' {
            let n = 8 - col % 8;
            out.extend(std::iter::repeat_n(' ', n));
            col += n;
        } else {
            out.push(c);
            col += 1;
        }
    }
    map.push(out.len());
    Some((out, map))
}

/// A line's text with its colours and the words it differs by marked, as StyledText draws it.
fn styled(raw: &str, spans: Option<&Spans>, words: Option<&[Range<usize>]>, word_bg: Hsla) -> StyledText {
    let marks: Vec<(Range<usize>, HighlightStyle)> = words
        .into_iter()
        .flatten()
        .filter(|r| r.end <= raw.len() && raw.is_char_boundary(r.start) && raw.is_char_boundary(r.end))
        .map(|r| {
            (
                r.clone(),
                HighlightStyle {
                    background_color: Some(word_bg),
                    ..Default::default()
                },
            )
        })
        .collect();
    let colours: Vec<(Range<usize>, HighlightStyle)> = spans.map(|s| s.clone()).unwrap_or_default();
    let (text, map) = match detab(raw) {
        Some((t, m)) => (t, Some(m)),
        None => (raw.to_string(), None),
    };
    let at = |i: usize| map.as_ref().map_or(i, |m| m[i.min(m.len() - 1)]);
    let all: Vec<(Range<usize>, HighlightStyle)> = combine_highlights(colours, marks)
        .filter(|(r, _)| r.end <= raw.len())
        .map(|(r, s)| (at(r.start)..at(r.end), s))
        .filter(|(r, _)| !r.is_empty())
        .collect();
    StyledText::new(SharedString::from(text)).with_highlights(all)
}

/// A hunk's two sides coloured whole, and the words its changed lines differ by.
struct Painted {
    before: Vec<Spans>,
    after: Vec<Spans>,
    words: HashMap<usize, Vec<Range<usize>>>,
}

fn paint(path: &str, lines: &[&str], dark: bool) -> Painted {
    let side = |skip: u8| -> Vec<Spans> {
        highlight::lines(
            path,
            lines
                .iter()
                .filter(|l| l.as_bytes().first() != Some(&skip))
                .map(|l| l.get(1..).unwrap_or("")),
            dark,
        )
        .unwrap_or_default()
    };
    Painted {
        before: side(b'+'),
        after: side(b'-'),
        words: word_marks(lines),
    }
}

/// An earlier version of a hunk you reviewed: its lines, when and at what revision.
#[derive(Clone, Debug, PartialEq)]
struct Prior {
    lines: Vec<String>,
    at: String,
    rev: String,
}

/// A row of a hunk as it changed since you reviewed it: a line, or a stretch folded as you reviewed it.
#[derive(Clone, Debug, PartialEq)]
enum SinceRow {
    Line(Since),
    Fold(usize),
}

/// What a card's "since" view shows: a line around each change, the rest folded (Hunk.tsx#SinceLines).
fn since_rows(rows: Vec<Since>) -> Vec<SinceRow> {
    let near = |k: usize| {
        rows[k.saturating_sub(1)..(k + 2).min(rows.len())]
            .iter()
            .any(|r| r.kind != since::Kind::Same)
    };
    let mut out: Vec<SinceRow> = vec![];
    for (k, r) in rows.iter().enumerate() {
        if r.kind != since::Kind::Same || near(k) {
            out.push(SinceRow::Line(r.clone()));
        } else if let Some(SinceRow::Fold(n)) = out.last_mut() {
            *n += 1;
        } else {
            out.push(SinceRow::Fold(1));
        }
    }
    out
}

/// A part of a card: its header, the line of nodes that explain it, what changed since your review, the rows that show more of the
/// file, its lines (one column, or old beside new), and its body easing open or shut.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Part {
    Head,
    Cx,
    SinceHead,
    Since(usize),
    More(bool),
    Ctx(bool, usize),
    Line(usize),
    Side(usize),
    Fold,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Row {
    Top,
    Card(usize, Part),
    Bottom,
}

/// A card's body easing open or shut: from how tall, from which of its body's parts, and since when.
#[derive(Clone, Copy, Debug)]
struct Fold {
    closing: bool,
    h0: f32,
    start: usize,
    id: u64,
}

/// Everything a card draws, worked out as the list is built.
struct Card {
    c: Change,
    key: Key,
    mark: String,
    done: bool,
    open: bool,
    side: bool,
    prior: Option<Prior>,
    whole: bool,
    since: Vec<SinceRow>,
    /// The body lines shown, by their place in the body (a re-indented line's removed half left out with whitespace hidden).
    shown: Vec<usize>,
    /// With whitespace hidden: each re-indented added line, by its removed one.
    same: HashMap<usize, usize>,
    sides: Vec<(Option<usize>, Option<usize>)>,
    rows: Vec<lines::Row>,
    pos: Vec<u32>,
    /// More of its file: None when it can't be had; the lines shown and how many are left each way (None: not read yet).
    more: Option<(Around, Option<i64>)>,
    explains: Vec<Link>,
    focus: Option<(char, u32, u32)>,
    notes: usize,
    /// The longest line's columns, for the sideways scroll.
    cols: usize,
}

impl Card {
    fn body(&self) -> Vec<Part> {
        let mut out = vec![Part::Cx];
        if self.c.hunk.is_none() {
            return out;
        }
        if self.prior.is_some() && !self.whole {
            out.push(Part::SinceHead);
            out.extend((0..self.since.len()).map(Part::Since));
            return out;
        }
        if let Some((m, _)) = &self.more {
            if m.up != 0 {
                out.push(Part::More(true));
            }
            out.extend((0..m.above.len()).map(|k| Part::Ctx(true, k)));
        }
        if self.side {
            out.extend((0..self.sides.len()).map(Part::Side));
        } else {
            out.extend(self.shown.iter().map(|&i| Part::Line(i)));
        }
        if let Some((m, down)) = &self.more {
            out.extend((0..m.below.len()).map(|k| Part::Ctx(false, k)));
            if *down != Some(0) {
                out.push(Part::More(false));
            }
        }
        out
    }
}

/// Lines picked by their numbers, as a drag goes: the card, its file, and the first and last line.
#[derive(Clone, Debug)]
struct Drag {
    card: Key,
    file: String,
    a: u32,
    b: u32,
    shift: bool,
}

/// The scroll bench (TREEFY_BENCH=scroll): 200 px a frame to the end, the gaps between frames.
struct Bench {
    /// Each frame's own work: from the pane's render to the end of its paint, without the present.
    cpu: Rc<std::cell::RefCell<Vec<f32>>>,
    last: Option<Instant>,
    gaps: Vec<f32>,
    still: u32,
    at: Option<ListOffset>,
    started: Option<Instant>,
    ready: bool,
}

pub struct ChangesPane {
    pub ws: Entity<Workspace>,
    /// The review entry the changes are of.
    pub entry: Option<String>,
    /// What to show, in order, and what the list is (All changes, a file, a node's).
    pub changes: Vec<Change>,
    pub title: SharedString,
    /// The line under the title (what the list is), the title in code's font (a file), whether the pane draws that header itself
    /// (the Review draws its own, placing `filter` in it), and whether it's bare: the Wizard's, with no picking and no filter.
    pub sub: SharedString,
    pub mono: bool,
    pub head: bool,
    pub bare: bool,
    /// What names the nodes; what leads the list; what an empty list says.
    pub names: Rc<Names>,
    pub lead: Option<Draw>,
    pub empty: Option<(SharedString, SharedString)>,
    given: Option<Arc<Units>>,

    review: Option<Arc<Review>>,
    keys: Vec<Key>,
    units: Arc<Units>,
    rev: String,
    moves: Option<Arc<MovesBy>>,
    generated: Arc<Generated>,

    cards: Vec<Card>,
    rows: Vec<Row>,
    spans: Vec<Range<usize>>,
    list: ListState,
    counts: Counts,
    off: usize,
    all: usize,

    opened: HashMap<Key, bool>,
    was_done: HashMap<Key, bool>,
    sides: HashMap<Key, bool>,
    whole: HashSet<Key>,
    more: HashMap<Key, (i64, i64)>,
    unreadable: HashSet<String>,
    xoff: HashMap<Key, f32>,
    folds: HashMap<Key, Fold>,
    undoing: HashSet<Key>,
    priors: HashMap<Key, Option<Prior>>,

    painted: HashMap<Key, Arc<Painted>>,
    /// What rows drawn asked to colour, by each one's file; what's being coloured.
    painting: HashMap<Key, usize>,
    in_flight: HashSet<Key>,
    files_in_flight: HashSet<String>,
    files: HashMap<String, Arc<Vec<Spans>>>,
    dark: bool,
    queued: bool,

    t: Theme,
    code_size: f32,
    line_h: f32,
    wrap: bool,
    centered: bool,
    hover_more: Option<(usize, bool)>,
    /// The scrollbar's thumb while dragged: where in it the press was.
    thumb: Option<f32>,
    /// A card's sideways thumb held: the card, where the pointer pressed it, and the offset then
    hthumb: Option<(usize, f32, f32)>,
    view_h: f32,
    prefix: Vec<f32>,
    advance: f32,
    width: f32,
    wide: bool,
    hover: Option<usize>,
    drag: Option<Drag>,
    glow: Option<(Key, u32, u32, u64)>,
    menu: bool,
    sel: Option<Key>,
    quiet: bool,
    next_id: u64,
    bench: Option<Bench>,
    tasks: Vec<Task<()>>,
}

impl EventEmitter<ChangesEvent> for ChangesPane {}

/// A change's key: its file and hunk (None for a file with no hunks), as the web app's hk.
pub type Key = (String, Option<usize>);

/// A change's mark, by its key.
fn mark_at<'a>(u: &'a Units, k: &Key) -> Option<&'a String> {
    u.change.get(&Change { file: *u.index.get(&k.0)?, hunk: k.1 })
}

fn key_of(r: &Review, c: Change) -> Option<Key> {
    let f = r.files.get(c.file)?;
    Some((f.path.clone(), c.hunk))
}

impl ChangesPane {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |this, _, cx| this.rebuild(false, cx)).detach();
        // A setting changed elsewhere (the fold, the filter, the code's size) is read again as the window redraws
        cx.observe_global::<theme::Prefs>(|this, cx| this.rebuild(false, cx)).detach();
        ChangesPane {
            ws,
            entry: None,
            changes: vec![],
            title: "".into(),
            sub: "".into(),
            mono: false,
            head: false,
            bare: false,
            names: Rc::default(),
            lead: None,
            empty: None,
            given: None,
            review: None,
            keys: vec![],
            units: Arc::default(),
            rev: String::new(),
            moves: None,
            generated: Arc::default(),
            cards: vec![],
            rows: vec![Row::Top, Row::Bottom],
            spans: vec![],
            list: ListState::new(2, ListAlignment::Top, px(600.)),
            counts: [0; 5],
            off: 0,
            all: 0,
            opened: HashMap::new(),
            was_done: HashMap::new(),
            sides: HashMap::new(),
            whole: HashSet::new(),
            more: HashMap::new(),
            unreadable: HashSet::new(),
            xoff: HashMap::new(),
            folds: HashMap::new(),
            undoing: HashSet::new(),
            priors: HashMap::new(),
            painted: HashMap::new(),
            painting: HashMap::new(),
            in_flight: HashSet::new(),
            files_in_flight: HashSet::new(),
            files: HashMap::new(),
            dark: false,
            queued: false,
            t: theme::light(),
            code_size: 13.,
            line_h: 27.,
            wrap: false,
            centered: false,
            hover_more: None,
            thumb: None,
            hthumb: None,
            view_h: 0.,
            prefix: vec![],
            advance: 7.8,
            width: 0.,
            wide: false,
            hover: None,
            drag: None,
            glow: None,
            menu: false,
            sel: None,
            quiet: false,
            next_id: 0,
            bench: std::env::var("TREEFY_BENCH")
                .is_ok_and(|v| v.split(',').any(|s| s == "scroll"))
                .then(|| Bench {
                    cpu: Rc::default(),
                    last: None,
                    gaps: vec![],
                    still: 0,
                    at: None,
                    started: None,
                    ready: false,
                }),
            tasks: vec![],
        }
    }

    /// Shows these changes of an entry's review, under a title; the same again changes nothing, another list opens at its top.
    pub fn set(&mut self, entry: String, changes: Vec<Change>, title: impl Into<SharedString>, cx: &mut Context<Self>) {
        let title = title.into();
        if self.entry.as_deref() == Some(&entry) && self.changes == changes && self.title == title {
            return;
        }
        let fresh = self.entry.as_deref() != Some(&entry);
        self.entry = Some(entry);
        self.changes = changes;
        self.title = title;
        self.keys.clear();
        if fresh {
            self.review = None;
        }
        self.rebuild(true, cx);
    }

    /// Names the nodes that explain the changes, as the holder reads the review's tree docs.
    pub fn set_names(&mut self, names: Names, cx: &mut Context<Self>) {
        self.names = Rc::new(names);
        self.rebuild(false, cx);
    }

    /// What there is to review, as the holder reads it with its tree docs: so a check that finishes a flow rings its chord.
    pub fn set_units(&mut self, u: Arc<Units>, cx: &mut Context<Self>) {
        self.given = Some(u.clone());
        self.units = u;
        cx.notify();
    }

    /// Brings a change to the top of the list, unless it's in view whole already.
    pub fn scroll_to(&mut self, change: Change, cx: &mut Context<Self>) {
        let Some(key) = self.review.as_ref().and_then(|r| key_of(r, change)) else {
            return;
        };
        self.reveal(&key);
        cx.notify();
    }

    fn reveal(&mut self, key: &Key) {
        let Some(k) = self.cards.iter().position(|c| c.key == *key) else {
            return;
        };
        let r = self.spans[k].clone();
        let view = self.list.viewport_bounds();
        let seen = |ix: usize| {
            self.list
                .bounds_for_item(ix)
                .is_some_and(|b| b.top() >= view.top() && b.bottom() <= view.bottom())
        };
        if !(seen(r.start) && seen(r.end - 1)) {
            self.list.scroll_to(ListOffset {
                item_ix: r.start,
                offset_in_item: px(0.),
            });
        }
    }

    // The keys the holder binds

    /// n and p: the next or the previous change listed, picked and brought into view.
    pub fn next(&mut self, by: isize, cx: &mut Context<Self>) {
        if self.cards.is_empty() || self.bare {
            return;
        }
        let n = self.cards.len() as isize;
        let i = self.cards.iter().position(|c| Some(&c.key) == self.sel.as_ref());
        let next = match i {
            None => 0,
            Some(i) => (i as isize + by).rem_euclid(n) as usize,
        };
        let c = self.cards[next].c;
        self.pick(c, false, cx);
    }

    /// x: marks the change picked reviewed, or not; false when none is picked.
    pub fn check_picked(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(k) = self.cards.iter().position(|c| Some(&c.key) == self.sel.as_ref()) else {
            return false;
        };
        self.check_card(k, cx);
        true
    }

    /// v: the change picked old beside new, or back.
    pub fn flip_side(&mut self, cx: &mut Context<Self>) {
        let Some(c) = self.cards.iter().find(|c| Some(&c.key) == self.sel.as_ref() && c.c.hunk.is_some()) else {
            return;
        };
        let (key, side) = (c.key.clone(), c.side);
        self.sides.insert(key, !side);
        self.rebuild(false, cx);
    }

    /// w: changes of whitespace alone hidden, or shown, and a re-indented line read as unchanged; it says which.
    pub fn flip_space(&mut self, cx: &mut Context<Self>) {
        let on = !theme::prefs(cx).hide.contains(&Noise::Space);
        flip(Noise::Space, cx);
        self.ws.update(cx, |w, cx| {
            w.toast(
                if on {
                    "Whitespace-only changes hidden (w)"
                } else {
                    "Whitespace changes shown (w)"
                },
                cx,
            )
        });
    }

    /// Twenty more lines of the picked change's file around it, above or below.
    pub fn more_picked(&mut self, up: bool, cx: &mut Context<Self>) {
        if let Some(c) = self.cards.iter().find(|c| Some(&c.key) == self.sel.as_ref()) {
            let key = c.key.clone();
            self.grow(key, if up { 20 } else { 0 }, if up { 0 } else { 20 }, cx);
        }
    }

    // Picking and checking

    /// Picks a change, as the Review's route holds it; `quiet` when pressed in place, so the view stays where it is.
    fn pick(&mut self, c: Change, quiet: bool, cx: &mut Context<Self>) {
        if self.bare {
            return;
        }
        let Some(key) = self.review.as_ref().and_then(|r| key_of(r, c)) else {
            return;
        };
        self.quiet = quiet;
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.file = Some(key.0.clone());
                    r.hunk = key.1;
                },
                cx,
            )
        });
    }

    fn check_card(&mut self, k: usize, cx: &mut Context<Self>) {
        let (Some(entry), Some(_)) = (self.entry.clone(), self.review.clone()) else {
            return;
        };
        let card = &self.cards[k];
        let on = !card.done;
        let key = card.mark.clone();
        let picked = card.c;
        check(
            &self.ws,
            &entry,
            &self.units,
            &self.rev,
            &[key],
            on,
            sound::Kind::Code,
            &self.names.titles,
            cx,
        );
        if !on || self.bare || !theme::prefs(cx).advance {
            return;
        }
        let marks = self.marks(cx);
        let i = self.cards.iter().position(|c| c.c == picked).unwrap_or(0);
        let n = self.cards.len();
        let next = (1..n)
            .map(|d| &self.cards[(i + d) % n])
            .find(|c| !marks.contains(&c.mark))
            .map(|c| c.c);
        match next {
            Some(c) => self.pick(c, false, cx),
            None => cx.emit(ChangesEvent::Done),
        }
    }

    /// The entry's marks now.
    fn marks(&self, cx: &App) -> HashSet<String> {
        let ws = self.ws.read(cx);
        self.entry
            .as_ref()
            .and_then(|e| ws.reviewed.get(e))
            .map(|r| r.marks.iter().cloned().collect())
            .unwrap_or_default()
    }

    /// Every change listed, marked reviewed.
    fn check_all(&mut self, cx: &mut Context<Self>) {
        let Some(entry) = self.entry.clone() else { return };
        let keys: Vec<String> = self.cards.iter().map(|c| c.mark.clone()).collect();
        check(
            &self.ws,
            &entry,
            &self.units,
            &self.rev,
            &keys,
            true,
            sound::Kind::Code,
            &self.names.titles,
            cx,
        );
    }

    // More of a file

    fn grow(&mut self, key: Key, up: i64, down: i64, cx: &mut Context<Self>) {
        let Some(entry) = self.entry.clone() else { return };
        let e = self.more.entry(key.clone()).or_insert((0, 0));
        e.0 += up;
        e.1 += down;
        let path = key.0.clone();
        let read = self.ws.read(cx).file_now(&path, Some((&entry, Side::Head)));
        if read.is_none() {
            let this = cx.weak_entity();
            let p = path.clone();
            self.ws.update(cx, |w, cx| {
                w.read_file(&p, Some((&entry, Side::Head)), cx, move |w, text, cx| {
                    if text.is_none() {
                        w.toast(format!("{path} can't be read here"), cx);
                    }
                    // After this update: a read kept is answered at once, while the pane and the store are both mid-update
                    cx.defer(move |cx| {
                        let _ = this.update(cx, |this, cx| {
                            if text.is_none() {
                                this.unreadable.insert(path.clone());
                            }
                            this.rebuild(false, cx)
                        });
                    });
                })
            });
        }
        self.rebuild(false, cx);
    }

    // Building the list

    /// Works out the cards and their rows from the review, your marks and the settings, and tells the list what changed: a card's rows
    /// spliced where they differ, so the view stays put; `top` opens it at the top.
    fn rebuild(&mut self, top: bool, cx: &mut Context<Self>) {
        let Some(entry) = self.entry.clone() else { return };
        let (review, reviewed, sel, notes) = {
            let ws = self.ws.read(cx);
            let sel = (!self.bare && matches!(ws.route.view, View::Review))
                .then(|| ws.route.file.clone().map(|f| (f, ws.route.hunk)))
                .flatten();
            (
                ws.reviews.get(&entry).cloned(),
                ws.reviewed.get(&entry).cloned(),
                sel,
                ws.notes.clone(),
            )
        };
        let Some(review) = review else {
            if self.review.is_some() || top {
                self.review = None;
                self.cards.clear();
                self.splice_all();
            }
            cx.notify();
            return;
        };
        // A review read again: the changes followed by file and hunk, what's worked out from it anew
        let changed = !self.review.as_ref().is_some_and(|r| Arc::ptr_eq(r, &review));
        if self.keys.is_empty() || changed {
            if self.keys.is_empty() {
                let base = self.review.clone().unwrap_or(review.clone());
                self.keys = self.changes.iter().filter_map(|c| key_of(&base, *c)).collect();
            }
            if changed {
                self.on_review(&review, cx);
            }
        }
        let prefs = theme::prefs(cx).clone();
        let marks: HashSet<String> = reviewed.as_ref().map(|r| r.marks.iter().cloned().collect()).unwrap_or_default();
        let index: HashMap<&str, usize> = review.files.iter().enumerate().map(|(i, f)| (f.path.as_str(), i)).collect();
        let listed: Vec<(Change, Key)> = self
            .keys
            .iter()
            .filter_map(|k| {
                let file = *index.get(k.0.as_str())?;
                if k.1.is_some_and(|h| h >= review.files[file].hunks.len()) {
                    return None;
                }
                Some((Change { file, hunk: k.1 }, k.clone()))
            })
            .collect();
        let hide: Vec<Noise> = if self.bare { vec![] } else { prefs.hide.clone() };
        let done_of = |k: &Key| match mark_at(&self.units, k) {
            Some(m) => marks.contains(m),
            None => marks.contains(&mark_of(&review, k)),
        };
        let items: Vec<&(Change, Key)> = listed
            .iter()
            .filter(|(c, k)| Some(k) == sel.as_ref() || !hides(&review.files[c.file], done_of(k), &self.generated, c.hunk, &hide))
            .collect();
        self.counts = tally(
            listed.iter().map(|(c, k)| (&review.files[c.file], done_of(k), c.hunk)),
            &self.generated,
        );
        self.off = listed.len() - items.len();
        self.all = listed.len();
        // Who explains what, and the notes on each change
        let mut links: HashMap<(&str, i64), Vec<&Link>> = HashMap::new();
        for l in &review.links {
            links.entry((l.file.as_str(), l.hunk)).or_default().push(l);
        }
        let marked = reviewed.as_ref().map(|r| r.marked.clone()).unwrap_or_default();
        let live: HashSet<&String> = self.units.change.values().collect();
        let mut by_file: HashMap<&str, Vec<(&String, &Marked)>> = HashMap::new();
        for (k, m) in &marked {
            if let (Some(f), Some(_)) = (&m.file, &m.lines)
                && !live.contains(k)
            {
                by_file.entry(f.as_str()).or_default().push((k, m));
            }
        }
        let fold_setting = prefs.fold;
        let space = hide.contains(&Noise::Space) || (self.bare && prefs.hide.contains(&Noise::Space));
        let mut cards = Vec::with_capacity(items.len());
        for (c, key) in items {
            let f = &review.files[c.file];
            let h = c.hunk.and_then(|i| f.hunks.get(i));
            let mark = mark_at(&self.units, key).cloned().unwrap_or_else(|| change_mark(f, c.hunk));
            let done = marks.contains(&mark);
            if self.was_done.insert(key.clone(), done) != Some(done) {
                self.opened.remove(key);
            }
            let open = *self.opened.get(key).unwrap_or(&!(done && fold_setting));
            let lines: Vec<&str> = h.map(|h| body(&h.lines)).unwrap_or_default();
            // Changed since you reviewed an earlier version of it: worked out once a change, while its marks stay
            let prior = if done || h.is_none() {
                None
            } else {
                let cands = by_file.get(f.path.as_str());
                self.priors
                    .entry(key.clone())
                    .or_insert_with(|| {
                        let cands = cands?;
                        let list: Vec<(&[String], &str)> = cands
                            .iter()
                            .map(|(_, m)| (m.lines.as_deref().unwrap_or(&[]), m.at.as_str()))
                            .collect();
                        let k = last_reviewed(&h?.lines, &list)?;
                        let m = cands[k].1;
                        Some(Prior {
                            lines: m.lines.clone().unwrap_or_default(),
                            at: m.at.clone(),
                            rev: m.rev.clone(),
                        })
                    })
                    .clone()
            };
            let whole = self.whole.contains(key);
            let since = match (&prior, h) {
                (Some(p), Some(h)) if !whole && open => since_rows(since::since(&p.lines, &h.lines)),
                _ => vec![],
            };
            let same = if space { respaced(&lines) } else { HashMap::new() };
            let gone: HashSet<usize> = same.values().copied().collect();
            let shown: Vec<usize> = (0..lines.len()).filter(|i| !gone.contains(i)).collect();
            let side = h.is_some() && *self.sides.get(key).unwrap_or(&(self.wide && rewritten(&lines)));
            let explains: Vec<Link> = explains(
                links
                    .get(&(f.path.as_str(), c.hunk.map_or(-1, |i| i as i64)))
                    .into_iter()
                    .flatten()
                    .copied(),
                &self.names,
            )
            .into_iter()
            .cloned()
            .collect();
            let focus = explains
                .iter()
                .find(|l| l.lines.is_some() && self.names.cur.as_deref() == Some(&l.doc))
                .and_then(|l| l.lines.as_ref())
                .map(|x| (if x.side == "-" { '-' } else { '+' }, x.first, x.last));
            let at = span(h);
            let notes = notes
                .iter()
                .filter(|n| {
                    n.resolved.is_none()
                        && n.at.node.is_none()
                        && n.at.file.as_deref() == Some(&f.path)
                        && match (at, n.at.lines) {
                            (Some(a), Some(b)) => b.0 <= a.1 && b.1 >= a.0,
                            _ => true,
                        }
                })
                .count();
            let more = self.more_of(&entry, f, c.hunk, cx);
            let cols = lines
                .iter()
                .map(|l| detab(l.get(1..).unwrap_or("")).map_or_else(|| l.chars().count().saturating_sub(1), |(t, _)| t.chars().count()))
                .chain(
                    more.iter()
                        .flat_map(|(m, _)| m.above.iter().chain(&m.below))
                        .map(|x| x.text.chars().count()),
                )
                .max()
                .unwrap_or(0);
            cards.push(Card {
                c: *c,
                key: key.clone(),
                mark,
                done,
                open,
                side,
                whole,
                since,
                shown,
                same,
                sides: side_rows(&lines),
                rows: h.map(|h| numbered(&lines, h.old, h.new)).unwrap_or_default(),
                pos: h.map(|h| positions(&lines, h.new)).unwrap_or_default(),
                more,
                explains,
                focus,
                notes,
                cols,
                prior,
            });
        }
        let moved = sel != self.sel;
        self.sel = sel;
        let old: Vec<(Key, Vec<Part>)> = self
            .cards
            .iter()
            .enumerate()
            .map(|(k, c)| (c.key.clone(), self.parts_of(k)))
            .collect();
        let was: HashMap<Key, bool> = self.cards.iter().map(|c| (c.key.clone(), c.open)).collect();
        self.cards = cards;
        // A body that opens or shuts eases there: pressed, checked and folding, or unchecked and opening
        if !top {
            for k in 0..self.cards.len() {
                let c = &self.cards[k];
                if was.get(&c.key).is_some_and(|w| *w != c.open) {
                    self.animate(k, cx);
                }
            }
        }
        let new: Vec<(Key, Vec<Part>)> = self.cards.iter().map(|c| (c.key.clone(), self.parts_of_card(c))).collect();
        self.layout(&old, &new, top);
        // A change picked elsewhere (n, p, a flag, a link) comes into view; one pressed in place stays where it is
        if moved
            && !std::mem::take(&mut self.quiet)
            && let Some(key) = self.sel.clone()
        {
            self.reveal(&key);
        }
        cx.notify();
    }

    fn on_review(&mut self, review: &Arc<Review>, cx: &mut Context<Self>) {
        self.review = Some(review.clone());
        if self.given.is_none() {
            self.units = Arc::new(units::<DocView>(review, &[]));
        }
        self.rev = rev_of(review);
        self.painted.clear();
        self.painting.clear();
        self.in_flight.clear();
        self.files.clear();
        self.files_in_flight.clear();
        self.priors.clear();
        self.moves = None;
        // The blocks it moved, found once a review, off the main thread
        let r = review.clone();
        // By file, then hunk, so a row finds its own without making a key
        let job = cx.background_spawn(async move {
            let mut by: MovesBy = HashMap::new();
            for ((file, hunk), lines) in moves(&r.files) {
                by.entry(file).or_default().insert(hunk, lines);
            }
            by
        });
        let at = review.clone();
        self.tasks.push(cx.spawn(async move |this, cx| {
            let m = job.await;
            this.update(cx, |this, cx| {
                if this.review.as_ref().is_some_and(|r| Arc::ptr_eq(r, &at)) {
                    this.moves = Some(Arc::new(m));
                    this.measure();
                    cx.notify();
                }
            })
            .ok();
        }));
        // What's generated: the .gitattributes at its head, at its top and each repo's
        let Some(entry) = self.entry.clone() else { return };
        let mut dirs: Vec<String> = vec![String::new()];
        for r in &review.repos {
            if !dirs.contains(&r.path) {
                dirs.push(r.path.clone());
            }
        }
        let found: Rc<std::cell::RefCell<(usize, Vec<(String, String)>)>> = Rc::default();
        let n = dirs.len();
        for dir in dirs {
            let path = if dir.is_empty() {
                ".gitattributes".to_string()
            } else {
                format!("{dir}/.gitattributes")
            };
            let (found, this) = (found.clone(), cx.weak_entity());
            self.ws.update(cx, |w, cx| {
                w.read_file(&path, Some((&entry, Side::Head)), cx, move |_, text, cx| {
                    let mut f = found.borrow_mut();
                    f.0 += 1;
                    if let Some(t) = text {
                        f.1.push((dir.clone(), t.to_string()));
                    }
                    if f.0 == n {
                        let g = Arc::new(Generated::new(&f.1));
                        let this = this.clone();
                        cx.defer(move |cx| {
                            let _ = this.update(cx, |this, cx| {
                                this.generated = g;
                                this.rebuild(false, cx)
                            });
                        });
                    }
                })
            });
        }
    }

    /// The lines around a hunk of a modified file, once asked for: before its file is read, how many are left above, and below up to
    /// the next hunk (Review.tsx#useMore).
    fn more_of(&self, entry: &str, f: &FileChange, hunk: Option<usize>, cx: &App) -> Option<(Around, Option<i64>)> {
        let i = hunk?;
        let h = f.hunks.get(i)?;
        if f.binary || (f.status != "modified" && f.status != "renamed") || self.unreadable.contains(&f.path) {
            return None;
        }
        let ask = self.more.get(&(f.path.clone(), Some(i))).copied().unwrap_or((0, 0));
        let text = (ask != (0, 0))
            .then(|| self.ws.read(cx).file_now(&f.path, Some((entry, Side::Head))))
            .flatten()
            .flatten();
        match text {
            Some(t) => {
                let t = t.strip_suffix('\n').unwrap_or(&t);
                let lines: Vec<&str> = t.split('\n').collect();
                let a = around(&f.hunks, i, &lines, ask.0, ask.1);
                let down = a.down;
                Some((a, Some(down)))
            }
            None => {
                let up = h.new as i64 - i.checked_sub(1).map_or(1, |p| f.hunks[p].new as i64 + f.hunks[p].new_lines as i64);
                let down = f.hunks.get(i + 1).map(|n| n.new as i64 - h.new as i64 - h.new_lines as i64);
                Some((
                    Around {
                        up,
                        down: down.unwrap_or(-1),
                        ..Default::default()
                    },
                    down,
                ))
            }
        }
    }

    fn parts_of(&self, k: usize) -> Vec<Part> {
        self.parts_of_card(&self.cards[k])
    }

    fn parts_of_card(&self, c: &Card) -> Vec<Part> {
        let mut out = vec![Part::Head];
        if self.folds.contains_key(&c.key) {
            out.push(Part::Fold);
        } else if c.open {
            out.extend(c.body());
        }
        out
    }

    /// The rows from the cards' parts; the list told of each card whose rows changed, card by card, so what's measured stays.
    fn layout(&mut self, old: &[(Key, Vec<Part>)], new: &[(Key, Vec<Part>)], top: bool) {
        let mut rows = Vec::with_capacity(new.iter().map(|x| x.1.len()).sum::<usize>() + 2);
        let mut spans = Vec::with_capacity(new.len());
        rows.push(Row::Top);
        for (k, (_, parts)) in new.iter().enumerate() {
            let start = rows.len();
            rows.extend(parts.iter().map(|p| Row::Card(k, *p)));
            spans.push(start..rows.len());
        }
        rows.push(Row::Bottom);
        let count = rows.len();
        self.rows = rows;
        self.spans = spans;
        self.measure();
        // Rows not measured yet are taken as a code line tall until they are: the list scrolls past them by that
        let hint = px(self.line_h.max(1.));
        if top || self.list.item_count() != 2 + old.iter().map(|x| x.1.len()).sum::<usize>() {
            self.list.reset_with_uniform_height(count, hint);
            return;
        }
        // Merge the two lists of cards, in their order: the same card's rows spliced if they differ, a card gone taken out, a new one put in
        let olds: HashSet<&Key> = old.iter().map(|x| &x.0).collect();
        let news: HashSet<&Key> = new.iter().map(|x| &x.0).collect();
        let (mut i, mut j, mut at) = (0, 0, 1);
        let mut spliced = false;
        while i < old.len() || j < new.len() {
            if i < old.len() && j < new.len() && old[i].0 == new[j].0 {
                let (a, b) = (old[i].1.len(), new[j].1.len());
                if old[i].1 != new[j].1 {
                    // Only the parts that differ: a card's header keeps its measure as its body opens or shuts
                    let same = old[i].1.iter().zip(&new[j].1).take_while(|(x, y)| x == y).count();
                    self.list.splice(at + same..at + a, b - same);
                    spliced = true;
                }
                at += b;
                i += 1;
                j += 1;
            } else if i < old.len() && !news.contains(&old[i].0) {
                self.list.splice(at..at + old[i].1.len(), 0);
                spliced = true;
                i += 1;
            } else if j < new.len() && !olds.contains(&new[j].0) {
                self.list.splice(at..at, new[j].1.len());
                spliced = true;
                at += new[j].1.len();
                j += 1;
            } else {
                // Reordered: start again
                self.list.reset_with_uniform_height(count, hint);
                return;
            }
        }
        if spliced {
            self.list = self.list.clone().with_uniform_item_height(hint);
        }
    }

    fn splice_all(&mut self) {
        self.layout(&[], &[], true);
    }

    // Folding

    /// A press on a card's header: it folds to that line, or opens, where it is, easing as it goes.
    fn fold(&mut self, k: usize, cx: &mut Context<Self>) {
        let c = &self.cards[k];
        let (key, open) = (c.key.clone(), c.open);
        // Its header held at the top: the view goes to its header, so it folds to that line
        let r = self.spans[k].clone();
        let top = self.list.logical_scroll_top().item_ix;
        if open && top > r.start && top < r.end {
            self.list.scroll_to(ListOffset {
                item_ix: r.start,
                offset_in_item: px(0.),
            });
        }
        self.opened.insert(key, !open);
        self.rebuild(false, cx);
    }

    /// Eases a card's body open or shut over 350 ms, as it is now, then shows it as it is; at once with less motion.
    fn animate(&mut self, k: usize, cx: &mut Context<Self>) {
        if cx.reduce_motion() || self.bench.is_some() {
            return;
        }
        let c = &self.cards[k];
        let open = c.open;
        let body = c.body();
        let view = f32::from(self.list.viewport_bounds().size.height).max(200.);
        let h: f32 = body.iter().map(|p| self.estimate(c, *p)).sum::<f32>().min(view);
        self.next_id += 1;
        let id = self.next_id;
        self.folds.insert(
            c.key.clone(),
            Fold {
                closing: !open,
                h0: h,
                start: 0,
                id,
            },
        );
        let key = c.key.clone();
        self.tasks.push(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(360)).await;
            this.update(cx, |this, cx| {
                if this.folds.get(&key).is_some_and(|f| f.id == id) {
                    this.folds.remove(&key);
                    this.rebuild(false, cx);
                }
            })
            .ok();
        }));
    }

    /// A part's height as drawn, unwrapped: for a body easing open or shut, and the scrollbar.
    fn estimate(&self, c: &Card, p: Part) -> f32 {
        let line = self.line_h;
        match p {
            Part::Head => uf(44.),
            Part::Cx => uf(37.),
            Part::SinceHead => uf(33.),
            Part::Since(k) => match c.since.get(k) {
                Some(SinceRow::Fold(_)) => uf(20.),
                _ => line,
            },
            Part::More(_) => uf(28.),
            Part::Line(i) => line + if self.moved(c, i).is_some_and(|m| m.head) { uf(25.) } else { 0. },
            Part::Ctx(..) | Part::Side(_) => line,
            Part::Fold => 0.,
        }
    }

    fn moved(&self, c: &Card, i: usize) -> Option<&Move> {
        self.moves.as_ref()?.get(c.key.0.as_str())?.get(&c.key.1?)?.get(&i)
    }

    // Colouring, off the main thread

    /// Asks for a card's colours; they come from the background executor with the rest asked for this frame.
    fn want(&mut self, k: usize, cx: &mut Context<Self>) {
        let c = &self.cards[k];
        if self.painted.contains_key(&c.key) || self.in_flight.contains(&c.key) || self.painting.contains_key(&c.key) {
            return;
        }
        self.painting.insert(c.key.clone(), c.c.file);
        if !self.queued {
            self.queued = true;
            self.tasks.push(cx.spawn(async move |this, cx| {
                this.update(cx, |this, cx| this.paint_wanted(cx)).ok();
            }));
        }
    }

    /// Colours what the rows drawn asked for, in one job: each hunk once, however many frames asked.
    fn paint_wanted(&mut self, cx: &mut Context<Self>) {
        self.queued = false;
        let Some(review) = self.review.clone() else { return };
        let wanted: Vec<(Key, usize)> = self.painting.drain().collect();
        if wanted.is_empty() {
            return;
        }
        let dark = self.dark;
        let jobs: Vec<(Key, String, Vec<String>)> = wanted
            .into_iter()
            .filter_map(|(k, file)| {
                let f = review.files.get(file)?;
                let h = f.hunks.get(k.1?)?;
                self.in_flight.insert(k.clone());
                Some((k, f.path.clone(), body(&h.lines).into_iter().map(str::to_string).collect()))
            })
            .collect();
        let job = cx.background_spawn(async move {
            jobs.into_iter()
                .map(|(k, path, lines)| {
                    let l: Vec<&str> = lines.iter().map(String::as_str).collect();
                    (k, Arc::new(paint(&path, &l, dark)))
                })
                .collect::<Vec<_>>()
        });
        self.tasks.retain(|t| !t.is_ready());
        self.tasks.push(cx.spawn(async move |this, cx| {
            let done = job.await;
            this.update(cx, |this, cx| {
                if this.dark != dark || !this.review.as_ref().is_some_and(|r| Arc::ptr_eq(r, &review)) {
                    return;
                }
                for (k, p) in done {
                    this.in_flight.remove(&k);
                    this.painted.insert(k, p);
                }
                cx.notify();
            })
            .ok();
        }));
    }

    /// A file's lines after the change, coloured whole, for the lines shown around its hunks.
    fn want_file(&mut self, path: &str, cx: &mut Context<Self>) {
        if self.files.contains_key(path) || !self.files_in_flight.insert(path.to_string()) {
            return;
        }
        let Some(entry) = self.entry.clone() else { return };
        let Some(Some(text)) = self.ws.read(cx).file_now(path, Some((&entry, Side::Head))) else {
            self.files_in_flight.remove(path);
            return;
        };
        let (p, dark) = (path.to_string(), self.dark);
        let job = cx.background_spawn(async move { highlight::lines(&p, text.lines(), dark).unwrap_or_default() });
        let p = path.to_string();
        self.tasks.push(cx.spawn(async move |this, cx| {
            let spans = job.await;
            this.update(cx, |this, cx| {
                if this.dark == dark {
                    this.files.insert(p, Arc::new(spans));
                    cx.notify();
                }
            })
            .ok();
        }));
    }

    // Undoing a change in a worktree

    /// Undoes a worktree's hunk there, tells the agent in the session, the hunk quoted; ⌘Z applies it again and takes the note back
    /// (Hunk.tsx#revertHunk).
    fn undo_hunk(&mut self, k: usize, cx: &mut Context<Self>) {
        let (Some(entry), Some(review)) = (self.entry.clone(), self.review.clone()) else {
            return;
        };
        let c = &self.cards[k];
        let (f, Some(i)) = (&review.files[c.c.file], c.c.hunk) else {
            return;
        };
        let (file, hunks, h) = (f.path.clone(), f.hunks.clone(), f.hunks[i].clone());
        let key = c.key.clone();
        self.undoing.insert(key.clone());
        cx.notify();
        let this = cx.weak_entity();
        let body = serde_json::json!({ "entry": entry, "file": file, "hunks": hunks, "hunk": h, "reverse": true });
        self.ws.update(cx, |w, cx| {
            let path = format!("/api/hunk?{}", crate::api::of(&w.name));
            let p2 = path.clone();
            w.fetch(
                cx,
                move |s| s.post::<_, serde_json::Value>(&path, &body),
                move |w, r, cx| {
                    let _ = this.update(cx, |this, cx| {
                        this.undoing.remove(&key);
                        cx.notify()
                    });
                    let after = match r {
                        Ok(v) => v.get("hunks").cloned().unwrap_or_default(),
                        Err(e) => return w.toast(format!("Not undone: {e}"), cx),
                    };
                    w.reread(&entry, cx);
                    // The agent is told in the session, as a note of its own
                    let session = w.sessions.as_ref().and_then(|s| s.active.clone()).unwrap_or_else(|| {
                        let id = format!("s{}", base36(now_ms()));
                        w.activate(id.clone(), cx);
                        id
                    });
                    let text = [
                        "I undid this change in the worktree, so these lines read as they did before it:".to_string(),
                        String::new(),
                        "```diff".into(),
                    ]
                    .into_iter()
                    .chain(h.lines.iter().cloned())
                    .chain(["```".into(), String::new(), "Leave it out unless we talk it over.".into()])
                    .collect::<Vec<_>>()
                    .join("\n");
                    let note = Note {
                        id: format!("n{}{}", base36(now_ms()), &base36(now_ms().wrapping_mul(2_654_435_761))[..4.min(7)]),
                        session,
                        entry: Some(entry.clone()),
                        at: Anchor {
                            file: Some(file.clone()),
                            lines: span(Some(&h)),
                            ..Default::default()
                        },
                        refs: None,
                        text,
                        created: now_iso(),
                        resolved: None,
                        reply: None,
                        kind: Some("fyi".into()),
                        suggest: None,
                    };
                    let told = note.id.clone();
                    w.save_note(note, cx);
                    let name = file.rsplit('/').next().unwrap_or(&file).to_string();
                    let (e2, f2) = (entry.clone(), file.clone());
                    w.step(format!("Undid a change in {name}"), move |w, cx| {
                        let body = serde_json::json!({ "entry": e2, "file": f2, "hunks": after, "hunk": h, "reverse": false });
                        w.fetch(
                            cx,
                            move |s| s.post::<_, serde_json::Value>(&p2, &body),
                            move |w, r, cx| {
                                if let Err(e) = r {
                                    w.toast(format!("Not undone: {e}"), cx);
                                }
                                w.delete_note(told, cx);
                                w.reread(&e2, cx);
                            },
                        );
                    });
                },
            )
        });
    }

    // Lines picked by their numbers

    fn drag_start(&mut self, k: usize, line: u32, shift: bool, cx: &mut Context<Self>) {
        let c = &self.cards[k];
        self.drag = Some(Drag {
            card: c.key.clone(),
            file: c.key.0.clone(),
            a: line,
            b: line,
            shift,
        });
        cx.notify();
    }

    fn drag_over(&mut self, k: usize, line: u32, cx: &mut Context<Self>) {
        if let Some(d) = &mut self.drag
            && d.card == self.cards[k].key
            && !d.shift
            && d.b != line
        {
            d.b = line;
            cx.notify();
        }
    }

    /// Letting go puts the lines picked in the review session as one place, which glows a moment.
    fn drag_end(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.drag.take() else { return };
        let lines = self.ws.update(cx, |w, cx| {
            w.draft = lines::pin(&w.draft, &d.file, d.a, d.b, d.shift);
            w.session_open = true;
            cx.notify();
            w.draft.last().and_then(|a| a.lines)
        });
        let (lo, hi) = lines.unwrap_or((d.a.min(d.b), d.a.max(d.b)));
        self.next_id += 1;
        let id = self.next_id;
        self.glow = Some((d.card, lo, hi, id));
        self.tasks.push(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(700)).await;
            this.update(cx, |this, cx| {
                if this.glow.as_ref().is_some_and(|g| g.3 == id) {
                    this.glow = None;
                    cx.notify();
                }
            })
            .ok();
        }));
        cx.notify();
    }

    /// Whether a line of a card is lit: picked by a drag, or glowing as it went in; and which.
    fn lit(&self, key: &Key, line: u32) -> Option<bool> {
        if let Some(d) = &self.drag
            && d.card == *key
            && line >= d.a.min(d.b)
            && line <= d.a.max(d.b)
            && !d.shift
        {
            return Some(true);
        }
        self.glow
            .as_ref()
            .filter(|g| g.0 == *key && line >= g.1 && line <= g.2)
            .map(|_| false)
    }

    // Sideways

    fn scroll_x(&mut self, k: usize, e: &ScrollEvent, cx: &mut Context<Self>) {
        if theme::prefs(cx).wrap || self.cards[k].side {
            return;
        }
        let d = e.delta.pixel_delta(px(self.line_h));
        let (dx, dy) = (f32::from(d.x), f32::from(d.y));
        let dx = if e.modifiers.shift && dx == 0. { dy } else { dx };
        if dx == 0. || (dx.abs() < dy.abs() && !e.modifiers.shift) {
            return;
        }
        let max = self.reach(k, cx);
        let x = self.xoff.entry(self.cards[k].key.clone()).or_insert(0.);
        let to = (*x - dx).clamp(0., max);
        if to != *x {
            *x = to;
            cx.notify();
        }
        cx.stop_propagation();
    }

    /// The width a line's text has, in the list.
    fn src_width(&self) -> f32 {
        let card = self.width.min(if self.centered() { uf(1040.) } else { f32::MAX }) - uf(32.) - 2.;
        (card - uf(46. + 46. + 22.)).max(0.)
    }

    fn centered(&self) -> bool {
        self.centered
    }
}

/// The mark a change has when no units name it.
fn mark_of(r: &Review, k: &Key) -> String {
    r.files
        .iter()
        .find(|f| f.path == k.0)
        .map(|f| change_mark(f, k.1))
        .unwrap_or_default()
}

/// This thread's CPU time, in milliseconds.
fn thread_ms() -> f32 {
    #[cfg(unix)]
    {
        let mut t = libc::timespec { tv_sec: 0, tv_nsec: 0 };
        // SAFETY: a valid clock and a timespec to write to
        unsafe { libc::clock_gettime(libc::CLOCK_THREAD_CPUTIME_ID, &mut t) };
        t.tv_sec as f32 * 1e3 + t.tv_nsec as f32 / 1e6
    }
    #[cfg(not(unix))]
    0.
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn base36(mut n: u64) -> String {
    let mut out = vec![];
    loop {
        out.push(char::from_digit((n % 36) as u32, 36).unwrap_or('0'));
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.iter().rev().collect()
}

/// Hides one kind of noise, or shows it again: kept as a setting, the same in the changes and the files.
pub fn flip(k: Noise, cx: &mut App) {
    theme::set(cx, |s| {
        if let Some(i) = s.hide.iter().position(|x| *x == k) {
            s.hide.remove(i);
        } else {
            s.hide.push(k);
        }
    });
}

/// Marks these reviewed or not, each mark remembering when, at what revision, and a code change's lines; a step ⌘Z takes back,
/// quietly. A check rings: a node's or a flow's (`Tree`) unlike code's, and a chord when it finishes a flow or the whole change
/// (Review.tsx#check).
#[allow(clippy::too_many_arguments)]
pub fn check(
    ws: &Entity<Workspace>,
    entry: &str,
    u: &Arc<Units>,
    rev: &str,
    keys: &[String],
    on: bool,
    kind: sound::Kind,
    titles: &HashMap<String, String>,
    cx: &mut App,
) {
    let before: HashSet<String> = ws
        .read(cx)
        .reviewed
        .get(entry)
        .map(|r| r.marks.iter().cloned().collect())
        .unwrap_or_default();
    let what = |k: &String, at: &str| Marked {
        rev: rev.to_string(),
        at: at.to_string(),
        file: u.lines.get(k).map(|x| x.0.clone()),
        lines: u.lines.get(k).map(|x| x.1.clone()),
    };
    let at = now_iso();
    let change = |mark: Vec<&String>, unmark: Vec<&String>, at: &str| ReviewChange {
        entry: entry.to_string(),
        mark: (!mark.is_empty()).then(|| mark.iter().map(|k| ((*k).clone(), what(k, at))).collect()),
        unmark: (!unmark.is_empty()).then(|| unmark.into_iter().cloned().collect()),
        ..Default::default()
    };
    let c = if on {
        change(keys.iter().collect(), vec![], &at)
    } else {
        change(vec![], keys.iter().collect(), &at)
    };
    let mut after = before.clone();
    for k in keys {
        if on {
            after.insert(k.clone());
        } else {
            after.remove(k);
        }
    }
    let all = on && !u.all.is_empty() && u.all.iter().all(|k| after.contains(k)) && !u.all.iter().all(|k| before.contains(k));
    let flow = if on {
        u.docs
            .iter()
            .filter_map(|d| Some((d, u.doc.get(d)?)))
            .find(|(_, ks)| {
                !ks.is_empty()
                    && ks.iter().any(|k| keys.contains(k))
                    && ks.iter().all(|k| after.contains(k))
                    && !ks.iter().all(|k| before.contains(k))
            })
            .map(|x| x.0.clone())
    } else {
        None
    };
    // Undone, each mark is as it was: what was marked before stays so
    let back = (
        keys.iter().filter(|k| before.contains(*k)).cloned().collect::<Vec<_>>(),
        keys.iter().filter(|k| !before.contains(*k)).cloned().collect::<Vec<_>>(),
    );
    let (entry2, u2, rev2) = (entry.to_string(), u.clone(), rev.to_string());
    let text = if all {
        "Everything in this change is reviewed".to_string()
    } else if let Some(f) = &flow {
        format!("Flow reviewed: {}", titles.get(f).unwrap_or(f))
    } else {
        format!(
            "{} {} reviewed",
            if on { "Marked" } else { "Unmarked" },
            ui::plural(keys.len(), if kind == sound::Kind::Code { "change" } else { "mark" })
        )
    };
    ws.update(cx, |w, cx| {
        w.change_review(c, cx);
        w.step(text, move |w, cx| {
            let at = now_iso();
            let mark = back.0.iter().map(|k| {
                (
                    k.clone(),
                    Marked {
                        rev: rev2.clone(),
                        at: at.clone(),
                        file: u2.lines.get(k).map(|x| x.0.clone()),
                        lines: u2.lines.get(k).map(|x| x.1.clone()),
                    },
                )
            });
            w.change_review(
                ReviewChange {
                    entry: entry2.clone(),
                    mark: (!back.0.is_empty()).then(|| mark.collect()),
                    unmark: (!back.1.is_empty()).then(|| back.1.clone()),
                    ..Default::default()
                },
                cx,
            );
        });
    });
    let s = theme::prefs(cx);
    if on && s.sound {
        sound::chime(
            if all {
                sound::Kind::All
            } else if flow.is_some() {
                sound::Kind::Flow
            } else {
                kind
            },
            s.volume,
        );
    }
}

// Drawing

/// A glyph the web app draws inline: the noise filter's funnel, the undo arrow; in a 24-unit box, stroked.
fn glyph(name: &'static str, size: f32, color: Hsla, fill: Option<Hsla>) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |b, _, window, _| {
            let s = f32::from(b.size.width) / 24.;
            let at = |x: f32, y: f32| point(b.origin.x + px(x * s), b.origin.y + px(y * s));
            let width = px((if name == "funnel" { 1.8 } else { 2.2 }) * s);
            let shape = |p: &mut PathBuilder| match name {
                "funnel" => {
                    p.move_to(at(4., 5.));
                    p.line_to(at(20., 5.));
                    p.line_to(at(13.8, 12.4));
                    p.line_to(at(13.8, 19.));
                    p.line_to(at(10.2, 17.2));
                    p.line_to(at(10.2, 12.4));
                    p.close();
                }
                _ => {
                    p.move_to(at(4., 9.));
                    p.line_to(at(15., 9.));
                    p.arc_to(point(px(5. * s), px(5. * s)), px(0.), false, true, at(15., 19.));
                    p.line_to(at(9., 19.));
                    p.move_to(at(8., 5.));
                    p.line_to(at(4., 9.));
                    p.line_to(at(8., 13.));
                }
            };
            if let Some(f) = fill {
                let mut p = PathBuilder::fill();
                shape(&mut p);
                if let Ok(path) = p.build() {
                    window.paint_path(path, f);
                }
            }
            let mut p = PathBuilder::stroke(width);
            shape(&mut p);
            if let Ok(path) = p.build() {
                window.paint_path(path, color);
            }
        },
    )
    .size(u(size))
    .flex_none()
}

/// A length at the app's size, as a number.
fn uf(x: f32) -> f32 {
    x * theme::zoom()
}

fn id(name: &str, k: usize) -> ElementId {
    ElementId::NamedInteger(SharedString::from(name.to_string()), k as u64)
}

impl ChangesPane {
    /// A row of the list.
    fn row(&mut self, ix: usize, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match self.rows.get(ix).copied() {
            Some(Row::Top) => div()
                .pt(u(13.))
                .when_some(self.lead.clone(), |d, lead| d.child(lead(window, cx)))
                .into_any_element(),
            // The list's own state is borrowed while it lays rows out: its height as the frame began
            Some(Row::Bottom) => div().h(px(self.view_h * 0.4)).into_any_element(),
            Some(Row::Card(k, part)) => {
                let last = self.spans.get(k).is_some_and(|r| ix + 1 == r.end);
                let inner = self.part(k, part, last, window, cx);
                self.frame(k, part == Part::Head, last, inner, cx)
            }
            None => div().into_any_element(),
        }
    }

    /// A card's frame around one of its rows: its edges, and the ring of the change picked.
    fn frame(&self, k: usize, first: bool, last: bool, inner: AnyElement, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let c = &self.cards[k];
        let sel = self.sel.as_ref() == Some(&c.key);
        let ring = match (sel, c.done) {
            (true, true) => t.green_soft,
            (true, false) => t.accent_soft,
            _ => theme::fade(t.accent_soft, 0.),
        };
        let edge = match (sel, c.done) {
            (true, true) => theme::mix(t.green, t.border, 0.45),
            (true, false) => theme::mix(t.accent, t.border, 0.55),
            _ if self.hover == Some(k) => t.border2,
            _ => t.border,
        };
        let card = div()
            .bg(t.surface)
            .border_l_1()
            .border_r_1()
            .border_color(edge)
            .when(first, |d| d.border_t_1().rounded_t(u(RADIUS)))
            .when(last, |d| d.border_b_1().rounded_b(u(RADIUS)))
            .overflow_hidden()
            .on_mouse_move(cx.listener(move |this, _, _, cx| {
                if this.hover != Some(k) {
                    this.hover = Some(k);
                    cx.notify();
                }
                cx.stop_propagation();
            }))
            .child(inner);
        let column = div()
            .w_full()
            .px(u(3.))
            .bg(ring)
            .when(first, |d| d.pt(u(3.)).rounded_t(u(RADIUS + 3.)))
            .when(last, |d| d.pb(u(3.)).rounded_b(u(RADIUS + 3.)))
            .child(card);
        div()
            .w_full()
            .px(u(13.))
            .when(last, |d| d.pb(u(10.)))
            .flex()
            .justify_center()
            .child(div().w_full().when(self.centered(), |d| d.max_w(u(1040. - 26.))).child(column))
            .into_any_element()
    }

    fn part(&mut self, k: usize, part: Part, last: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if matches!(part, Part::Line(_) | Part::Side(_)) && self.cards[k].c.hunk.is_some() {
            self.want(k, cx);
        }
        let row = match part {
            Part::Head => return self.head(k, false, cx),
            Part::Cx => self.cx_row(k, last, cx),
            Part::SinceHead => return self.since_head(k),
            Part::Since(i) => return self.since_row(k, i, last),
            Part::More(up) => self.more_row(k, up, last, cx),
            Part::Ctx(above, i) => self.ctx_row(k, above, i, last, cx),
            Part::Line(i) => self.line(k, i, last, cx),
            Part::Side(i) => return self.side_row(k, i, last, cx),
            Part::Fold => return self.folding(k, window, cx),
        };
        self.hbar(k, last, row, cx)
    }

    /// How far a card's lines reach past its view sideways, when they're not wrapped.
    fn reach(&self, k: usize, cx: &App) -> f32 {
        let c = &self.cards[k];
        if theme::prefs(cx).wrap || c.side {
            return 0.;
        }
        (c.cols as f32 * self.advance + uf(24.) - self.src_width()).max(0.)
    }

    /// Under a card's last line, when its lines reach past the view: a thin thumb to drag them sideways, as the web's block scrolls.
    fn hbar(&self, k: usize, last: bool, row: AnyElement, cx: &mut Context<Self>) -> AnyElement {
        let max = if last { self.reach(k, cx) } else { 0. };
        if max <= 0. {
            return row;
        }
        let t = self.t;
        let view = self.src_width();
        let x = self.xoff.get(&self.cards[k].key).copied().unwrap_or(0.);
        let thumb = (view * view / (view + max)).max(uf(32.));
        let at = x / max * (view - thumb);
        let held = self.hthumb.is_some_and(|h| h.0 == k);
        div()
            .relative()
            .child(row)
            .child(
                div()
                    .id(ElementId::NamedInteger("hbar".into(), k as u64))
                    .absolute()
                    .bottom(px(1.))
                    .left(u(46. + 46. + 22.))
                    .w(px(view))
                    .h(u(8.))
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, e: &gpui::MouseDownEvent, _, cx| {
                            cx.stop_propagation();
                            this.hthumb = Some((k, f32::from(e.position.x), x));
                            cx.notify();
                        }),
                    )
                    .child(
                        div()
                            .absolute()
                            .bottom(px(1.))
                            .left(px(at))
                            .w(px(thumb))
                            .h(u(5.))
                            .rounded(u(3.))
                            .bg(theme::fade(t.fg3, if held { 0.6 } else { 0.3 }))
                            .hover(|s| s.bg(theme::fade(t.fg3, 0.6))),
                    ),
            )
            .into_any_element()
    }

    /// Drags a card's lines sideways by its thumb.
    fn drag_hthumb(&mut self, to: f32, cx: &mut Context<Self>) {
        let Some((k, from, x0)) = self.hthumb else { return };
        let Some(key) = self.cards.get(k).map(|c| c.key.clone()) else { return };
        let max = self.reach(k, cx);
        let view = self.src_width();
        let thumb = (view * view / (view + max)).max(uf(32.));
        let x = (x0 + (to - from) * max / (view - thumb).max(1.)).clamp(0., max);
        if self.xoff.get(&key).copied().unwrap_or(0.) != x {
            self.xoff.insert(key, x);
            cx.notify();
        }
    }

    /// The card's header (.ch): its check, the arrow that undoes it in a worktree, its file, where it is, its state, what changed
    /// since your review, its counts and its buttons. A press folds it to this line, or opens it.
    fn head(&self, k: usize, sticky: bool, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let Some(review) = &self.review else {
            return div().into_any_element();
        };
        let c = &self.cards[k];
        let f = &review.files[c.c.file];
        let h = c.c.hunk.and_then(|i| f.hunks.get(i));
        let lines = h.map(|h| body(&h.lines)).unwrap_or_default();
        let add = lines.iter().filter(|l| l.starts_with('+')).count();
        let del = lines.iter().filter(|l| l.starts_with('-')).count();
        let (dir, name) = match f.path.rfind('/') {
            Some(i) => (f.path[..=i].to_string(), f.path[i + 1..].to_string()),
            None => (String::new(), f.path.clone()),
        };
        let status = match (&f.from, f.binary, f.status.as_str()) {
            (Some(from), _, _) => format!("renamed from {from}"),
            (_, true, _) => "binary".into(),
            (_, _, "modified") => String::new(),
            (_, _, s) => s.to_string(),
        };
        let tone = match f.status.as_str() {
            "added" => (t.green, t.green_soft),
            "deleted" => (t.red, t.red_soft),
            _ => (t.fg2, t.hover),
        };
        let worktree = matches!(review.target, Target::Worktree { .. }) && f.status == "modified" && !f.binary && h.is_some();
        let busy = self.undoing.contains(&c.key);
        let at = Anchor {
            file: Some(f.path.clone()),
            lines: span(h),
            ..Default::default()
        };
        let tag = if sticky { "sticky·" } else { "" };
        let ws = self.ws.clone();
        let open_file = {
            let (path, entry) = (f.path.clone(), self.ws.read(cx).shown().or(self.entry.clone()));
            let deleted = f.status == "deleted";
            let line = h.map(|h| (if deleted { h.old } else { h.new }).max(1));
            let ws = ws.clone();
            move |_: &gpui::ClickEvent, _: &mut Window, cx: &mut App| {
                cx.stop_propagation();
                ws.update(cx, |w, cx| {
                    w.go(
                        Route {
                            view: View::Files,
                            file: Some(path.clone()),
                            line,
                            entry: entry.clone(),
                            side: Some(if deleted { Side::Base } else { Side::Head }),
                            ..Default::default()
                        },
                        cx,
                    )
                })
            }
        };
        let note = {
            let ws = ws.clone();
            move |_: &gpui::ClickEvent, _: &mut Window, cx: &mut App| {
                cx.stop_propagation();
                let at = at.clone();
                ws.update(cx, |w, cx| w.pin(at, cx))
            }
        };
        let both = h.is_some_and(|h| h.old_lines > 0 && h.new_lines > 0);
        let fold_tip: SharedString = if c.open { "Fold it to this line" } else { "Unfold it" }.into();
        let has = c.notes > 0;
        let cm = |name: &str, wide: bool| {
            btn(id(&format!("{tag}{name}"), k), Kind::Icon).with(move |d| {
                d.h(u(24.))
                    .min_w(u(24.))
                    .rounded(u(RADIUS_S))
                    .when(wide, |d| d.w_auto().px(u(4.)).gap(u(4.)))
                    .when(!wide, |d| d.w(u(24.)))
            })
        };
        div()
            .id(id(&format!("{tag}ch"), k))
            .map(|d| crate::views::files::test_selector(d, format!("{tag}ch-{k}")))
            .flex()
            .items_center()
            .gap(u(8.))
            .min_h(u(44.))
            .px(u(12.))
            .py(u(8.))
            .bg(if c.done { theme::mix(t.green, t.bg2, 0.07) } else { t.bg2 })
            .when(c.open || self.folds.contains_key(&c.key), |d| d.border_b_1().border_color(t.border))
            .rounded_t(u(RADIUS - 1.))
            .when(!c.open && !self.folds.contains_key(&c.key), |d| d.rounded_b(u(RADIUS - 1.)))
            .cursor_pointer()
            .text_size(u(MD))
            .min_w_0()
            .tooltip(move |_, cx| ui::tooltip(fold_tip.clone(), cx))
            .on_click(cx.listener(move |this, _, _, cx| {
                if let Some(c) = this.cards.get(k) {
                    let (picked, sel) = (c.c, this.sel.as_ref() == Some(&c.key));
                    // A press folds it where it is, as a check does: the view stays where you scrolled it
                    this.pick(picked, !sel, cx);
                    this.fold(k, cx);
                }
            }))
            .child(ui::check(id(&format!("{tag}ck"), k), if c.done { 1. } else { 0. }, &t, {
                let this = cx.weak_entity();
                move |_, _, cx| {
                    let _ = this.update(cx, |this, cx| this.check_card(k, cx));
                }
            }))
            .when(worktree, |d| d.child(self.undo_button(k, busy, tag, cx)))
            .child(ui::file_icon(&f.path, false, false, 14., &t))
            .child(
                div()
                    .flex_shrink_1()
                    .min_w_0()
                    .truncate()
                    .font_family(theme::MONO)
                    .text_color(if c.done { t.fg2 } else { t.fg })
                    .child(StyledText::new(format!("{dir}{name}")).with_highlights([(
                        0..dir.len(),
                        HighlightStyle {
                            color: Some(t.fg3),
                            ..Default::default()
                        },
                    )])),
            )
            .child(
                div()
                    .flex_none()
                    .text_size(u(SM))
                    .text_color(t.fg2)
                    .whitespace_nowrap()
                    .child(where_(h, f)),
            )
            .when(!status.is_empty(), |d| d.child(ui::badge(status, tone.0, tone.1).flex_none()))
            .when_some(c.prior.as_ref(), |d, p| {
                let tip: SharedString = format!("You reviewed an earlier version of it {}", ago(&p.at)).into();
                d.child(
                    div()
                        .id(id(&format!("{tag}prior"), k))
                        .flex_none()
                        .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
                        .child(ui::badge("changed since your review", t.amber, t.amber_soft)),
                )
            })
            .child(div().flex_1())
            .when(h.is_some(), |d| {
                d.child(
                    div()
                        .flex_none()
                        .flex()
                        .gap(u(4.))
                        .text_size(u(SM))
                        .whitespace_nowrap()
                        .child(div().text_color(t.green).child(format!("+{add}")))
                        .child(div().text_color(t.red).child(format!("−{del}"))),
                )
            })
            .child(
                cm("cm", has)
                    .tip("Add this change to the review session (c)")
                    .child(icon("message", 13., if c.notes > 0 { t.accent } else { t.fg3 }))
                    .when(c.notes > 0, |b| {
                        b.child(div().text_size(u(SM)).text_color(t.accent).child(c.notes.to_string()))
                    })
                    .click(note),
            )
            .when(both, |d| {
                let side = c.side;
                d.child(
                    cm("side", false)
                        .on(side)
                        .tip(if side { "One column (v)" } else { "Old beside new (v)" })
                        .child(icon("columns", 13., if side { t.accent } else { t.fg3 }))
                        .click(cx.listener(move |this, _, _, cx| {
                            cx.stop_propagation();
                            if let Some(c) = this.cards.get(k) {
                                let (key, side) = (c.key.clone(), c.side);
                                this.sides.insert(key, !side);
                                this.rebuild(false, cx);
                            }
                        })),
                )
            })
            .child(
                cm("open", false)
                    .tip("Open the whole file in Files, at this change")
                    .child(icon("external", 13., t.fg3))
                    .click(open_file),
            )
            .into_any_element()
    }

    /// The arrow beside a worktree change's check: undoes it there, swinging back on hover and turning while it works.
    fn undo_button(&self, k: usize, busy: bool, tag: &str, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let el = div()
            .id(id(&format!("{tag}undo"), k))
            .size(u(20.))
            .flex_none()
            .rounded_full()
            .border_1()
            .border_color(t.border2)
            .bg(t.surface)
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .hover(|s| s.bg(t.red_soft).border_color(theme::mix(t.red, t.surface, 0.55)))
            .tooltip(|_, cx| {
                ui::tooltip(
                    "Undo this change in the worktree; the agent is told, and ⌘Z puts it back".into(),
                    cx,
                )
            })
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(cx.listener(move |this, _, _, cx| {
                cx.stop_propagation();
                if !this.undoing.contains(&this.cards[k].key) {
                    this.undo_hunk(k, cx);
                }
            }))
            .child(glyph("undo", 12., if busy { t.red } else { t.fg3 }, None));
        if busy && !cx.reduce_motion() {
            el.with_animation(
                id(&format!("{tag}undo-turn"), k),
                Animation::new(Duration::from_millis(800)).repeat(),
                |el, d| el.opacity(0.5 + 0.5 * (d * std::f32::consts::TAU).cos().abs()),
            )
            .into_any_element()
        } else {
            el.into_any_element()
        }
    }

    /// The line under a card's header: the hunk's context, the nodes that explain it, and the switch between what changed since your
    /// review and the whole.
    fn cx_row(&self, k: usize, last: bool, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let Some(review) = &self.review else {
            return div().into_any_element();
        };
        let c = &self.cards[k];
        let f = &review.files[c.c.file];
        let h = c.c.hunk.and_then(|i| f.hunks.get(i));
        let names = self.names.clone();
        let chips: Vec<AnyElement> = c
            .explains
            .iter()
            .enumerate()
            .map(|(n, l)| {
                let name = short(names.names.get(&l.doc).and_then(|m| m.get(&l.node)).unwrap_or(&l.node));
                let flow = if names.cur.as_deref() == Some(&l.doc) {
                    String::new()
                } else {
                    format!("{} › ", short(names.titles.get(&l.doc).unwrap_or(&l.doc)))
                };
                let tip: SharedString = format!("{}: {}", if l.by == "symbol" { "By symbol" } else { "By path" }, l.reference).into();
                let (doc, node) = (l.doc.clone(), l.node.clone());
                div()
                    .id(ElementId::NamedInteger(format!("chip·{k}").into(), n as u64))
                    .h(u(20.))
                    .px(u(8.))
                    .flex()
                    .items_center()
                    .rounded_full()
                    .bg(t.accent_soft)
                    .text_color(t.accent)
                    .text_size(u(SM))
                    .font_weight(FontWeight::MEDIUM)
                    .whitespace_nowrap()
                    .border_1()
                    .border_color(theme::fade(t.accent, 0.22))
                    .hover(|s| s.border_color(theme::fade(t.accent, 0.5)))
                    .cursor_pointer()
                    .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.stop_propagation();
                        cx.emit(ChangesEvent::Node {
                            doc: doc.clone(),
                            node: node.clone(),
                        })
                    }))
                    .child(format!("→ {flow}{name}"))
                    .into_any_element()
            })
            .collect();
        let none = c.explains.is_empty();
        div()
            .relative()
            .flex()
            .flex_wrap()
            .gap(u(8.))
            .items_center()
            .px(u(12.))
            .py(u(8.))
            .when(!last, |d| d.border_b_1().border_color(t.border))
            .text_size(u(SM))
            .when(!c.done, |d| d.child(self.bar(last)))
            .when_some(h.filter(|h| !h.context.is_empty()), |d, h| {
                d.child(
                    div()
                        .max_w_full()
                        .mr(u(4.))
                        .truncate()
                        .font_family(theme::MONO)
                        .text_size(u(SM))
                        .text_color(t.fg3)
                        .child(h.context.clone()),
                )
            })
            .children(chips)
            .when(none, |d| {
                d.child(
                    div()
                        .h(u(20.))
                        .px(u(8.))
                        .flex()
                        .items_center()
                        .gap(u(2.))
                        .rounded_full()
                        .bg(t.amber_soft)
                        .text_color(t.amber)
                        .text_size(u(SM))
                        .font_weight(FontWeight::MEDIUM)
                        .border_1()
                        .border_color(theme::fade(t.amber, 0.22))
                        .child(icon("alert", 11., t.amber))
                        .child("no node explains it"),
                )
            })
            .when(c.prior.is_some(), |d| {
                d.child(div().ml_auto().child(ui::segmented(
                    &format!("since·{k}"),
                    &["Since your review", "Whole"],
                    usize::from(c.whole),
                    136.,
                    &t,
                    {
                        let this = cx.weak_entity();
                        move |i, _, cx| {
                            let _ = this.update(cx, |this, cx| {
                                let key = this.cards[k].key.clone();
                                if i == 1 {
                                    this.whole.insert(key);
                                } else {
                                    this.whole.remove(&key);
                                }
                                this.rebuild(false, cx)
                            });
                        }
                    },
                )))
            })
            .into_any_element()
    }

    /// An unreviewed card's blue edge, where its rows have no colour of their own.
    fn bar(&self, last: bool) -> impl IntoElement {
        div()
            .absolute()
            .left_0()
            .top_0()
            .bottom_0()
            .w(u(3.))
            .bg(self.t.accent_fill)
            .when(last, |d| d.rounded_bl(u(RADIUS - 1.)))
    }

    /// The code's own look: its font, size and line height, its rows' columns.
    fn code(&self) -> gpui::Div {
        div()
            .flex()
            .font_family(theme::MONO)
            .line_height(px(self.line_h))
            .text_size(px(self.code_size))
    }

    /// A line number: pressed or dragged over, it picks lines for the review session.
    fn num(&self, k: usize, n: Option<u32>, line: Option<u32>, bg: Hsla, color: Hsla, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        div()
            .id(ElementId::NamedInteger(
                format!("ln·{k}").into(),
                u64::from(line.unwrap_or(0)) * 2 + u64::from(n.is_some()),
            ))
            .w(u(46.))
            .flex_none()
            .pr(u(12.))
            .flex()
            .justify_end()
            .bg(bg)
            .text_color(color)
            .cursor_pointer()
            .hover(move |s| s.text_color(t.accent))
            .tooltip(|_, cx| ui::tooltip(PICK.into(), cx))
            .map(|d| crate::views::files::test_selector(d, format!("num-{k}-{}-{}", line.unwrap_or(0), n.is_some())))
            .when_some(line, |d, line| {
                d.on_mouse_down(
                    MouseButton::Left,
                    cx.listener(move |this, e: &gpui::MouseDownEvent, _, cx| {
                        cx.stop_propagation();
                        this.drag_start(k, line, e.modifiers.shift, cx)
                    }),
                )
            })
            .children(n.map(|n| n.to_string()))
            .into_any_element()
    }

    /// The wrapper every code row shares: a drag over it picks its line; a sideways scroll moves its card's lines.
    fn code_row(&self, k: usize, line: Option<u32>, cx: &mut Context<Self>) -> gpui::Stateful<gpui::Div> {
        let mut d = self.code().id(id("row", k)).w_full().relative();
        if let Some(line) = line {
            d = d.on_mouse_move(cx.listener(move |this, _, _, cx| this.drag_over(k, line, cx)));
        }
        d.on_scroll(cx.listener(move |this, e: &ScrollEvent, _, cx| this.scroll_x(k, e, cx)))
            .when(self.cards[k].done, |d| d.opacity(0.6))
    }

    /// A line's text, scrolled sideways with its card or wrapped.
    #[allow(clippy::too_many_arguments)]
    fn src(&self, k: usize, row: usize, raw: &str, text: StyledText, line: Option<u32>, color: Hsla, wrap: bool) -> AnyElement {
        let key = &self.cards[k].key;
        let x = self.xoff.get(key).copied().unwrap_or(0.);
        // Its words pickable and copyable as a row of the card, the file and line their place for the session
        let plain = detab(raw).map_or_else(|| raw.to_string(), |d| d.0);
        let text = crate::select::selectable(format!("card·{}·{:?}", key.0, key.1), row, plain, text).at(Some(Anchor {
            file: Some(key.0.clone()),
            lines: line.map(|n| (n, n)),
            ..Default::default()
        }));
        if wrap {
            div().flex_1().min_w_0().pr(u(24.)).text_color(color).child(text).into_any_element()
        } else {
            div()
                .flex_1()
                .min_w_0()
                .overflow_hidden()
                .text_color(color)
                .child(div().relative().left(px(-x)).whitespace_nowrap().pr(u(24.)).child(text))
                .into_any_element()
        }
    }

    /// A line of a hunk in one column (Review.tsx#Lines): its numbers, its mark, its words; moved, in violet with where from;
    /// re-indented with whitespace hidden, unchanged.
    fn line(&self, k: usize, i: usize, last: bool, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let Some(review) = &self.review else {
            return div().into_any_element();
        };
        let c = &self.cards[k];
        let f = &review.files[c.c.file];
        let Some(h) = c.c.hunk.and_then(|x| f.hunks.get(x)) else {
            return div().into_any_element();
        };
        let lines = body(&h.lines);
        let Some(l) = lines.get(i) else { return div().into_any_element() };
        let r = c.rows[i];
        let same = c.same.contains_key(&i);
        let mark = if same {
            b' '
        } else {
            l.as_bytes().first().copied().unwrap_or(b' ')
        };
        let old = if same { c.rows[c.same[&i]].old } else { r.old };
        let p = self.painted.get(&c.key);
        let spans = p.and_then(|p| {
            if l.starts_with('-') {
                p.before.get(r.before?)
            } else {
                p.after.get(r.after?)
            }
        });
        let mv = self.moved(c, i);
        let words: Option<&[Range<usize>]> = match mv {
            Some(m) => m.words.as_deref(),
            None if same => None,
            None => p.and_then(|p| p.words.get(&i)).map(Vec::as_slice),
        };
        let hit = c.focus.is_some_and(|(side, a, b)| {
            let at = if side == '+' { r.new } else { old };
            at.is_some_and(|n| n >= a && n <= b)
        });
        let pos = c.pos.get(i).copied();
        let lit = pos.and_then(|n| self.lit(&c.key, n));
        let (bg, ln_bg, ln_fg, mk) = match (mv.is_some(), mark) {
            (true, _) => (t.purple_soft, theme::fade(t.purple, 0.16), t.fg2, t.purple),
            (_, b'+') => (t.add_bg, t.add_strong, t.fg2, t.green),
            (_, b'-') => (t.del_bg, t.del_strong, t.fg2, t.red),
            _ => (theme::fade(t.surface, 0.), theme::fade(t.surface, 0.), t.fg3, t.fg3),
        };
        let (bg, ln_bg, ln_fg) = match lit {
            Some(true) => (t.accent_soft2, theme::fade(t.surface, 0.), t.accent),
            _ => (bg, ln_bg, ln_fg),
        };
        let word_bg = match (mv.is_some(), mark) {
            (true, _) => theme::fade(t.purple, 0.3),
            (_, b'-') => t.del_word,
            _ => t.add_word,
        };
        let text = styled(l.get(1..).unwrap_or(""), spans, words, word_bg);
        let wrap = self.wrap;
        let row = self
            .code_row(k, pos, cx)
            .bg(bg)
            .when(mark == b' ' && !c.done && !hit && lit.is_none(), |d| d.child(self.bar(last)))
            .when(last, |d| d.rounded_b(u(RADIUS - 1.)))
            .child(self.num(k, old, pos, ln_bg, ln_fg, cx))
            .child(self.num(k, r.new, pos, ln_bg, ln_fg, cx))
            .child(
                div()
                    .w(u(22.))
                    .flex_none()
                    .flex()
                    .justify_center()
                    .text_color(if same { t.fg3 } else { mk })
                    .child(match mark {
                        b'+' => "+",
                        b'-' => "−",
                        _ if same => "·",
                        _ => "",
                    }),
            )
            .child(self.src(
                k,
                100_000 + i,
                l.get(1..).unwrap_or(""),
                text,
                r.new.or(old),
                if same { t.fg3 } else { t.fg },
                wrap,
            ))
            .when(hit || lit == Some(true), |d| {
                d.child(
                    div()
                        .absolute()
                        .left_0()
                        .top_0()
                        .bottom_0()
                        .w(u(3.))
                        .bg(if hit { t.accent } else { t.accent_fill }),
                )
            });
        let row = self.glowing(k, lit == Some(false), row.into_any_element());
        match mv.filter(|m| m.head) {
            Some(m) => div()
                .flex()
                .flex_col()
                .child(self.moved_from(k, i, m, cx))
                .child(row)
                .into_any_element(),
            None => row,
        }
    }

    /// Lines just put in the review session glow a moment, fading.
    fn glowing(&self, k: usize, on: bool, el: AnyElement) -> AnyElement {
        if !on {
            return el;
        }
        let (glow, bar) = (self.t.accent_soft2, self.t.accent_fill);
        let id = self.glow.as_ref().map_or(0, |g| g.3);
        div()
            .relative()
            .child(el)
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .bg(glow)
                    .border_l(u(3.))
                    .border_color(bar)
                    .with_animation(
                        ElementId::NamedInteger(format!("glow·{k}").into(), id),
                        Animation::new(Duration::from_millis(700)).with_easing(gpui::ease_out_quint()),
                        |el, d| el.opacity(1. - d),
                    ),
            )
            .into_any_element()
    }

    /// Above a block the change moved: where it came from or went, its lines there, a press away (Hunk.tsx#MovedFrom).
    fn moved_from(&self, k: usize, i: usize, m: &Move, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let name = m.file.rsplit('/').next().unwrap_or(&m.file).to_string();
        let lines = if m.first == m.last {
            m.first.to_string()
        } else {
            format!("{}–{}", m.first, m.last)
        };
        let (file, hunk) = (m.file.clone(), m.hunk);
        let tip: SharedString = format!("Show it: {}", m.file).into();
        div()
            .flex()
            .items_center()
            .gap(u(8.))
            .py(u(4.))
            .pr(u(12.))
            .pl(u(106.))
            .text_size(u(SM))
            .font_family(theme::SANS)
            .text_color(t.purple)
            .bg(theme::fade(t.purple, 0.06))
            .border_t_1()
            .border_color(theme::fade(t.purple, 0.22))
            .child(if m.dir == '+' { "↳" } else { "↱" })
            .child(if m.dir == '+' { "moved from" } else { "moved to" })
            .child(
                div()
                    .id(ElementId::NamedInteger(format!("mv·{k}").into(), i as u64))
                    .font_family(theme::MONO)
                    .underline()
                    .cursor_pointer()
                    .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        let file = file.clone();
                        this.ws.update(cx, |w, cx| {
                            w.patch(
                                |r| {
                                    r.mode = Mode::Split;
                                    r.file = Some(file);
                                    r.hunk = Some(hunk);
                                },
                                cx,
                            )
                        })
                    }))
                    .child(format!("{name} {lines}")),
            )
            .when(m.dir == '+', |d| {
                d.child(div().ml_auto().text_color(t.fg3).child("only what changed on the way is marked"))
            })
            .into_any_element()
    }

    /// A hunk old beside new, a row of it: the line before the change on the left, after it on the right (Hunk.tsx#Split).
    fn side_row(&self, k: usize, j: usize, last: bool, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let Some(review) = &self.review else {
            return div().into_any_element();
        };
        let c = &self.cards[k];
        let f = &review.files[c.c.file];
        let Some(h) = c.c.hunk.and_then(|x| f.hunks.get(x)) else {
            return div().into_any_element();
        };
        let lines = body(&h.lines);
        let Some(&(a, b)) = c.sides.get(j) else {
            return div().into_any_element();
        };
        let p = self.painted.get(&c.key);
        let half =
            |i: Option<usize>, left: bool, cx: &mut Context<Self>| -> AnyElement {
                let Some(i) = i else {
                    return div()
                        .flex_1()
                        .min_w_0()
                        .bg(gpui::pattern_slash(theme::fade(t.border, 0.55), 1., 6.))
                        .into_any_element();
                };
                let l = lines[i];
                let r = c.rows[i];
                let mark = l.as_bytes().first().copied().unwrap_or(b' ');
                let mv = self.moved(c, i);
                let spans = p.and_then(|p| if left { p.before.get(r.before?) } else { p.after.get(r.after?) });
                let words = match mv {
                    Some(m) => m.words.as_deref(),
                    None => p.and_then(|p| p.words.get(&i)).map(Vec::as_slice),
                };
                let (bg, ln_bg, mk) = match (mv.is_some(), mark) {
                    (true, _) => (t.purple_soft, theme::fade(t.purple, 0.16), t.purple),
                    (_, b'+') => (t.add_bg, t.add_strong, t.green),
                    (_, b'-') => (t.del_bg, t.del_strong, t.red),
                    _ => (theme::fade(t.surface, 0.), theme::fade(t.surface, 0.), t.fg3),
                };
                let word_bg = match (mv.is_some(), mark) {
                    (true, _) => theme::fade(t.purple, 0.3),
                    (_, b'-') => t.del_word,
                    _ => t.add_word,
                };
                let pos = c.pos.get(i).copied();
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .bg(bg)
                    .when(!left, |d| d.border_l_1().border_color(t.border))
                    .child(self.num(
                        k,
                        if left { r.old } else { r.new },
                        pos,
                        ln_bg,
                        if mark == b' ' { t.fg3 } else { t.fg2 },
                        cx,
                    ))
                    .child(
                        div()
                            .w(u(22.))
                            .flex_none()
                            .flex()
                            .justify_center()
                            .text_color(mk)
                            .child(match mark {
                                b'+' => "+",
                                b'-' => "−",
                                _ => "",
                            }),
                    )
                    .child(div().flex_1().min_w_0().pr(u(12.)).text_color(t.fg).child(styled(
                        l.get(1..).unwrap_or(""),
                        spans,
                        words,
                        word_bg,
                    )))
                    .into_any_element()
            };
        let head = [a, b]
            .into_iter()
            .flatten()
            .find_map(|i| self.moved(c, i).filter(|m| m.head))
            .cloned();
        let pos = a.or(b).and_then(|i| c.pos.get(i).copied());
        let left = half(a, true, cx);
        let right = half(b, false, cx);
        let row = self
            .code_row(k, pos, cx)
            .when(last, |d| d.rounded_b(u(RADIUS - 1.)))
            .child(left)
            .child(right)
            .into_any_element();
        match head {
            Some(m) => div()
                .flex()
                .flex_col()
                .child(self.moved_from(k, j, &m, cx))
                .child(row)
                .into_any_element(),
            None => row,
        }
    }

    /// A line the change left alone, shown around a hunk: numbered on both sides, coloured as its file, pickable as the hunk's are.
    fn ctx_row(&mut self, k: usize, above: bool, i: usize, last: bool, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let path = self.cards[k].key.0.clone();
        self.want_file(&path, cx);
        let c = &self.cards[k];
        let Some((m, _)) = &c.more else { return div().into_any_element() };
        let Some(x) = (if above { m.above.get(i) } else { m.below.get(i) }) else {
            return div().into_any_element();
        };
        let spans = self.files.get(&path).and_then(|s| s.get((x.new - 1).max(0) as usize));
        let line = u32::try_from(x.new).ok();
        let lit = line.and_then(|n| self.lit(&c.key, n));
        let text = styled(&x.text, spans, None, t.add_word);
        let wrap = self.wrap;
        let bg = if lit == Some(true) {
            t.accent_soft2
        } else {
            theme::fade(t.bg2, 0.6)
        };
        let row = if c.side {
            let half = |n: i64, left: bool, cx: &mut Context<Self>| {
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .when(!left, |d| d.border_l_1().border_color(t.border))
                    .child(self.num(k, u32::try_from(n).ok(), line, theme::fade(t.bg2, 0.), t.fg3, cx))
                    .child(div().w(u(22.)).flex_none())
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .pr(u(12.))
                            .text_color(t.fg2)
                            .child(styled(&x.text, spans, None, t.add_word)),
                    )
            };
            let (l, r) = (half(x.old, true, cx), half(x.new, false, cx));
            self.code_row(k, line, cx).bg(bg).child(l).child(r)
        } else {
            self.code_row(k, line, cx)
                .bg(bg)
                .child(self.num(k, u32::try_from(x.old).ok(), line, theme::fade(t.bg2, 0.), t.fg3, cx))
                .child(self.num(k, line, line, theme::fade(t.bg2, 0.), t.fg3, cx))
                .child(div().w(u(22.)).flex_none())
                .child(self.src(k, if above { i } else { 200_000 + i }, &x.text, text, line, t.fg2, wrap))
        };
        let row = row.when(last, |d| d.rounded_b(u(RADIUS - 1.))).with_animation(
            ElementId::NamedInteger(format!("xtra·{k}·{}", u8::from(above)).into(), i as u64),
            Animation::new(Duration::from_millis(150)).with_easing(gpui::ease_out_quint()),
            |el, d| el.opacity(d),
        );
        self.glowing(k, lit == Some(false), row.into_any_element())
    }

    /// A row that shows twenty more of the file above or below a hunk, its arrow nudging on hover; gone once there's none left
    /// (Hunk.tsx#MoreLines).
    fn more_row(&self, k: usize, up: bool, last: bool, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let c = &self.cards[k];
        let Some((m, down)) = &c.more else {
            return div().into_any_element();
        };
        let left = if up { Some(m.up) } else { *down };
        let label = match left {
            Some(n) if n <= 20 => ui::plural(n as usize, "more line"),
            _ => "20 more lines".to_string(),
        };
        let mid = ElementId::NamedInteger(format!("more·{}", if up { "up" } else { "down" }).into(), k as u64);
        let touch = ElementId::NamedInteger(format!("more-arrow·{}", if up { "up" } else { "down" }).into(), k as u64);
        let key = c.key.clone();
        let tip: SharedString = format!("Show the file's lines {} this change", if up { "above" } else { "below" }).into();
        let hovered = self.hover_more == Some((k, up));
        div()
            .id(mid)
            .flex()
            .items_center()
            .gap(u(8.))
            .w_full()
            .h(u(28.))
            .pl(u(32.))
            .border_dashed()
            .border_color(t.border)
            .when(up, |d| d.border_b_1())
            .when(!up, |d| d.border_t_1())
            .when(last, |d| d.rounded_b(u(RADIUS - 1.)))
            .bg(t.bg2)
            .text_color(t.fg3)
            .text_size(u(SM))
            .font_weight(FontWeight::MEDIUM)
            .cursor_pointer()
            .hover(|s| s.bg(t.accent_soft).text_color(t.accent))
            .when(c.done, |d| d.opacity(0.6))
            .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
            .on_hover(cx.listener(move |this, on: &bool, _, cx| {
                let v = on.then_some((k, up));
                if this.hover_more != v && (*on || this.hover_more == Some((k, up))) {
                    this.hover_more = v;
                    cx.notify();
                }
            }))
            .on_click(cx.listener(move |this, _, _, cx| this.grow(key.clone(), if up { 20 } else { 0 }, if up { 0 } else { 20 }, cx)))
            .child(
                div()
                    .w(u(12.))
                    .flex()
                    .justify_center()
                    .child(if up { "↑" } else { "↓" })
                    .with_spring(
                        touch,
                        SpringAnimation::new(SNAP).to(u(if hovered { if up { -2. } else { 2. } } else { 0. })),
                        |el, y| el.relative().top(y),
                    ),
            )
            .child(label)
            .when(left.is_some_and(|n| n > 20), |d| {
                d.child(
                    div()
                        .text_color(t.fg3)
                        .font_weight(FontWeight::NORMAL)
                        .child(format!("of {}", left.unwrap_or(0))),
                )
            })
            .into_any_element()
    }

    /// Above a hunk that changed since you reviewed it: when, at what, and how much moved (Hunk.tsx#SinceLines).
    fn since_head(&self, k: usize) -> AnyElement {
        let t = self.t;
        let c = &self.cards[k];
        let Some(p) = &c.prior else { return div().into_any_element() };
        let own = c
            .since
            .iter()
            .filter(|r| matches!(r, SinceRow::Line(s) if s.kind != since::Kind::Same && !s.base))
            .count();
        let base = c
            .since
            .iter()
            .any(|r| matches!(r, SinceRow::Line(s) if s.base && s.kind != since::Kind::Same));
        let rev = if !p.rev.is_empty() && !p.rev.starts_with("w:") {
            format!(" at {}", p.rev.get(..7).unwrap_or(&p.rev))
        } else {
            String::new()
        };
        div()
            .px(u(12.))
            .py(u(8.))
            .text_size(u(SM))
            .text_color(t.amber)
            .bg(t.amber_soft)
            .border_b_1()
            .border_color(theme::fade(t.amber_fill, 0.3))
            .flex()
            .gap(u(4.))
            .child(format!(
                "Since your review {}{rev}: {} moved",
                ago(&p.at),
                if own > 0 {
                    ui::plural(own, "line")
                } else {
                    "nothing of its own".into()
                }
            ))
            .when(base, |d| d.child(div().text_color(t.fg3).child(" · gray lines came with the base")))
            .into_any_element()
    }

    fn since_row(&self, k: usize, i: usize, last: bool) -> AnyElement {
        let t = self.t;
        let c = &self.cards[k];
        match c.since.get(i) {
            Some(SinceRow::Fold(n)) => div()
                .py(u(2.))
                .pr(u(12.))
                .pl(u(114.))
                .text_size(u(SM))
                .text_color(t.fg3)
                .bg(t.bg2)
                .when(last, |d| d.rounded_b(u(RADIUS - 1.)))
                .child(format!(
                    "⋯ {} as you reviewed {}",
                    ui::plural(*n, "line"),
                    if *n == 1 { "it" } else { "them" }
                ))
                .into_any_element(),
            Some(SinceRow::Line(s)) => {
                let (bg, fg, strike) = match (s.base, s.kind) {
                    (true, since::Kind::Gone | since::Kind::New) => (t.hover, t.fg3, false),
                    (_, since::Kind::Same) => (theme::fade(t.surface, 0.), t.fg3, false),
                    (_, since::Kind::Gone) => (t.del_bg, t.fg2, true),
                    (_, since::Kind::New) => (t.add_bg, t.fg, false),
                };
                let label = match s.kind {
                    since::Kind::Gone => "then",
                    since::Kind::New => "now",
                    since::Kind::Same => "",
                };
                let mark = match s.line.as_bytes().first() {
                    Some(b'-') => "−",
                    Some(b'+') => "+",
                    _ => "",
                };
                let text = s.line.get(1..).unwrap_or("").to_string();
                self.code()
                    .w_full()
                    .relative()
                    .bg(bg)
                    .when(last, |d| d.rounded_b(u(RADIUS - 1.)))
                    .child(
                        div()
                            .w(u(46.))
                            .flex_none()
                            .pr(u(12.))
                            .pt(u(2.))
                            .flex()
                            .justify_end()
                            .font_family(theme::SANS)
                            .text_size(u(XS))
                            .text_color(t.fg3)
                            .child(label),
                    )
                    .child(div().w(u(46.)).flex_none())
                    .child(div().w(u(22.)).flex_none().flex().justify_center().text_color(t.fg3).child(mark))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .overflow_hidden()
                            .whitespace_nowrap()
                            .text_color(fg)
                            .when(strike, |d| d.line_through().text_decoration_color(theme::fade(t.red, 0.45)))
                            .child(text),
                    )
                    .when(s.kind == since::Kind::New && !s.base, |d| {
                        d.child(div().absolute().left_0().top_0().bottom_0().w(u(3.)).bg(t.green))
                    })
                    .into_any_element()
            }
            None => div().into_any_element(),
        }
    }

    /// A card's body easing open or shut: its first rows drawn into a box whose height eases, as the web's grid rows do.
    fn folding(&mut self, k: usize, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let c = &self.cards[k];
        let Some(fold) = self.folds.get(&c.key).copied() else {
            return div().into_any_element();
        };
        let body = c.body();
        let mut h = 0.;
        let mut parts = vec![];
        for p in body.into_iter().skip(fold.start) {
            if h >= fold.h0 {
                break;
            }
            h += self.estimate(&self.cards[k], p);
            parts.push(p);
        }
        let n = parts.len();
        let els: Vec<AnyElement> = parts
            .into_iter()
            .enumerate()
            .map(|(i, p)| self.part(k, p, i + 1 == n, window, cx))
            .collect();
        let (h0, closing) = (fold.h0, fold.closing);
        div()
            .overflow_hidden()
            .child(div().flex().flex_col().children(els))
            .with_animation(
                ElementId::NamedInteger("fold".into(), fold.id),
                Animation::new(Duration::from_millis(350)).with_easing(gpui::ease_out_quint()),
                move |el, d| {
                    let p = if closing { 1. - d } else { d };
                    el.h(px(h0 * p))
                        .opacity((if closing { 1. - d / 0.7 } else { d / 0.7 }).clamp(0., 1.))
                },
            )
            .into_any_element()
    }
}

impl ChangesPane {
    /// The pane's header (.phead): what the list is and how much of it is reviewed; the holder's controls, a check for all of it,
    /// and the noise filter.
    fn phead(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let marks = self.marks(cx);
        let keys: Vec<String> = self.cards.iter().map(|c| c.mark.clone()).collect();
        let done = count(&keys, &marks);
        let st = state_of(Some(&keys), &marks);
        let sub = format!(
            "{}{}",
            self.sub,
            if self.cards.is_empty() {
                String::new()
            } else {
                format!(" · {done}/{} reviewed", self.cards.len())
            }
        );
        let title = self.title.clone();
        let tip = title.clone();
        div()
            .flex_none()
            .flex()
            .items_center()
            .gap(u(12.))
            .min_h(u(56.))
            .py(u(8.))
            .pr(u(12.))
            .pl(u(16.))
            .bg(theme::mix(t.bg2, t.bg, 0.88))
            .border_b_1()
            .border_color(t.border)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .id("changes-title")
                            .truncate()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_size(u(theme::BASE))
                            .when(self.mono, |d| d.font_family(theme::MONO))
                            .tooltip(move |_, cx| ui::tooltip(tip.clone(), cx))
                            .child(title),
                    )
                    .child(div().truncate().text_size(u(SM)).text_color(t.fg2).child(sub)),
            )
            .when(st.is_some_and(|s| s != State::Done) && self.cards.len() > 1, |d| {
                d.child(
                    btn("check-all", Kind::Ghost)
                        .small()
                        .tip("Mark every change listed here reviewed")
                        .child(icon("check", 13., t.fg2))
                        .child("All")
                        .click(cx.listener(|this, _, _, cx| this.check_all(cx))),
                )
            })
            .child(self.funnel(cx))
            .into_any_element()
    }

    /// The noise filter for the holder's header (Noise.tsx#NoiseMenu): a funnel that fills when it hides something, how many it hides
    /// popping in; its menu says how many of each kind the list holds.
    pub fn filter(&mut self, cx: &mut Context<Self>) -> AnyElement {
        self.funnel(cx)
    }

    fn funnel(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let hide = theme::prefs(cx).hide.clone();
        let on = !hide.is_empty();
        let off = self.off;
        let tint = if on { t.accent } else { t.fg3 };
        let button = btn("funnel", Kind::Ghost)
            .small()
            .on(self.menu)
            .tip("Hide the noise: reviewed changes, tests, generated and deleted files")
            .with(|d| d.px(u(8.)).gap(u(4.)))
            .child(glyph("funnel", 14., tint, on.then(|| theme::fade(t.accent, 0.22))))
            .when(off > 0, |b| {
                b.child(div().text_size(u(SM)).text_color(tint).child(format!("{off} hidden")).with_spring(
                    ElementId::NamedInteger("hidden-pop".into(), off as u64),
                    SpringAnimation::new(theme::SPRING).to(true).from(false),
                    |el, p| el.opacity(p.0.clamp(0., 1.)),
                ))
            })
            .click(cx.listener(|this, _, _, cx| {
                this.menu = !this.menu;
                cx.notify()
            }));
        let menu = self.menu.then(|| {
            let rows: Vec<AnyElement> = NOISE
                .iter()
                .enumerate()
                .map(|(i, (kind, label))| {
                    let picked = hide.contains(kind);
                    let kind = *kind;
                    btn(id("noise", i), Kind::Row)
                        .with(|d| d.w_full().h(u(36.)).px(u(12.)).gap(u(12.)))
                        .child(
                            div()
                                .size(u(16.))
                                .flex_none()
                                .rounded(u(RADIUS_XS))
                                .border(u(1.5))
                                .border_color(if picked { t.accent_fill } else { t.border2 })
                                .bg(if picked { t.accent_fill } else { theme::fade(t.accent_fill, 0.) })
                                .flex()
                                .items_center()
                                .justify_center()
                                .when(picked, |d| d.child(icon("check", 11., gpui::white()))),
                        )
                        .child(div().flex_1().text_color(t.fg).child(*label))
                        .child(div().text_color(t.fg3).text_size(u(MD)).child(self.counts[i].to_string()))
                        .click(move |_, _, cx| flip(kind, cx))
                        .into_any_element()
                })
                .collect();
            let foot = if off > 0 {
                format!("{} hidden here", ui::plural(off, "change"))
            } else {
                "Nothing here is hidden".into()
            };
            let this = cx.weak_entity();
            div().absolute().right_0().top(u(32.)).child(
                deferred(
                    anchored()
                        .anchor(gpui::Anchor::TopRight)
                        .snap_to_window_with_margin(u(8.))
                        .child(ui::opening(
                            "noise-menu",
                            ui::panel(&t)
                                .id("noise-panel")
                                .occlude()
                                .on_mouse_down_out(move |_, _, cx| {
                                    let _ = this.update(cx, |this, cx| {
                                        this.menu = false;
                                        cx.notify()
                                    });
                                })
                                .w(u(280.))
                                .p(u(8.))
                                .flex()
                                .flex_col()
                                .child(
                                    div()
                                        .px(u(12.))
                                        .pt(u(8.))
                                        .pb(u(4.))
                                        .text_size(u(SM))
                                        .text_color(t.fg3)
                                        .child("Hide"),
                                )
                                .children(rows)
                                .child(
                                    div()
                                        .mt(u(4.))
                                        .px(u(12.))
                                        .pt(u(8.))
                                        .pb(u(4.))
                                        .border_t_1()
                                        .border_color(t.border)
                                        .text_size(u(SM))
                                        .text_color(t.fg3)
                                        .child(foot),
                                ),
                        )),
                )
                .with_priority(1),
            )
        });
        div().relative().child(button).children(menu).into_any_element()
    }

    /// An empty list: what the filter hides, with a way to show it all, or what the holder says of nothing to list.
    fn empty(&self, cx: &mut Context<Self>) -> AnyElement {
        let t = self.t;
        let files = self.review.as_ref().is_some_and(|r| !r.files.is_empty());
        let (glyph_name, title, text): (&str, SharedString, Option<SharedString>) = if self.off > 0 {
            ("check", format!("{} hidden", ui::plural(self.off, "change")).into(), None)
        } else if let Some((a, b)) = &self.empty {
            ("file-icon", a.clone(), Some(b.clone()))
        } else if files {
            (
                "file-icon",
                "No code changes here".into(),
                Some("Nothing to list for this pick.".into()),
            )
        } else {
            (
                "file-icon",
                "No code changed".into(),
                Some("This change only touches tree docs.".into()),
            )
        };
        div()
            .flex()
            .flex_col()
            .items_center()
            .gap(u(12.))
            .py(u(64.))
            .px(u(24.))
            .text_color(t.fg2)
            .child(
                div()
                    .size(u(48.))
                    .rounded(u(theme::RADIUS_L))
                    .border_1()
                    .border_color(t.border)
                    .bg(t.bg2)
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(icon(glyph_name, 20., t.fg3)),
            )
            .child(
                div()
                    .text_size(u(theme::LG))
                    .text_color(t.fg)
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(title),
            )
            .when(self.off > 0, |d| {
                d.child(
                    div()
                        .flex()
                        .gap(u(4.))
                        .max_w(u(46. * 7.))
                        .child("The filter hides everything listed here.")
                        .child(
                            div()
                                .id("show-all")
                                .text_color(t.accent)
                                .underline()
                                .cursor_pointer()
                                .on_click(cx.listener(|_, _, _, cx| theme::set(cx, |s| s.hide.clear())))
                                .child("Show everything"),
                        ),
                )
            })
            .when_some(text, |d, x| d.child(div().max_w(u(46. * 7.)).text_center().child(x)))
            .into_any_element()
    }

    /// The card whose header is held at the top: the one the view starts in, while its body is still in view, and how far its end
    /// pushes the header up.
    fn sticky(&self) -> Option<(usize, f32)> {
        let top = self.list.logical_scroll_top();
        let Some(Row::Card(k, part)) = self.rows.get(top.item_ix).copied() else {
            return None;
        };
        let r = self.spans.get(k)?.clone();
        if r.len() < 2 || (part == Part::Head && top.offset_in_item <= px(0.)) {
            return None;
        }
        let view = self.list.viewport_bounds();
        let head = 44. * theme::zoom();
        // The card's end: its last row's bottom, less the gap after it and its ring and edge
        let end = self
            .list
            .bounds_for_item(r.end - 1)
            .map(|b| f32::from(b.bottom() - view.top()) - uf(10. + 3. + 1.));
        let y = end.map_or(0., |e| (e - head).min(0.));
        Some((k, y))
    }

    /// The scrollbar: where the view is among the rows, by their heights as drawn unwrapped; dragged, it moves the view.
    fn scrollbar(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let t = self.t;
        let view = f32::from(self.list.viewport_bounds().size.height);
        let total = self.prefix.last().copied().unwrap_or(0.) + view * 0.4;
        if total <= view + 1. || view <= 0. {
            return None;
        }
        let top = self.list.logical_scroll_top();
        let pos = self.prefix.get(top.item_ix).copied().unwrap_or(total) + f32::from(top.offset_in_item);
        let thumb = (view * view / total).max(uf(32.));
        let y = (pos / (total - view)).clamp(0., 1.) * (view - thumb);
        let dragging = self.thumb.is_some();
        Some(
            div()
                .id("scrollbar")
                .absolute()
                .top_0()
                .right_0()
                .bottom_0()
                .w(u(12.))
                .on_mouse_down(
                    MouseButton::Left,
                    cx.listener(move |this, e: &gpui::MouseDownEvent, _, cx| {
                        cx.stop_propagation();
                        let view_top = f32::from(this.list.viewport_bounds().top());
                        let at = f32::from(e.position.y) - view_top;
                        // On the thumb it holds where it was pressed; on the track it jumps there first
                        let grab = if at >= y && at <= y + thumb { at - y } else { thumb / 2. };
                        this.thumb = Some(grab);
                        this.drag_thumb(at, cx);
                    }),
                )
                .child(
                    div()
                        .absolute()
                        .right(u(2.))
                        .top(px(y))
                        .w(u(6.))
                        .h(px(thumb))
                        .rounded(u(3.))
                        .bg(theme::fade(t.fg3, if dragging { 0.6 } else { 0.35 }))
                        .hover(|s| s.bg(theme::fade(t.fg3, 0.6))),
                )
                .into_any_element(),
        )
    }

    fn drag_thumb(&mut self, at: f32, cx: &mut Context<Self>) {
        let Some(grab) = self.thumb else { return };
        let view = f32::from(self.list.viewport_bounds().size.height);
        let total = self.prefix.last().copied().unwrap_or(0.) + view * 0.4;
        let thumb = (view * view / total).max(uf(32.));
        let frac = ((at - grab) / (view - thumb).max(1.)).clamp(0., 1.);
        let want = frac * (total - view);
        // The row that far down, and how far into it
        let i = self
            .prefix
            .partition_point(|y| *y <= want)
            .saturating_sub(1)
            .min(self.rows.len().saturating_sub(1));
        self.list.scroll_to(ListOffset {
            item_ix: i,
            offset_in_item: px((want - self.prefix.get(i).copied().unwrap_or(0.)).max(0.)),
        });
        cx.notify();
    }

    /// Where each row starts, by the rows' heights as drawn unwrapped (a part's; a card's first row with its ring and edge, its last
    /// with its end and the gap), the bottom's room aside: what the scrollbar reads, worked out as the rows change.
    fn measure(&mut self) {
        let mut y = 0.;
        let mut out = Vec::with_capacity(self.rows.len() + 1);
        for (ix, r) in self.rows.iter().enumerate() {
            out.push(y);
            y += match *r {
                Row::Top => uf(13.),
                Row::Bottom => 0.,
                Row::Card(k, p) => {
                    let first = if p == Part::Head { uf(4.) } else { 0. };
                    let last = if self.spans[k].end == ix + 1 { uf(14.) } else { 0. };
                    self.estimate(&self.cards[k], p) + first + last
                }
            };
        }
        out.push(y);
        self.prefix = out;
    }

    /// The scroll bench: 200 px a frame, the gaps between frames, until the view stops at the end.
    fn bench_tick(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(b) = self.bench.as_mut() else { return };
        if !b.ready {
            if self.cards.is_empty() {
                return;
            }
            b.ready = true;
            eprintln!("bench scroll start: {} cards, {} rows", self.cards.len(), self.rows.len());
            b.started = Some(Instant::now());
        }
        let now = Instant::now();
        if let Some(last) = b.last {
            let gap = (now - last).as_secs_f32() * 1e3;
            if gap > 50. && std::env::var("TREEFY_BENCH_SLOW").is_ok() {
                eprintln!("slow frame {gap:.1} ms at row {}", self.list.logical_scroll_top().item_ix);
            }
            b.gaps.push(gap);
        }
        b.last = Some(now);
        let top = self.list.logical_scroll_top();
        if b.at == Some(top) {
            b.still += 1;
        } else {
            b.still = 0;
        }
        b.at = Some(top);
        if b.still >= 3 {
            let mut g = std::mem::take(&mut b.gaps);
            g.sort_by(f32::total_cmp);
            let mut c = std::mem::take(&mut *b.cpu.borrow_mut());
            c.sort_by(f32::total_cmp);
            let m = c.len().max(1);
            let at = |q: f32| c.get(((m as f32 * q) as usize).min(m - 1)).copied().unwrap_or(0.);
            eprintln!(
                "bench scroll work (main thread CPU): p50 {:.2} p99 {:.2} max {:.2} ms a frame, {} over 8 ms, {} over 16 ms",
                at(0.5),
                at(0.99),
                c.last().copied().unwrap_or(0.),
                c.iter().filter(|x| **x > 8.).count(),
                c.iter().filter(|x| **x > 16.).count()
            );
            let n = g.len().max(1);
            let pct = |q: f32| g.get(((n as f32 * q) as usize).min(n - 1)).copied().unwrap_or(0.);
            eprintln!(
                "bench scroll done: {} rows in {:.1} s, {} frames: gap p50 {:.2} p99 {:.2} max {:.2} ms, {} over 16.7 ms, {} over 25 ms",
                self.rows.len(),
                b.started.map_or(0., |s| s.elapsed().as_secs_f32()),
                g.len(),
                pct(0.5),
                pct(0.99),
                g.last().copied().unwrap_or(0.),
                g.iter().filter(|x| **x > 16.7).count(),
                g.iter().filter(|x| **x > 25.).count(),
            );
            self.bench = None;
            if std::env::var("TREEFY_EXIT").is_ok_and(|v| v == "1") {
                cx.quit();
            }
            return;
        }
        self.list.scroll_by(px(200.));
        window.request_animation_frame();
    }
}

impl Render for ChangesPane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        self.t = t;
        let prefs = theme::prefs(cx).clone();
        self.code_size = uf(prefs.code);
        self.line_h = (uf(prefs.code) * 1.6 * prefs.space).round();
        self.wrap = prefs.wrap;
        self.centered = prefs.centered;
        if t.dark != self.dark {
            self.dark = t.dark;
            self.painted.clear();
            self.painting.clear();
            self.in_flight.clear();
            self.files.clear();
            self.files_in_flight.clear();
        }
        let font = window.text_system().resolve_font(&gpui::font(theme::MONO));
        self.advance = window
            .text_system()
            .advance(font, px(self.code_size), 'm')
            .map_or(self.code_size * 0.6, |s| s.width.into());
        self.view_h = f32::from(self.list.viewport_bounds().size.height);
        let width = f32::from(self.list.viewport_bounds().size.width);
        if width != self.width {
            self.width = width;
            // Crossing 900 pixels turns rewritten changes old beside new, or back
            let wide = width >= uf(900.);
            if wide != self.wide {
                self.wide = wide;
                self.rebuild(false, cx);
            }
        }
        self.bench_tick(window, cx);
        // The main thread's own CPU time, so other work on the machine doesn't count
        let t0 = thread_ms();
        let timer = self.bench.as_ref().filter(|b| b.ready).map(|b| {
            let cpu = b.cpu.clone();
            canvas(|_, _, _| (), move |_, _, _, _| cpu.borrow_mut().push(thread_ms() - t0)).size_0()
        });
        let loading = self.entry.is_some() && self.review.is_none();
        let head = (self.head && !self.bare).then(|| self.phead(cx));
        let sticky = self.sticky().map(|(k, y)| {
            let el = self.head(k, true, cx);
            div()
                .id("sticky")
                .absolute()
                .top(px(y))
                .left_0()
                .right_0()
                .child(self.frame(k, false, false, el, cx))
        });
        let bar = self.scrollbar(cx);
        let body: AnyElement = if loading {
            div().p(u(24.)).text_color(t.fg3).child("Reading the change…").into_any_element()
        } else if self.cards.is_empty() && self.lead.is_none() {
            div()
                .id("empty")
                .size_full()
                .overflow_y_scroll()
                .child(self.empty(cx))
                .into_any_element()
        } else {
            div()
                .id("rows")
                .size_full()
                .relative()
                .child(
                    list(
                        self.list.clone(),
                        cx.processor(|this, ix: usize, window, cx| this.row(ix, window, cx)),
                    )
                    .size_full(),
                )
                .children(sticky)
                .children(bar)
                .into_any_element()
        };
        div()
            .id("changes")
            .size_full()
            .flex()
            .flex_col()
            .bg(t.bg2)
            .text_color(t.fg)
            .font_family(theme::SANS)
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _, _, cx| {
                    this.thumb = None;
                    this.hthumb = None;
                    this.drag_end(cx)
                }),
            )
            .on_mouse_up_out(
                MouseButton::Left,
                cx.listener(|this, _, _, cx| {
                    this.thumb = None;
                    this.hthumb = None;
                    this.drag_end(cx)
                }),
            )
            .on_mouse_move(cx.listener(|this, e: &gpui::MouseMoveEvent, _, cx| {
                if this.thumb.is_some() {
                    let at = f32::from(e.position.y - this.list.viewport_bounds().top());
                    this.drag_thumb(at, cx);
                }
                if this.hthumb.is_some() {
                    this.drag_hthumb(f32::from(e.position.x), cx);
                }
                if this.hover.is_some() {
                    this.hover = None;
                    cx.notify();
                }
            }))
            .children(head)
            .child(div().flex_1().min_h_0().child(body))
            .children(timer)
    }
}

// A harness for the pane's own checks, until the Review holds it: TREEFY_CHANGES=1 shows every change of the active entry in the Review
// tab, beside an empty column as wide as the web app's root tree and flow; n, p, x, v and w as the Review binds them.

gpui::actions!(changes, [NextChange, PrevChange, CheckChange, SideBySide, Whitespace]);

pub struct Harness {
    pane: Entity<ChangesPane>,
    ws: Entity<Workspace>,
    /// What TREEFY_CHANGES_DO asks done once the list shows, a step every half second: at:<px>, next, prev, check, side, space,
    /// more, moreup, fold:<card>, drag:<card>:<line>:<line>, menu, hide:<kind>, undo:<card>, z (undo the last step), whole:<card>.
    script: Option<Vec<String>>,
}

impl Harness {
    pub fn on() -> bool {
        std::env::var("TREEFY_CHANGES").is_ok_and(|v| !v.is_empty() && v != "0")
    }

    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.bind_keys([
            gpui::KeyBinding::new("n", NextChange, Some("ChangesHarness")),
            gpui::KeyBinding::new("p", PrevChange, Some("ChangesHarness")),
            gpui::KeyBinding::new("x", CheckChange, Some("ChangesHarness")),
            gpui::KeyBinding::new("v", SideBySide, Some("ChangesHarness")),
            gpui::KeyBinding::new("w", Whitespace, Some("ChangesHarness")),
        ]);
        let pane = cx.new(|cx| ChangesPane::new(ws.clone(), cx));
        cx.observe(&ws, |this, _, cx| this.fill(cx)).detach();
        let script = std::env::var("TREEFY_CHANGES_DO")
            .ok()
            .map(|s| s.split(',').map(str::to_string).collect());
        let mut h = Harness { pane, ws, script };
        h.fill(cx);
        h
    }

    fn play(&mut self, cx: &mut Context<Self>) {
        let Some(steps) = self.script.take() else { return };
        let pane = self.pane.clone();
        cx.spawn(async move |_, cx| {
            for step in steps {
                cx.background_executor().timer(Duration::from_millis(500)).await;
                eprintln!("do {step}");
                let parts: Vec<&str> = step.split(':').collect();
                let n = |i: usize| parts.get(i).and_then(|x| x.parse::<usize>().ok()).unwrap_or(0);
                let _ = pane.update(cx, |p, cx| match parts[0] {
                    "at" => {
                        p.list.scroll_by(px(n(1) as f32));
                        cx.notify()
                    }
                    "next" => p.next(1, cx),
                    "prev" => p.next(-1, cx),
                    "check" => {
                        p.check_picked(cx);
                    }
                    "side" => p.flip_side(cx),
                    "space" => p.flip_space(cx),
                    "more" => p.more_picked(false, cx),
                    "moreup" => p.more_picked(true, cx),
                    "fold" => p.fold(n(1), cx),
                    "drag" => {
                        p.drag_start(n(1), n(2) as u32, false, cx);
                        p.drag_over(n(1), n(3) as u32, cx);
                        p.drag_end(cx)
                    }
                    "menu" => {
                        p.menu = !p.menu;
                        cx.notify()
                    }
                    "hide" => {
                        if let Some((k, _)) = NOISE.iter().find(|(k, l)| {
                            l.to_lowercase().starts_with(parts.get(1).unwrap_or(&""))
                                || format!("{k:?}").to_lowercase() == parts.get(1).copied().unwrap_or("")
                        }) {
                            flip(*k, cx)
                        }
                    }
                    "undo" => p.undo_hunk(n(1), cx),
                    // Ctrl or ⌘+Z, as the shell binds it
                    "z" => p.ws.update(cx, |w, cx| w.undo(cx)),
                    "whole" => {
                        let key = p.cards[n(1)].key.clone();
                        p.whole.insert(key);
                        p.rebuild(false, cx)
                    }
                    _ => {}
                });
            }
        })
        .detach();
    }

    fn fill(&mut self, cx: &mut Context<Self>) {
        let ws = self.ws.read(cx);
        // Not before the project is open: a review read under no project's name is dropped as it comes
        if ws.project.is_none() {
            return;
        }
        let Some(entry) = ws.active() else { return };
        let Some(r) = ws.reviews.get(&entry).cloned() else {
            self.ws.update(cx, |w, cx| w.load_review(&entry, cx));
            return;
        };
        let all: Vec<Change> = r
            .files
            .iter()
            .enumerate()
            .flat_map(|(file, f)| {
                let n = f.hunks.len();
                (0..n.max(1)).map(move |h| Change {
                    file,
                    hunk: (n > 0).then_some(h),
                })
            })
            .collect();
        let titles = r.docs.iter().map(|d| (d.path.clone(), d.title.clone())).collect();
        self.pane.update(cx, |p, cx| {
            p.sub = "every change, by file".into();
            p.head = true;
            if p.names.titles.is_empty() {
                p.set_names(
                    Names {
                        titles,
                        ..Default::default()
                    },
                    cx,
                );
            }
            p.set(entry, all, "All changes", cx)
        });
        self.play(cx);
    }
}

impl Render for Harness {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let side: f32 = std::env::var("TREEFY_CHANGES")
            .ok()
            .and_then(|v| v.parse().ok())
            .filter(|w| *w > 1.)
            .unwrap_or(810.);
        let p = self.pane.clone();
        let (p1, p2, p3, p4, p5) = (p.clone(), p.clone(), p.clone(), p.clone(), p.clone());
        div()
            .key_context("ChangesHarness")
            .size_full()
            .flex()
            .on_action(move |_: &NextChange, _, cx| p1.update(cx, |p, cx| p.next(1, cx)))
            .on_action(move |_: &PrevChange, _, cx| p2.update(cx, |p, cx| p.next(-1, cx)))
            .on_action(move |_: &CheckChange, _, cx| {
                p3.update(cx, |p, cx| {
                    p.check_picked(cx);
                })
            })
            .on_action(move |_: &SideBySide, _, cx| p4.update(cx, |p, cx| p.flip_side(cx)))
            .on_action(move |_: &Whitespace, _, cx| p5.update(cx, |p, cx| p.flip_space(cx)))
            .child(div().w(u(side)).flex_none().h_full().border_r_1().border_color(t.border).bg(t.bg))
            .child(div().flex_1().min_w_0().h_full().child(self.pane.clone()))
    }
}

/// Whether a card is open, for the test harness.
#[cfg(test)]
impl ChangesPane {
    pub fn is_open(&self, k: usize) -> Option<bool> {
        self.cards.get(k).map(|c| c.open)
    }
}

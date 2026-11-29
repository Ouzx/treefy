//! The review session, as the web app's (apps/local/app/ui/Session.tsx, docs/notes.md): a window floating at the bottom right of every
//! page, out of its button's corner, in the session's own violet and blue. Your notes, questions and references for your agent in the
//! order you wrote them, its answers beside them; the session shown is the one `treefy notes` reads. The composer: the places picked
//! (`Workspace::draft`, which `Workspace::pin` fills from the other views) as chips, a note's kind (must-fix red, question blue, FYI
//! teal), a suggested fix for the lines picked, and the field, its gradient edge brighter as the pointer nears and whole while you
//! write. Each note resolves, or is deleted, as a step Ctrl or ⌘+Z takes back; its suggested fix applies to its worktree, and back. Copy
//! review notes copies the open ones as one prompt, then asks whether to start a new session or keep going. ⇧N opens it, ⇧O goes
//! where the next open note points.

use crate::api::{enc, of};
use crate::store::{Mode, Route, View, Workspace, now_iso};
use crate::textarea::{AreaEvent, TextArea};
use crate::theme::{self, BASE, MD, RADIUS, RADIUS_S, RADIUS_XL, RADIUS_XS, SM, SNAP, SPRING, Theme, XS, u};
use crate::types::*;
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AnimationExt, AnyElement, App, AppContext, BoxShadow, ClipboardItem, Context, ElementId, Entity, Focusable, FontWeight, Hsla,
    InteractiveElement, IntoElement, ParentElement, Render, ScrollHandle, SharedString, SpringAnimation, StatefulInteractiveElement,
    Styled, StyledText, Subscription, Task, Window, div, linear_color_stop, linear_gradient, point, prelude::FluentBuilder, px,
};
use std::time::Duration;

// The session's rules, ported from Session.tsx

/// Where a note points, in words (Session.tsx#anchorWords).
pub fn anchor_words(a: &Anchor) -> String {
    if a.doc.is_none() && a.file.is_none() && a.pr.is_none() {
        return match &a.quote {
            Some(q) => {
                let flat: String = q.split_whitespace().collect::<Vec<_>>().join(" ");
                let cut: String = flat.chars().take(40).collect();
                // The web cuts the quote after collapsing it, and adds … when the quote itself was longer
                format!("“{cut}{}”", if q.chars().count() > 40 { "…" } else { "" })
            }
            None => "The whole change".into(),
        };
    }
    let mut parts = vec![];
    if let Some(pr) = &a.pr {
        parts.push(match pr.strip_prefix("pr:") {
            Some(n) => format!("PR #{n}"),
            None => format!("branch {}", pr.get(7..).unwrap_or("")),
        });
    }
    if let Some(doc) = &a.doc {
        parts.push(match &a.node {
            Some(n) => format!("{doc} › {n}"),
            None => doc.clone(),
        });
    }
    if let Some(f) = &a.file {
        let at = match (a.lines, &a.symbol) {
            (Some((x, y)), _) if x == y => format!(":{x}"),
            (Some((x, y)), _) => format!(":{x}–{y}"),
            (None, Some(s)) => format!("#{s}"),
            _ => String::new(),
        };
        parts.push(format!("{f}{at}"));
    }
    parts.join(" · ")
}

/// Where a note points: its place, then the others, those with somewhere to go or words picked.
pub fn places_of(n: &Note) -> Vec<&Anchor> {
    std::iter::once(&n.at)
        .chain(n.refs.iter().flatten())
        .filter(|a| a.doc.is_some() || a.file.is_some() || a.pr.is_some() || a.quote.is_some())
        .collect()
}

fn goes(a: &Anchor) -> bool {
    a.doc.is_some() || a.file.is_some() || a.pr.is_some()
}

fn kind_word(k: &str) -> &'static str {
    match k {
        "must-fix" => "Must-fix",
        "question" => "Question",
        _ => "FYI",
    }
}

fn kind_tip(k: &str) -> &'static str {
    match k {
        "must-fix" => "It must change before you approve",
        "question" => "It wants an answer",
        _ => "For the agent to know; nothing to do",
    }
}

/// The open notes as one prompt an agent acts on: the session, each note in order with its id, change, places and the words picked
/// there (Session.tsx#asPrompt).
pub fn as_prompt(id: &str, open: &[&Note]) -> String {
    let one = |(i, n): (usize, &&Note)| {
        let places: Vec<String> = places_of(n).into_iter().filter(|a| goes(a)).map(anchor_words).collect();
        let mut where_ = vec![];
        if let Some(e) = &n.entry {
            where_.push(format!("on {e}"));
        }
        if !places.is_empty() {
            where_.push(format!("at {}", places.join("; ")));
        }
        let where_ = where_.join(", ");
        let kind = n
            .kind
            .as_deref()
            .map(|k| format!(" ({})", if k == "fyi" { "FYI" } else { k }))
            .unwrap_or_default();
        let mut lines = vec![format!(
            "{}. [{}]{kind}{}",
            i + 1,
            n.id,
            if where_.is_empty() { String::new() } else { format!(" {where_}") }
        )];
        for a in places_of(n) {
            for l in a.quote.iter().flat_map(|q| q.split('\n')) {
                lines.push(format!("   > {l}").trim_end().to_string());
            }
        }
        if !n.text.is_empty() {
            lines.extend(n.text.split('\n').map(|l| format!("   {l}").trim_end().to_string()));
        }
        lines.join("\n")
    };
    format!(
        "My review notes from treefy, session {id}: {}. Act on each, in order; when one is done, resolve it with what you did: treefy notes \
         --resolve <id> --reply \"<what you did>\"\n\n{}\n",
        plural_open(open.len()),
        open.iter().enumerate().map(one).collect::<Vec<_>>().join("\n\n")
    )
}

fn plural_open(n: usize) -> String {
    format!("{n} open note{}", if n == 1 { "" } else { "s" })
}

/// What ⇧O says of the note it went to: its place in the open ones, its kind and its first words.
pub fn next_words(k: usize, of_: usize, n: &Note) -> String {
    let kind = n
        .kind
        .as_deref()
        .map(|k| format!(", a {}", if k == "fyi" { "FYI" } else { k }))
        .unwrap_or_default();
    let first: String = n.text.split('\n').next().unwrap_or("").chars().take(80).collect();
    format!(
        "Note {} of {of_}{kind}: {}",
        k + 1,
        if first.is_empty() { anchor_words(&n.at) } else { first }
    )
}

/// A new note's id and a new session's, as the web app makes them: the time in base 36, a note's with six random letters after it.
fn base36(mut n: u128) -> String {
    let digits = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = vec![];
    while n > 0 {
        out.push(digits[(n % 36) as usize]);
        n /= 36;
    }
    if out.is_empty() {
        out.push(b'0');
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

pub fn note_id() -> String {
    let r = std::collections::hash_map::RandomState::new();
    let x = std::hash::BuildHasher::hash_one(&r, now_ms()) as u128;
    format!("n{}{}", base36(now_ms()), &format!("{:0>6}", base36(x % 36u128.pow(6))))
}

pub fn session_id() -> String {
    format!("s{}", base36(now_ms()))
}

/// Saves a note in its session, which becomes the agent's too if it wasn't yet; shown at once, then the session read again. `done` gets
/// the server's answer.
pub fn put_note(
    ws: &mut Workspace,
    note: Note,
    cx: &mut Context<Workspace>,
    done: impl FnOnce(&mut Workspace, crate::api::Result<Note>, &mut Context<Workspace>) + 'static,
) {
    let activate = !ws
        .sessions
        .as_ref()
        .is_some_and(|s| s.sessions.iter().any(|x| x.id == note.session) || s.active.as_ref() == Some(&note.session));
    match ws.notes.iter_mut().find(|n| n.id == note.id) {
        Some(n) => *n = note.clone(),
        None => ws.notes.push(note.clone()),
    }
    ws.notes.sort_by(|a, b| a.created.cmp(&b.created));
    let q = of(&ws.name);
    let id = note.session.clone();
    ws.fetch(
        cx,
        move |s| {
            if activate {
                s.send("PUT", &format!("/api/sessions/active?{q}"), Some(&serde_json::json!({ "id": id })))?;
            }
            s.post::<_, Note>(&format!("/api/notes?{q}"), &note)
        },
        move |ws, r, cx| {
            if r.is_ok() {
                ws.load_notes(cx);
            } else {
                // Not saved: what the server holds shows again
                ws.load_notes(cx);
            }
            done(ws, r, cx);
            cx.notify();
        },
    );
    cx.notify();
}

/// Goes where a note points, on the change it was written on: its node in the review, its change, else its lines in Files
/// (Session.tsx#goTo).
pub fn go_to(a: Anchor, entry: Option<String>, ws: &mut Workspace, cx: &mut Context<Workspace>) {
    let entry = entry.or_else(|| ws.active());
    if let Some(pr) = &a.pr {
        return ws.go(
            Route {
                view: View::Prs,
                pr: Some(pr.clone()),
                ..Default::default()
            },
            cx,
        );
    }
    if let (Some(doc), Some(node)) = (a.doc.clone(), a.node.clone()) {
        // The node's id in the review's tree, else the catalog's, by its name
        let q = format!(
            "/api/nodes?{}{}",
            of(&ws.name),
            entry.as_ref().map(|e| format!("&entry={}", enc(e))).unwrap_or_default()
        );
        let d2 = doc.clone();
        return ws.fetch(
            cx,
            move |s| s.get::<Vec<FlowNodes>>(&q),
            move |ws, r, cx| {
                let id = r
                    .ok()
                    .and_then(|f| f.into_iter().find(|f| f.doc == d2))
                    .and_then(|f| f.nodes.into_iter().find(|n| n.name == node))
                    .map(|n| n.id);
                ws.go(
                    Route {
                        view: View::Review,
                        mode: Mode::Split,
                        entry,
                        doc: Some(doc),
                        node: id,
                        ..Default::default()
                    },
                    cx,
                )
            },
        );
    }
    if let Some(file) = &a.file {
        let review = entry.as_ref().and_then(|e| ws.reviews.get(e)).cloned();
        let Some(f) = review.as_ref().and_then(|r| r.files.iter().find(|x| &x.path == file)) else {
            return ws.go(
                Route {
                    view: View::Files,
                    entry,
                    file: Some(file.clone()),
                    line: a.lines.map(|l| l.0),
                    symbol: a.symbol.clone(),
                    ..Default::default()
                },
                cx,
            );
        };
        let i = f.hunks.iter().position(|h| match a.lines {
            None => true,
            Some((x, y)) => h.new <= y && h.new + h.new_lines.max(1) - 1 >= x,
        });
        let hunk = i.or((!f.hunks.is_empty()).then_some(0));
        return ws.go(
            Route {
                view: View::Review,
                mode: Mode::Split,
                entry,
                file: Some(file.clone()),
                hunk,
                ..Default::default()
            },
            cx,
        );
    }
    ws.go(
        Route {
            view: View::Review,
            mode: Mode::Split,
            entry,
            doc: a.doc.clone(),
            ..Default::default()
        },
        cx,
    )
}

/// Text in the app's prose: paragraphs and list items, `code`, **bold** and *emphasis*, a fence as code, links by their words.
pub fn prose(text: &str, t: &Theme, space: f32) -> impl IntoElement {
    let lh = 1.6 * space;
    let mut blocks: Vec<AnyElement> = vec![];
    let mut para: Vec<String> = vec![];
    let mut fence: Option<Vec<String>> = None;
    let flush = |para: &mut Vec<String>, blocks: &mut Vec<AnyElement>| {
        if !para.is_empty() {
            let line = para.join(" ");
            blocks.push(inline(&line, t).into_any_element());
            para.clear();
        }
    };
    for l in text.lines() {
        if l.trim_start().starts_with("```") {
            match fence.take() {
                Some(code) => blocks.push(
                    div()
                        .p(u(8.))
                        .rounded(u(RADIUS_S))
                        .bg(t.bg2)
                        .font_family(theme::MONO)
                        .text_size(u(SM))
                        .whitespace_nowrap()
                        .overflow_hidden()
                        .children(code.into_iter().map(|c| div().child(c)))
                        .into_any_element(),
                ),
                None => {
                    flush(&mut para, &mut blocks);
                    fence = Some(vec![]);
                }
            }
            continue;
        }
        if let Some(code) = fence.as_mut() {
            code.push(l.to_string());
            continue;
        }
        let item = l.trim_start().strip_prefix("- ").or_else(|| l.trim_start().strip_prefix("* "));
        if l.trim().is_empty() {
            flush(&mut para, &mut blocks);
        } else if let Some(it) = item {
            flush(&mut para, &mut blocks);
            blocks.push(
                div()
                    .flex()
                    .gap(u(8.))
                    .child("•")
                    .child(div().flex_1().child(inline(it, t)))
                    .into_any_element(),
            );
        } else {
            para.push(l.trim().to_string());
        }
    }
    if let Some(code) = fence {
        blocks.push(
            div()
                .font_family(theme::MONO)
                .text_size(u(SM))
                .children(code.into_iter().map(|c| div().child(c)))
                .into_any_element(),
        );
    }
    flush(&mut para, &mut blocks);
    div()
        .flex()
        .flex_col()
        .gap(u(8.))
        .text_size(u(BASE))
        .line_height(u(BASE * lh))
        .text_color(t.fg)
        .children(blocks)
}

/// A line's inline marks: `code`, **bold**, *emphasis*, [words](link).
#[derive(Clone, Copy, Debug, PartialEq)]
enum Mark {
    Code,
    Bold,
    Em,
}

/// A line's text without its marks, and where each mark is: `code`, **bold**, *emphasis*; a link by its words.
fn marks(s: &str) -> (String, Vec<(std::ops::Range<usize>, Mark)>) {
    let (mut out, mut marks) = (String::new(), vec![]);
    let mut rest = s;
    while !rest.is_empty() {
        if rest.starts_with('[')
            && let Some(end) = rest.find("](")
            && let Some(close) = rest[end..].find(')')
        {
            out.push_str(&rest[1..end]);
            rest = &rest[end + close + 1..];
            continue;
        }
        let m = if rest.starts_with('`') {
            Some(("`", Mark::Code))
        } else if rest.starts_with("**") {
            Some(("**", Mark::Bold))
        } else if rest.starts_with('*') {
            Some(("*", Mark::Em))
        } else if rest.starts_with('_') {
            Some(("_", Mark::Em))
        } else {
            None
        };
        if let Some((marker, mark)) = m
            && let Some(end) = rest[marker.len()..].find(marker)
            && end > 0
        {
            let start = out.len();
            out.push_str(&rest[marker.len()..marker.len() + end]);
            marks.push((start..out.len(), mark));
            rest = &rest[marker.len() * 2 + end..];
            continue;
        }
        let c = rest.chars().next().unwrap_or(' ');
        out.push(c);
        rest = &rest[c.len_utf8()..];
    }
    (out, marks)
}

/// A line of prose with its marks drawn: code on a tint, bold, italic.
fn inline(s: &str, t: &Theme) -> StyledText {
    let (text, marks) = marks(s);
    let style = |m: Mark| match m {
        Mark::Code => gpui::HighlightStyle {
            background_color: Some(t.hover),
            ..Default::default()
        },
        Mark::Bold => gpui::HighlightStyle {
            font_weight: Some(FontWeight::SEMIBOLD),
            ..Default::default()
        },
        Mark::Em => gpui::HighlightStyle {
            font_style: Some(gpui::FontStyle::Italic),
            ..Default::default()
        },
    };
    StyledText::new(text).with_highlights(marks.into_iter().map(|(r, m)| (r, style(m))).collect::<Vec<_>>())
}

/// A suggested fix being written: the lines it's for, how they read, and the field they're edited in.
struct Fix {
    key: String,
    from: String,
    area: Entity<TextArea>,
}

pub struct SessionView {
    ws: Entity<Workspace>,
    area: Entity<TextArea>,
    fix: Option<Fix>,
    menu: bool,
    copied: usize,
    busy: bool,
    /// The session shown before the server names one: a note written first starts it
    pending: Option<String>,
    /// The open note ⇧O went to last
    last: Option<String>,
    /// The notes this window saved, by their words: what a timing run waits on
    saved: Vec<String>,
    applying: Option<String>,
    near: bool,
    refs: usize,
    was_open: bool,
    opened: u64,
    list: ScrollHandle,
    count: usize,
    poll: Option<Task<()>>,
    _subs: Vec<Subscription>,
}

impl SessionView {
    pub fn new(ws: Entity<Workspace>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let area = cx.new(|cx| TextArea::new("A note or a question for your agent", true, cx));
        let subs = vec![
            cx.subscribe_in(&area, window, |this, _, ev: &AreaEvent, window, cx| match ev {
                AreaEvent::Submit => this.add(window, cx),
                AreaEvent::Changed => cx.notify(),
                AreaEvent::Cancel => {}
            }),
            cx.observe_in(&ws, window, |this, ws, window, cx| {
                let (open, refs, n) = {
                    let w = ws.read(cx);
                    (w.session_open, w.draft.len(), w.notes.len())
                };
                // Opened, or a place picked: the composer takes the keys
                if open && (!this.was_open || refs != this.refs) {
                    if !this.was_open {
                        this.opened += 1;
                        this.start_polling(cx);
                    }
                    let f = this.area.focus_handle(cx);
                    window.focus(&f, cx);
                }
                if !open && this.was_open {
                    this.poll = None;
                    this.menu = false;
                }
                if n != this.count {
                    this.count = n;
                    this.list.scroll_to_bottom();
                }
                this.was_open = open;
                this.refs = refs;
                cx.notify();
            }),
        ];
        SessionView {
            ws,
            area,
            fix: None,
            menu: false,
            copied: 0,
            busy: false,
            pending: None,
            last: None,
            saved: vec![],
            applying: None,
            near: false,
            refs: 0,
            was_open: false,
            opened: 0,
            list: ScrollHandle::new(),
            count: 0,
            poll: None,
            _subs: subs,
        }
    }

    pub fn is_open(&self) -> bool {
        self.was_open
    }

    /// Whether a note with these words was saved from here: the server answered.
    pub fn saved(&self, text: &str) -> bool {
        self.saved.iter().any(|s| s == text)
    }

    /// An agent answers while the session is open: read it again every 15 seconds.
    fn start_polling(&mut self, cx: &mut Context<Self>) {
        let ws = self.ws.downgrade();
        self.poll = Some(cx.spawn(async move |_, cx| {
            loop {
                cx.background_executor().timer(Duration::from_secs(15)).await;
                if ws.update(cx, |w, cx| w.load_notes(cx)).is_err() {
                    return;
                }
            }
        }));
    }

    /// The session shown: the one the agent reads, else the one this window started.
    fn id(&self, cx: &App) -> Option<String> {
        self.ws
            .read(cx)
            .sessions
            .as_ref()
            .and_then(|s| s.active.clone())
            .or(self.pending.clone())
    }

    /// For a timing run: the suggestion's field written, as typing does.
    pub fn write_fix(&mut self, text: String, cx: &mut Context<Self>) {
        if let Some(f) = &self.fix {
            f.area.update(cx, |a, cx| a.set_text(text, cx));
        }
    }

    /// For a timing run: the first open note's suggested fix applied, as its button does.
    pub fn apply_first(&mut self, cx: &mut Context<Self>) {
        let n = self
            .ws
            .read(cx)
            .notes
            .iter()
            .find(|n| n.resolved.is_none() && n.suggest.is_some())
            .cloned();
        if let Some(n) = n {
            self.apply(n, cx)
        }
    }

    pub fn toggle_menu(&mut self, cx: &mut Context<Self>) {
        self.menu = !self.menu;
        cx.notify()
    }

    pub fn suggest_now(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.suggest(window, cx)
    }

    /// For a timing run: writes a note and sends it, as typing and Enter do.
    pub fn write_and_send(&mut self, text: String, window: &mut Window, cx: &mut Context<Self>) {
        self.area.update(cx, |a, cx| a.set_text(text, cx));
        self.add(window, cx);
    }

    fn add(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        let text = self.area.read(cx).text().trim().to_string();
        let refs = self.ws.read(cx).draft.clone();
        if (text.is_empty() && refs.is_empty()) || self.busy {
            return;
        }
        self.busy = true;
        // Written before the sessions were read, or with none: the note starts one
        let session = self.id(cx).unwrap_or_else(|| {
            let id = session_id();
            self.pending = Some(id.clone());
            id
        });
        let suggest = self.fix.as_ref().and_then(|f| {
            let to = f.area.read(cx).text().to_string();
            (to != f.from).then(|| Suggest { from: f.from.clone(), to })
        });
        let (entry, kind) = {
            let w = self.ws.read(cx);
            (w.route.entry.clone(), w.note_kind.clone())
        };
        let note = Note {
            id: note_id(),
            session,
            entry,
            at: refs.first().cloned().unwrap_or_default(),
            refs: (refs.len() > 1).then(|| refs[1..].to_vec()),
            text: text.clone(),
            created: now_iso(),
            resolved: None,
            reply: None,
            kind,
            suggest,
        };
        let me = cx.entity().downgrade();
        let words = text.clone();
        self.ws.update(cx, |w, cx| {
            w.draft.clear();
            w.note_kind = None;
            put_note(w, note, cx, move |w, r, cx| {
                if let Err(e) = &r {
                    w.toast(format!("The note wasn't saved: {e}"), cx);
                }
                let _ = me.update(cx, |s, cx| {
                    s.busy = false;
                    if r.is_ok() {
                        s.saved.push(words);
                    }
                    cx.notify()
                });
            })
        });
        self.area.update(cx, |a, cx| a.set_text("", cx));
        self.fix = None;
        cx.notify();
    }

    /// Starts a new session, or resumes one: the agent reads that one from now on.
    fn open_session(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        let id = id.unwrap_or_else(session_id);
        self.pending = Some(id.clone());
        self.menu = false;
        self.copied = 0;
        self.ws.update(cx, |w, cx| {
            w.notes.clear();
            if let Some(s) = w.sessions.as_mut() {
                s.active = Some(id.clone());
            }
            w.activate(id, cx);
            cx.notify()
        });
    }

    fn copy_all(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.id(cx) else { return };
        let ws = self.ws.read(cx);
        let open: Vec<&Note> = ws.notes.iter().filter(|n| n.resolved.is_none()).collect();
        let n = open.len();
        cx.write_to_clipboard(ClipboardItem::new_string(as_prompt(&id, &open)));
        self.copied = n;
        cx.notify();
    }

    /// The lines the first chip names, as they read now, in an editor to write the fix in.
    fn suggest(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (lines, entry) = {
            let w = self.ws.read(cx);
            (w.draft.first().cloned(), w.route.entry.clone())
        };
        let Some(a) = lines.filter(|a| a.file.is_some() && a.lines.is_some() && a.doc.is_none()) else {
            return;
        };
        let (file, (x, y)) = (a.file.clone().unwrap_or_default(), a.lines.unwrap_or((1, 1)));
        let key = format!("{file}:{x}-{y}");
        let me = cx.entity().downgrade();
        let handle = window.window_handle();
        self.ws.update(cx, |w, cx| {
            let at = entry.as_deref().map(|e| (e, Side::Head));
            let f2 = file.clone();
            w.read_file(&f2, at, cx, move |w, text, cx| {
                let Some(text) = text else {
                    return w.toast(format!("{file} can't be read here"), cx);
                };
                let from = text
                    .split('\n')
                    .skip(x.saturating_sub(1) as usize)
                    .take((y + 1).saturating_sub(x) as usize)
                    .collect::<Vec<_>>()
                    .join("\n");
                let _ = handle.update(cx, |_, window, cx| {
                    let _ = me.update(cx, |s, cx| {
                        let area = cx.new(|cx| {
                            let mut a = TextArea::new("", false, cx).mono();
                            a.set_text(from.clone(), cx);
                            a
                        });
                        let f = area.focus_handle(cx);
                        window.focus(&f, cx);
                        s.fix = Some(Fix { key, from, area });
                        cx.notify()
                    });
                });
            });
        });
    }

    /// ⇧O: goes to the next open note of the session shown, after the one gone to last, in the order written, and says what it asks.
    pub fn next_note(&mut self, cx: &mut Context<Self>) {
        let notes: Vec<Note> = self.ws.read(cx).notes.iter().filter(|n| n.resolved.is_none()).cloned().collect();
        if notes.is_empty() {
            return self.ws.update(cx, |w, cx| w.toast("No open note in this session", cx));
        }
        let k = (notes.iter().position(|n| Some(&n.id) == self.last.as_ref()).map_or(0, |i| i + 1)) % notes.len();
        let n = notes[k].clone();
        self.last = Some(n.id.clone());
        let words = next_words(k, notes.len(), &n);
        self.ws.update(cx, |w, cx| {
            if let Some(a) = places_of(&n).into_iter().find(|a| goes(a)).cloned() {
                go_to(a, n.entry.clone(), w, cx);
            }
            w.toast(words, cx)
        });
    }
}

/// The session's colours: its violet, blue, their gradient, ink on the surface and its soft fill.
struct Rs {
    a: Hsla,
    b: Hsla,
    ink: Hsla,
    soft: Hsla,
}

fn rs(t: &Theme) -> Rs {
    Rs {
        a: t.session_a,
        b: t.session_b,
        ink: theme::mix(t.session_a, t.fg, 0.6),
        soft: theme::fade(t.session_a, 0.14),
    }
}

fn grad(a: Hsla, b: Hsla) -> gpui::Background {
    linear_gradient(135., linear_color_stop(a, 0.), linear_color_stop(b, 1.))
}

/// A note's kind as a chip in its colour: a dot at rest, filled with a check once picked; on a written note, a quiet tag.
fn kind_chip(id: ElementId, k: &str, on: bool, tag: bool, t: &Theme) -> gpui::Stateful<gpui::Div> {
    let (c, fill) = match k {
        "must-fix" => (t.red, t.red_fill),
        "question" => (t.accent, t.accent_fill),
        "fyi" => (t.teal, t.teal_fill),
        _ => (rs(t).ink, rs(t).ink),
    };
    let base = div()
        .id(id)
        .flex()
        .flex_none()
        .items_center()
        .rounded_full()
        .font_weight(FontWeight::MEDIUM);
    if tag {
        return base
            .h(u(20.))
            .gap(u(4.))
            .px(u(8.))
            .bg(theme::fade(c, 0.12))
            .text_color(c)
            .text_size(u(XS))
            .child(div().size(u(6.)).rounded_full().bg(c))
            .child(kind_word(k));
    }
    base.h(u(28.))
        .gap(u(8.))
        .pl(u(8.))
        .pr(u(12.))
        .border_1()
        .text_size(u(MD))
        .cursor_pointer()
        .when(on, |d| d.bg(fill).border_color(fill).text_color(gpui::white()))
        .when(!on, |d| {
            d.border_color(theme::fade(c, 0.4))
                .bg(theme::mix(c, t.surface, 0.08))
                .text_color(c)
                .hover(|d| d.border_color(theme::fade(c, 0.75)).bg(theme::mix(c, t.surface, 0.14)))
        })
        .child(if on {
            icon("check", 12., gpui::white()).into_any_element()
        } else {
            div().size(u(8.)).rounded_full().bg(c).into_any_element()
        })
        .child(kind_word(k))
}

impl Render for SessionView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let ws = self.ws.read(cx);
        if ws.project.is_none() {
            return div().into_any_element();
        }
        let mention = ws.mention.clone();
        let body = if ws.session_open {
            self.dock(&t, window, cx).into_any_element()
        } else {
            self.fab(&t, window, cx).into_any_element()
        };
        // Nothing here takes the pointer but the session and the menu: the layer passes it through
        div()
            .absolute()
            .inset_0()
            .child(body)
            .children(mention.map(|(at, quote, p)| self.mention_menu(at, quote, p, &t)))
            .into_any_element()
    }
}

/// Offers a place to the review session, as a right-click on anything with a place does in the web app (Mention.tsx): a menu at the
/// pointer that adds it as a chip, adds the words picked there, opens its file at the line, or copies it. Any view calls this.
pub fn mention(ws: &mut Workspace, at: Anchor, quote: Option<String>, position: gpui::Point<gpui::Pixels>, cx: &mut Context<Workspace>) {
    ws.mention = Some((at, quote.map(|q| q.chars().take(20_000).collect()), position));
    cx.notify();
}

impl SessionView {
    fn mention_menu(&self, at: Anchor, quote: Option<String>, p: gpui::Point<gpui::Pixels>, t: &Theme) -> impl IntoElement + use<> {
        let r = rs(t);
        let place = anchor_words(&at);
        let ws = self.ws.clone();
        let item = |id: &'static str, glyph: &'static str, label: String, run: Box<dyn Fn(&mut Workspace, &mut Context<Workspace>)>| {
            let ws = ws.clone();
            div()
                .id(id)
                .flex()
                .items_center()
                .gap(u(8.))
                .h(u(36.))
                .px(u(12.))
                .rounded(u(RADIUS))
                .text_size(u(BASE))
                .text_color(t.fg)
                .cursor_pointer()
                .hover(|d| d.bg(r.soft).text_color(r.ink))
                .on_click(move |_, _, cx| {
                    ws.update(cx, |w, cx| {
                        w.mention = None;
                        run(w, cx);
                        cx.notify()
                    })
                })
                .child(icon(glyph, 14., r.ink))
                .child(label)
        };
        let (a1, a2, a3) = (at.clone(), at.clone(), at.clone());
        let q2 = quote.clone();
        let copy = quote.clone().unwrap_or_else(|| place.clone());
        let ws2 = self.ws.clone();
        gpui::deferred(
            gpui::anchored().position(p).snap_to_window_with_margin(u(8.)).child(
                div()
                    .id("mention")
                    .occlude()
                    .on_mouse_down_out(move |_, _, cx| {
                        ws2.update(cx, |w, cx| {
                            w.mention = None;
                            cx.notify()
                        })
                    })
                    .min_w(u(240.))
                    .max_w(u(320.))
                    .p(u(4.))
                    .flex()
                    .flex_col()
                    .rounded(u(theme::RADIUS_L))
                    .border_1()
                    .border_color(theme::mix(r.a, t.border, 0.35))
                    .bg(t.surface)
                    .shadow(vec![BoxShadow {
                        color: gpui::hsla(0., 0., 0., 0.35),
                        offset: point(px(0.), u(16.)),
                        blur_radius: u(40.),
                        spread_radius: u(-10.),
                        inset: false,
                    }])
                    .font_family(theme::SANS)
                    .child(
                        div()
                            .mb(u(4.))
                            .px(u(12.))
                            .py(u(8.))
                            .border_b_1()
                            .border_color(t.border)
                            .text_color(r.ink)
                            .text_size(u(SM))
                            .font_family(theme::MONO)
                            .truncate()
                            .child(place.clone()),
                    )
                    .child(item(
                        "mention-add",
                        "message",
                        "Add to the review session".into(),
                        Box::new(move |w, cx| w.pin(a1.clone(), cx)),
                    ))
                    .when_some(q2, |d, q| {
                        d.child(item(
                            "mention-words",
                            "sparkles",
                            "Add the selected words".into(),
                            Box::new(move |w, cx| {
                                w.pin(
                                    Anchor {
                                        quote: Some(q.clone()),
                                        ..a2.clone()
                                    },
                                    cx,
                                )
                            }),
                        ))
                    })
                    .when(at.file.is_some(), |d| {
                        let line = at.lines.map(|l| l.0);
                        d.child(item(
                            "mention-open",
                            "external",
                            format!("Open the file{}", line.map(|l| format!(" at line {l}")).unwrap_or_default()),
                            Box::new(move |w, cx| {
                                let entry = w.route.entry.clone();
                                let side = entry.as_ref().map(|_| w.route.side.unwrap_or(Side::Head));
                                w.go(
                                    Route {
                                        view: View::Files,
                                        file: a3.file.clone(),
                                        line,
                                        entry,
                                        side,
                                        ..Default::default()
                                    },
                                    cx,
                                )
                            }),
                        ))
                    })
                    .child(item(
                        "mention-copy",
                        "copy-icon",
                        if quote.is_some() {
                            "Copy the selected words"
                        } else {
                            "Copy where it is"
                        }
                        .into(),
                        Box::new(move |w, cx| {
                            cx.write_to_clipboard(ClipboardItem::new_string(copy.clone()));
                            w.toast("Copied", cx)
                        }),
                    ))
                    .with_spring("mention-in", SpringAnimation::new(SNAP).to(true).from(false), |el, p| {
                        el.opacity(p.0.clamp(0., 1.)).mt(u(-4. * (1. - p.0)))
                    }),
            ),
        )
        .with_priority(3)
    }
}

impl SessionView {
    /// Folded: a round button with how many notes wait.
    fn fab(&self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let r = rs(t);
        let waiting = self.ws.read(cx).notes.iter().filter(|n| n.resolved.is_none()).count();
        let ws = self.ws.clone();
        let ws2 = self.ws.clone();
        let touch = window.use_keyed_state("session-fab-hover", cx, |_, _| false);
        let hover = *touch.read(cx);
        div()
            .id("session-fab")
            .absolute()
            .right(u(18.))
            .bottom(u(18.))
            .size(u(54.))
            .rounded_full()
            .bg(grad(r.a, r.b))
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .shadow(vec![BoxShadow {
                color: theme::fade(r.a, if hover { 0.8 } else { 0.7 }),
                offset: point(px(0.), u(if hover { 14. } else { 10. })),
                blur_radius: u(if hover { 34. } else { 28. }),
                spread_radius: u(-6.),
                inset: false,
            }])
            .tooltip(move |_, cx| {
                let n = ws2.read(cx).notes.iter().filter(|n| n.resolved.is_none()).count();
                ui::tooltip(
                    if n > 0 {
                        format!("Review session: {n} open (N)")
                    } else {
                        "Review session (N)".into()
                    }
                    .into(),
                    cx,
                )
            })
            .on_hover(move |on, _, cx| {
                touch.update(cx, |h, cx| {
                    *h = *on;
                    cx.notify()
                })
            })
            .on_click(move |_, _, cx| {
                ws.update(cx, |w, cx| {
                    w.session_open = true;
                    cx.notify()
                })
            })
            .child(icon("sparkles", 22., gpui::white()))
            .when(waiting > 0, |d| {
                d.child(
                    div()
                        .absolute()
                        .top(u(-3.))
                        .right(u(-3.))
                        .min_w(u(20.))
                        .h(u(20.))
                        .px(u(8.))
                        .rounded_full()
                        .bg(gpui::white())
                        .flex()
                        .items_center()
                        .justify_center()
                        .text_color(gpui::rgb(0x6d28d9))
                        .text_size(u(XS))
                        .font_weight(FontWeight::BOLD)
                        .child(waiting.to_string()),
                )
            })
            .with_spring("session-fab-in", SpringAnimation::new(SPRING).to(true).from(false), move |el, p| {
                el.opacity(p.0.clamp(0., 1.))
                    .mb(u(if hover { 2. } else { 0. }) + u(8. * (1. - p.0)))
            })
    }

    fn dock(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let r = rs(t);
        let ws = self.ws.read(cx);
        let id = self.id(cx);
        let list: Vec<Note> = ws.notes.clone();
        let open_n = list.iter().filter(|n| n.resolved.is_none()).count();
        let sessions = ws.sessions.clone().map(|s| s.sessions).unwrap_or_default();
        let s = sessions.iter().find(|x| Some(&x.id) == id.as_ref()).cloned();
        let refs = ws.draft.clone();
        let kind = ws.note_kind.clone();
        let vw = window.viewport_size();
        let entity = cx.entity();
        let header = {
            let e1 = entity.clone();
            let e2 = entity.clone();
            let ws1 = self.ws.clone();
            div()
                .flex()
                .items_center()
                .gap(u(8.))
                .py(u(8.))
                .pr(u(8.))
                .pl(u(16.))
                .bg(grad(r.a, r.b))
                .text_color(gpui::white())
                .child(icon("message", 15., gpui::white()))
                .child(
                    div()
                        .id("session-title")
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .px(u(8.))
                        .py(u(2.))
                        .rounded(u(RADIUS_S))
                        .cursor_pointer()
                        .hover(|d| d.bg(gpui::hsla(0., 0., 1., 0.14)))
                        .tooltip(|_, cx| ui::tooltip("Your review sessions".into(), cx))
                        .on_click(move |_, _, cx| {
                            e1.update(cx, |s, cx| {
                                s.menu = !s.menu;
                                cx.notify()
                            })
                        })
                        .child(div().text_size(u(BASE)).font_weight(FontWeight::SEMIBOLD).child("Review session"))
                        .child(
                            div()
                                .truncate()
                                .text_size(u(SM))
                                .text_color(gpui::hsla(0., 0., 1., 0.8))
                                .child(format!(
                                    "{} · {open_n} open of {}",
                                    s.as_ref()
                                        .and_then(|s| s.started.clone())
                                        .map_or("new".into(), |x| format!("started {}", ago(&x))),
                                    list.len()
                                )),
                        ),
                )
                .child(head_btn("session-new", "plus", "Start a new session", move |_, _, cx| {
                    e2.update(cx, |s, cx| s.open_session(None, cx))
                }))
                .child(head_btn("session-fold", "minus", "Fold it away (N)", move |_, _, cx| {
                    ws1.update(cx, |w, cx| {
                        w.session_open = false;
                        cx.notify()
                    })
                }))
        };
        let menu = self.menu.then(|| {
            div()
                .id("session-menu")
                .flex()
                .flex_col()
                .gap(px(2.))
                .p(u(8.))
                .max_h(u(220.))
                .overflow_y_scroll()
                .border_b_1()
                .border_color(t.border)
                .bg(t.bg2)
                .children(sessions.iter().enumerate().map(|(i, x)| {
                    let e = entity.clone();
                    let sid = x.id.clone();
                    let on = Some(&x.id) == id.as_ref();
                    div()
                        .id(ElementId::NamedInteger("session-row".into(), i as u64))
                        .flex()
                        .flex_col()
                        .gap(px(1.))
                        .p(u(8.))
                        .rounded(u(RADIUS_S))
                        .text_size(u(MD))
                        .text_color(if on { t.fg } else { t.fg2 })
                        .when(on, |d| d.bg(r.soft))
                        .hover(|d| d.bg(r.soft).text_color(t.fg))
                        .cursor_pointer()
                        .on_click(move |_, _, cx| {
                            let sid = sid.clone();
                            e.update(cx, |s, cx| s.open_session(Some(sid), cx))
                        })
                        .child(div().truncate().child(if x.title.is_empty() {
                            "No notes yet".to_string()
                        } else {
                            x.title.clone()
                        }))
                        .child(div().text_color(t.fg3).child(format!(
                            "{} · {} open of {}",
                            x.started.as_deref().map_or("new".into(), ago),
                            x.open,
                            x.notes
                        )))
                }))
        });
        let notes = div()
            .id("session-list")
            .track_scroll(&self.list)
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .p(u(12.))
            .flex()
            .flex_col()
            .gap(u(12.))
            .when(list.is_empty(), |d| {
                d.child(
                    div()
                        .px(px(2.))
                        .py(u(8.))
                        .text_color(t.fg3)
                        .text_size(u(MD))
                        .line_height(u(MD * 1.55))
                        .child(
                            "Your notes, questions and references for your agent, in the order you write them. Press c on a node or a \
                             change, a note button, a line number in Files, or write below.",
                        ),
                )
            })
            .children(list.iter().map(|n| self.item(n, t, cx).into_any_element()));
        let ask = (self.copied > 0).then(|| {
            let e1 = entity.clone();
            let e2 = entity.clone();
            div()
                .flex()
                .flex_wrap()
                .gap(u(8.))
                .items_center()
                .px(u(12.))
                .py(u(8.))
                .border_t_1()
                .border_color(t.border)
                .bg(r.soft)
                .text_size(u(MD))
                .child(div().w_full().child(format!(
                    "Copied {}. Start a new session, or keep going in this one?",
                    plural_open(self.copied)
                )))
                .child(
                    btn("session-ask-new", Kind::Plain)
                        .small()
                        .child("New session")
                        .click(move |_, _, cx| e1.update(cx, |s, cx| s.open_session(None, cx))),
                )
                .child(
                    btn("session-ask-keep", Kind::Ghost)
                        .small()
                        .child("Keep going")
                        .click(move |_, _, cx| {
                            e2.update(cx, |s, cx| {
                                s.copied = 0;
                                cx.notify()
                            })
                        }),
                )
        });
        let composer = self.composer(&refs, kind.as_deref(), open_n, t, window, cx);
        let (w, h) = ((vw.width - u(32.)).min(u(424.)), (vw.height - u(120.)).min(u(600.)));
        let opened = self.opened;
        div()
            .id("session")
            .absolute()
            .right(u(16.))
            .bottom(u(16.))
            .w(w)
            .h(h)
            .flex()
            .flex_col()
            .border_1()
            .border_color(theme::mix(r.a, t.border, 0.4))
            .rounded(u(RADIUS_XL))
            .bg(t.surface)
            .overflow_hidden()
            .occlude()
            .shadow(vec![BoxShadow {
                color: theme::mix(theme::fade(r.a, 0.45), gpui::hsla(0., 0., 0., 0.5), 0.5),
                offset: point(px(0.), u(24.)),
                blur_radius: u(60.),
                spread_radius: u(-12.),
                inset: false,
            }])
            .font_family(theme::SANS)
            .text_color(t.fg)
            .child(header)
            .children(menu)
            .child(notes)
            .children(ask)
            .child(composer)
            // Out of its button's corner: it grows from the bottom right
            .with_spring(
                ElementId::NamedInteger("session-in".into(), opened),
                SpringAnimation::new(SPRING).to(true).from(false),
                |el, p| {
                    let q = 1. - p.0;
                    el.opacity(p.0.clamp(0., 1.)).mr(u(-12. * q)).mb(u(-12. * q))
                },
            )
    }

    fn composer(
        &mut self,
        refs: &[Anchor],
        kind: Option<&str>,
        open_n: usize,
        t: &Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let r = rs(t);
        let entity = cx.entity();
        let lines = refs
            .first()
            .filter(|a| a.file.is_some() && a.lines.is_some() && a.doc.is_none())
            .cloned();
        let for_key = lines
            .as_ref()
            .map(|a| {
                format!(
                    "{}:{}-{}",
                    a.file.clone().unwrap_or_default(),
                    a.lines.unwrap_or_default().0,
                    a.lines.unwrap_or_default().1
                )
            })
            .unwrap_or_default();
        // A fix for other lines than the first chip's goes
        if self.fix.as_ref().is_some_and(|f| f.key != for_key) {
            self.fix = None;
        }
        self.area.update(cx, |a, _| {
            a.set_placeholder(if refs.is_empty() {
                "A note or a question for your agent"
            } else {
                "Your note on these, or Enter to keep them as references"
            })
        });
        let chips = (!refs.is_empty()).then(|| {
            div()
                .flex()
                .flex_wrap()
                .gap(u(4.))
                .min_w_0()
                .children(refs.iter().enumerate().map(|(i, a)| {
                    let ws = self.ws.clone();
                    let quote = a.quote.is_some() && goes(a);
                    let tip = a.quote.clone().unwrap_or_else(|| anchor_words(a));
                    div()
                        .id(ElementId::NamedInteger("session-chip".into(), i as u64))
                        .flex()
                        .items_center()
                        .gap(u(4.))
                        .max_w_full()
                        .h(u(24.))
                        .pl(u(8.))
                        .pr(u(4.))
                        .rounded_full()
                        .bg(r.soft)
                        .text_color(r.ink)
                        .text_size(u(SM))
                        .tooltip(move |_, cx| ui::tooltip(tip.clone().into(), cx))
                        .child(div().min_w_0().truncate().font_family(theme::MONO).child(anchor_words(a)))
                        .when(quote, |d| d.child(div().opacity(0.7).child("“…”")))
                        .child(
                            div()
                                .id(ElementId::NamedInteger("session-chip-x".into(), i as u64))
                                .size(u(18.))
                                .flex_none()
                                .rounded_full()
                                .flex()
                                .items_center()
                                .justify_center()
                                .cursor_pointer()
                                .hover(|d| d.bg(theme::fade(r.a, 0.22)))
                                .tooltip(|_, cx| ui::tooltip("Take it out".into(), cx))
                                .on_click(move |_, _, cx| {
                                    ws.update(cx, |w, cx| {
                                        if i < w.draft.len() {
                                            w.draft.remove(i);
                                        }
                                        cx.notify()
                                    })
                                })
                                .child(icon("x", 11., r.ink)),
                        )
                }))
        });
        let fix = self.fix.as_ref().map(|f| {
            let e = entity.clone();
            div()
                .flex()
                .flex_col()
                .gap(u(4.))
                .p(u(8.))
                .border_1()
                .border_color(theme::mix(r.a, t.border, 0.35))
                .rounded(u(RADIUS))
                .bg(t.surface)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(u(8.))
                        .text_size(u(SM))
                        .text_color(r.ink)
                        .child(div().flex_1().min_w_0().truncate().child(format!(
                            "Suggest the fix: edit {} as they should read",
                            lines.as_ref().map(anchor_words).unwrap_or_default()
                        )))
                        .child(
                            div()
                                .id("session-fix-x")
                                .size(u(18.))
                                .rounded_full()
                                .flex()
                                .items_center()
                                .justify_center()
                                .cursor_pointer()
                                .hover(|d| d.bg(r.soft))
                                .tooltip(|_, cx| ui::tooltip("Drop the suggestion".into(), cx))
                                .on_click(move |_, _, cx| {
                                    e.update(cx, |s, cx| {
                                        s.fix = None;
                                        cx.notify()
                                    })
                                })
                                .child(icon("x", 11., r.ink)),
                        ),
                )
                .child(
                    div()
                        .id("session-fix-field")
                        .max_h(u(18. * 12.))
                        .overflow_y_scroll()
                        .p(u(8.))
                        .rounded(u(RADIUS_S))
                        .border_1()
                        .border_color(t.border)
                        .text_size(u(SM))
                        .line_height(u(SM * 1.5))
                        .font_family(theme::MONO)
                        .child(f.area.clone()),
                )
        });
        let kinds = div()
            .flex()
            .flex_wrap()
            .gap(u(8.))
            .items_center()
            .children(["must-fix", "question", "fyi"].into_iter().map(|k| {
                let ws = self.ws.clone();
                let on = kind == Some(k);
                kind_chip(ElementId::Name(format!("session-kind-{k}").into()), k, on, false, t)
                    .tooltip(move |_, cx| ui::tooltip(kind_tip(k).into(), cx))
                    .on_click(move |_, _, cx| {
                        ws.update(cx, |w, cx| {
                            w.note_kind = if w.note_kind.as_deref() == Some(k) {
                                None
                            } else {
                                Some(k.to_string())
                            };
                            cx.notify()
                        })
                    })
                    .with_spring(
                        ElementId::Name(format!("session-kind-{k}-on").into()),
                        SpringAnimation::new(SNAP).to(on),
                        |el, p| el.opacity(0.85 + 0.15 * p.0.clamp(0., 1.)),
                    )
            }))
            .when(lines.is_some() && self.fix.is_none(), |d| {
                let e = entity.clone();
                d.child(
                    div()
                        .id("session-suggest")
                        .ml_auto()
                        .flex()
                        .items_center()
                        .h(u(28.))
                        .px(u(12.))
                        .rounded_full()
                        .border_1()
                        .border_dashed()
                        .border_color(theme::fade(r.ink, 0.4))
                        .bg(theme::mix(r.ink, t.surface, 0.08))
                        .text_color(r.ink)
                        .text_size(u(MD))
                        .font_weight(FontWeight::MEDIUM)
                        .cursor_pointer()
                        .hover(|d| d.border_color(theme::fade(r.ink, 0.75)))
                        .tooltip(|_, cx| {
                            ui::tooltip(
                                "Edit those lines as they should read: the note carries the fix, which one press applies".into(),
                                cx,
                            )
                        })
                        .on_click(move |_, window, cx| e.update(cx, |s, cx| s.suggest(window, cx)))
                        .child("Suggest…"),
                )
            });
        // The field: its edge the session's gradient, brighter as the pointer nears and whole while you write
        let focused = self.area.read(cx).is_focused(window);
        let near = self.near;
        let edge = if focused {
            grad(r.a, r.b)
        } else {
            let by = if near { 0.7 } else { 0.45 };
            grad(theme::mix(r.a, t.border, by), theme::mix(r.b, t.border, by))
        };
        let field = div()
            .id("session-field")
            .rounded(u(RADIUS + 1.5))
            .p(px(1.5))
            .bg(edge)
            .shadow(if focused {
                vec![
                    BoxShadow {
                        color: r.soft,
                        offset: point(px(0.), px(0.)),
                        blur_radius: px(0.),
                        spread_radius: u(4.),
                        inset: false,
                    },
                    BoxShadow {
                        color: theme::fade(r.a, 0.6),
                        offset: point(px(0.), u(10.)),
                        blur_radius: u(24.),
                        spread_radius: u(-14.),
                        inset: false,
                    },
                ]
            } else {
                vec![BoxShadow {
                    color: theme::fade(r.a, 0.14),
                    offset: point(px(0.), px(1.)),
                    blur_radius: px(2.),
                    spread_radius: px(0.),
                    inset: false,
                }]
            })
            .on_hover(cx.listener(|s, on: &bool, _, cx| {
                s.near = *on;
                cx.notify()
            }))
            .child(
                div()
                    .id("session-field-in")
                    .min_h(u(72.))
                    .max_h(u(160.))
                    .overflow_y_scroll()
                    .p(u(12.))
                    .rounded(u(RADIUS))
                    .bg(t.surface)
                    .text_size(u(BASE))
                    .line_height(u(20.))
                    .child(self.area.clone()),
            );
        let e = entity.clone();
        let copy = div()
            .id("session-copy")
            .flex()
            .items_center()
            .gap(u(8.))
            .h(u(28.))
            .px(u(12.))
            .rounded(u(RADIUS_S))
            .text_size(u(MD))
            .font_weight(FontWeight::MEDIUM)
            .when(open_n > 0, |d| {
                d.bg(grad(r.a, r.b))
                    .text_color(gpui::white())
                    .shadow(vec![BoxShadow {
                        color: r.a,
                        offset: point(px(0.), u(6.)),
                        blur_radius: u(16.),
                        spread_radius: u(-8.),
                        inset: false,
                    }])
                    .cursor_pointer()
                    .hover(|d| d.opacity(0.92))
                    .active(|d| d.mt(px(1.)))
                    .on_click(move |_, _, cx| e.update(cx, |s, cx| s.copy_all(cx)))
            })
            .when(open_n == 0, |d| {
                d.bg(theme::mix(r.a, t.surface, 0.12)).text_color(r.ink).opacity(0.7)
            })
            .tooltip(|_, cx| ui::tooltip("Copy the open notes as one prompt for your agent".into(), cx))
            .child(icon("copy-icon", 13., if open_n > 0 { gpui::white() } else { r.ink }))
            .child("Copy review notes");
        div()
            .flex()
            .flex_col()
            .gap(u(8.))
            .p(u(12.))
            .border_t_1()
            .border_color(theme::mix(r.a, t.border, 0.24))
            .bg(linear_gradient(
                180.,
                linear_color_stop(theme::mix(r.a, t.bg2, 0.07), 0.),
                linear_color_stop(theme::mix(r.b, t.bg2, 0.05), 1.),
            ))
            .children(chips)
            .children(fix)
            .child(kinds)
            .child(field)
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(u(8.))
                    .text_size(u(SM))
                    .child(
                        div()
                            .flex()
                            .gap(u(4.))
                            .text_color(t.fg3)
                            .child("Your agent reads it with")
                            .child(div().font_family(theme::MONO).child("treefy notes")),
                    )
                    .child(copy),
            )
    }

    fn item(&self, n: &Note, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let r = rs(t);
        let space = theme::prefs(cx).space;
        let places: Vec<Anchor> = places_of(n).into_iter().cloned().collect();
        let resolved = n.resolved.is_some();
        let id = SharedString::from(n.id.clone());
        let head = {
            let mut d = div().flex().items_center().gap(u(8.)).text_size(u(SM)).min_w_0();
            d = if places.is_empty() {
                d.child(div().text_color(t.fg3).child("To your agent"))
            } else {
                d.child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(u(4.))
                        .min_w_0()
                        .children(places.iter().enumerate().map(|(i, a)| {
                            let ws = self.ws.clone();
                            let (a2, entry) = (a.clone(), n.entry.clone());
                            div()
                                .id(ElementId::Name(format!("note-{id}-at-{i}").into()))
                                .px(u(8.))
                                .py(px(1.))
                                .rounded(u(RADIUS_S))
                                .bg(r.soft)
                                .text_color(r.ink)
                                .font_family(theme::MONO)
                                .max_w_full()
                                .truncate()
                                .cursor_pointer()
                                .hover(|d| d.bg(theme::fade(r.a, 0.22)))
                                .tooltip(|_, cx| ui::tooltip("Show it".into(), cx))
                                .on_click(move |_, _, cx| {
                                    let (a, e) = (a2.clone(), entry.clone());
                                    ws.update(cx, |w, cx| go_to(a, e, w, cx))
                                })
                                .child(anchor_words(a))
                        })),
                )
            };
            if let Some(k) = n.kind.as_deref() {
                let tip = kind_tip(k);
                d = d.child(
                    kind_chip(ElementId::Name(format!("note-{id}-kind").into()), k, true, true, t)
                        .tooltip(move |_, cx| ui::tooltip(tip.into(), cx)),
                );
            }
            d = d.child(div().text_color(t.fg3).child(ago(&n.created))).child(div().flex_1());
            if !resolved {
                let ws = self.ws.clone();
                let note = n.clone();
                d = d.child(
                    btn(ElementId::Name(format!("note-{id}-resolve").into()), Kind::Icon)
                        .tip("Mark it resolved yourself (⌘Z takes it back)")
                        .with(|d| d.size(u(28.)))
                        .child(icon("check", 14., t.fg2))
                        .click(move |_, _, cx| {
                            let n = note.clone();
                            ws.update(cx, |w, cx| {
                                let done = Note {
                                    resolved: Some(now_iso()),
                                    ..n.clone()
                                };
                                put_note(w, done, cx, move |w, r, cx| match r {
                                    Ok(_) => w.step("Note resolved", move |w, cx| put_note(w, n, cx, |_, _, _| {})),
                                    Err(e) => w.toast(e, cx),
                                })
                            })
                        }),
                );
            }
            let ws = self.ws.clone();
            let note = n.clone();
            d.child(
                btn(ElementId::Name(format!("note-{id}-delete").into()), Kind::Icon)
                    .tip("Delete (⌘Z brings it back)")
                    .with(|d| d.size(u(28.)))
                    .child(icon("trash", 14., t.fg2))
                    .click(move |_, _, cx| {
                        let n = note.clone();
                        ws.update(cx, |w, cx| {
                            w.delete_note(n.id.clone(), cx);
                            w.step("Note deleted", move |w, cx| put_note(w, n, cx, |_, _, _| {}))
                        })
                    }),
            )
        };
        let quotes = places.iter().filter_map(|a| a.quote.clone()).map(|q| {
            div()
                .p(u(8.))
                .border_l_2()
                .border_color(r.a)
                .rounded(u(RADIUS_XS))
                .bg(theme::mix(r.a, t.bg, 0.07))
                .font_family(theme::MONO)
                .text_size(u(SM))
                .line_height(u(SM * 1.5))
                .text_color(t.fg2)
                .max_h(u(120.))
                .overflow_hidden()
                .children(q.split('\n').map(|l| div().child(l.to_string())).collect::<Vec<_>>())
        });
        let suggest = n.suggest.as_ref().map(|s| {
            let applying = self.applying.as_deref() == Some(&n.id);
            let can = !resolved && n.entry.is_some();
            let e = cx.entity();
            let note = n.clone();
            div()
                .flex()
                .flex_col()
                .gap(u(8.))
                .child(
                    div()
                        .font_family(theme::MONO)
                        .text_size(u(SM))
                        .line_height(u(18.))
                        .children(s.from.split('\n').map(|l| div().px(u(4.)).bg(t.del_bg).child(format!("−{l}"))))
                        .children(s.to.split('\n').map(|l| div().px(u(4.)).bg(t.add_bg).child(format!("+{l}")))),
                )
                .when(can, |d| {
                    d.child(
                        btn(ElementId::Name(format!("note-{id}-apply").into()), Kind::Plain)
                            .small()
                            .disabled(applying)
                            .tip("Write it into the worktree's file, if those lines still read as they did; ⌘Z takes it back")
                            .with(move |d| d.self_start().when(applying, |d| d.opacity(0.55)))
                            .child(icon("check", 13., t.fg))
                            .child("Apply to the worktree")
                            .click(move |_, _, cx| {
                                let n = note.clone();
                                e.update(cx, |s, cx| s.apply(n, cx))
                            }),
                    )
                })
        });
        let reply = n.reply.as_ref().map(|text| {
            div()
                .flex()
                .flex_col()
                .gap(px(2.))
                .border_l_2()
                .border_color(t.green)
                .py(px(2.))
                .pl(u(12.))
                .child(
                    div()
                        .text_size(u(SM))
                        .text_color(t.green)
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(format!(
                            "Agent{}",
                            n.resolved.as_deref().map(|x| format!(" · {}", ago(x))).unwrap_or_default()
                        )),
                )
                .child(prose(text, t, space))
        });
        div()
            .id(ElementId::Name(format!("note-{id}").into()))
            // Its left edge in the session's violet, green once resolved: the edge's colour under a card that leaves 3px of it
            .rounded(u(RADIUS))
            .pl(px(3.))
            .bg(if resolved { t.green } else { r.a })
            .when(resolved, |d| d.opacity(0.72))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(u(4.))
                    .px(u(12.))
                    .py(u(8.))
                    .border_1()
                    .border_l(px(0.))
                    .border_color(t.border)
                    .rounded_r(u(RADIUS))
                    .rounded_l(px(2.))
                    .bg(t.bg)
                    .child(head)
                    .children(quotes)
                    .when(!n.text.is_empty(), |d| d.child(prose(&n.text, t, space)))
                    .children(suggest)
                    .children(reply),
            )
    }

    /// A note's suggested fix, written into its worktree's file, the note resolved; Ctrl or ⌘+Z takes both back.
    fn apply(&mut self, n: Note, cx: &mut Context<Self>) {
        self.applying = Some(n.id.clone());
        cx.notify();
        let me = cx.entity().downgrade();
        self.ws.update(cx, |w, cx| {
            let q = format!("/api/suggestion?{}", of(&w.name));
            let id = n.id.clone();
            w.fetch(
                cx,
                move |s| s.send("POST", &q, Some(&serde_json::json!({ "id": id }))),
                move |w, r, cx| {
                    let _ = me.update(cx, |s, cx| {
                        s.applying = None;
                        cx.notify()
                    });
                    match r {
                        Ok(()) => {
                            let done = Note {
                                resolved: Some(now_iso()),
                                reply: Some("Applied in the worktree from treefy desktop.".into()),
                                ..n.clone()
                            };
                            put_note(w, done, cx, |_, _, _| {});
                            if let Some(e) = &n.entry {
                                w.reread(e, cx);
                            }
                            let file = n.at.file.clone().unwrap_or_default();
                            w.step(format!("Suggestion applied to {file}"), move |w, cx| {
                                let q = format!("/api/suggestion?{}", of(&w.name));
                                let id = n.id.clone();
                                w.fetch(
                                    cx,
                                    move |s| s.send("POST", &q, Some(&serde_json::json!({ "id": id, "undo": true }))),
                                    move |w, r, cx| match r {
                                        Ok(()) => {
                                            if let Some(e) = &n.entry {
                                                w.reread(e, cx);
                                            }
                                            put_note(w, n, cx, |_, _, _| {});
                                        }
                                        Err(e) => w.toast(format!("Not undone: {e}"), cx),
                                    },
                                );
                            });
                        }
                        Err(e) => w.toast(format!("Not applied: {e}"), cx),
                    }
                },
            );
        });
    }
}

/// An icon button on the session's gradient: white, its hover a light veil.
fn head_btn(
    id: &'static str,
    glyph: &'static str,
    tip: &'static str,
    click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    div()
        .id(id)
        .size(u(32.))
        .flex()
        .items_center()
        .justify_center()
        .rounded(u(RADIUS_S))
        .cursor_pointer()
        .hover(|d| d.bg(gpui::hsla(0., 0., 1., 0.16)))
        .active(|d| d.bg(gpui::hsla(0., 0., 1., 0.24)))
        .tooltip(move |_, cx| ui::tooltip(tip.into(), cx))
        .on_click(click)
        .child(icon(glyph, 15., gpui::hsla(0., 0., 1., 0.9)))
}

pub fn ago(iso: &str) -> String {
    let a = ui::ago(iso);
    if a == "just now" || a.contains('-') {
        a
    } else {
        format!("{a} ago")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: &str, at: Anchor) -> Note {
        Note {
            id: id.into(),
            session: "s1".into(),
            entry: Some("branch:wt/send".into()),
            at,
            refs: None,
            text: String::new(),
            created: "2026-11-25T10:00:00.000Z".into(),
            resolved: None,
            reply: None,
            kind: None,
            suggest: None,
        }
    }

    #[test]
    fn says_where_a_note_points() {
        assert_eq!(anchor_words(&Anchor::default()), "The whole change");
        let q = Anchor {
            quote: Some("send  only\nfull batches".into()),
            ..Default::default()
        };
        assert_eq!(anchor_words(&q), "“send only full batches”");
        let long = Anchor {
            quote: Some("x".repeat(50)),
            ..Default::default()
        };
        assert_eq!(anchor_words(&long), format!("“{}…”", "x".repeat(40)));
        let a = Anchor {
            doc: Some("docs/job.md".into()),
            node: Some("send it".into()),
            file: Some("src/job.ts".into()),
            lines: Some((1, 3)),
            ..Default::default()
        };
        assert_eq!(anchor_words(&a), "docs/job.md › send it · src/job.ts:1–3");
        let one = Anchor {
            file: Some("src/job.ts".into()),
            lines: Some((4, 4)),
            ..Default::default()
        };
        assert_eq!(anchor_words(&one), "src/job.ts:4");
        let sym = Anchor {
            file: Some("src/job.ts".into()),
            symbol: Some("send".into()),
            ..Default::default()
        };
        assert_eq!(anchor_words(&sym), "src/job.ts#send");
        let pr = Anchor {
            pr: Some("pr:7".into()),
            ..Default::default()
        };
        assert_eq!(anchor_words(&pr), "PR #7");
        let branch = Anchor {
            pr: Some("branch:wt/send".into()),
            ..Default::default()
        };
        assert_eq!(anchor_words(&branch), "branch wt/send");
    }

    #[test]
    fn copies_the_open_notes_as_one_prompt() {
        let mut a = note(
            "n1",
            Anchor {
                file: Some("src/job.ts".into()),
                lines: Some((1, 3)),
                quote: Some("return batch.length".into()),
                ..Default::default()
            },
        );
        a.text = "Send only full batches.\nAnd log it.".into();
        a.kind = Some("must-fix".into());
        let mut b = note("n2", Anchor::default());
        b.entry = None;
        b.text = "Why?".into();
        b.kind = Some("fyi".into());
        let p = as_prompt("s1", &[&a, &b]);
        assert_eq!(
            p,
            "My review notes from treefy, session s1: 2 open notes. Act on each, in order; when one is done, resolve it with what you did: \
             treefy notes --resolve <id> --reply \"<what you did>\"\n\n\
             1. [n1] (must-fix) on branch:wt/send, at src/job.ts:1–3\n   > return batch.length\n   Send only full batches.\n   And log it.\n\n\
             2. [n2] (FYI)\n   Why?\n"
        );
    }

    #[test]
    fn the_next_open_note_says_what_it_asks() {
        let mut n = note("n1", Anchor::default());
        n.text = "Send only full batches.\nmore".into();
        n.kind = Some("question".into());
        assert_eq!(next_words(0, 2, &n), "Note 1 of 2, a question: Send only full batches.");
        n.text.clear();
        n.kind = None;
        assert_eq!(next_words(1, 2, &n), "Note 2 of 2: The whole change");
    }

    #[test]
    fn makes_ids_as_the_web_app_does() {
        let (n, s) = (note_id(), session_id());
        assert!(n.starts_with('n') && n.len() >= 13 && n.chars().all(|c| c.is_ascii_alphanumeric()));
        assert!(s.starts_with('s') && s.len() >= 9);
        assert_eq!(base36(35), "z");
        assert_eq!(base36(36), "10");
    }

    #[test]
    fn reads_prose_marks() {
        let (text, m) = marks("send **full** batches with `send()`, *now*: [the docs](https://x)");
        assert_eq!(text, "send full batches with send(), now: the docs");
        assert_eq!(m, vec![(5..9, Mark::Bold), (23..29, Mark::Code), (31..34, Mark::Em)]);
        assert_eq!(marks("a * b").0, "a * b");
    }
}

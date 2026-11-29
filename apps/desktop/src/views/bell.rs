//! Told when it's your turn, as the web app's bell (apps/local/app/ui/Prs.tsx#TurnBell): while it's on, the PRs and the review session's
//! notes are read every 20 seconds, and an agent's new commits, a check that starts failing or an answer to a note chime and tell you,
//! in a toast while the window is in front, else in a notification from the system, which opens what it's about. What's news between
//! two reads is the web app's own rule (apps/local/app/lib/prs.ts#turns, #answered), ported with its tests; the chime is its two falling
//! notes (apps/local/app/lib/sound.ts#SOUNDS's turn), made here and played by the system's player. Also the glyphs the web app draws
//! inline (a bell, git's merge, a broom), drawn from their SVG paths.

use crate::store::{Route, View, Workspace};
use crate::theme::{self, SNAP, u};
use crate::types::{Note, Pr, PrGraph};
use crate::ui::{Kind, btn};
use crate::views::inbox;
use gpui::{
    AnimationExt, AnyWindowHandle, App, Bounds, Context, Entity, Hsla, IntoElement, LineCap, LineJoin, ParentElement, PathBuilder,
    PathStyle, Pixels, RenderOnce, SharedString, SpringAnimation, StrokeOptions, Styled, SystemNotification, Task, WeakEntity, Window,
    canvas, div, point, px,
};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Something that's yours to look at now: an agent's branch with new commits, or a PR whose checks started failing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum News {
    Commits,
    Checks,
}

/// What changed between two reads of the PRs that's yours to look at (prs.ts#turns): a branch here with new commits, or new, but not
/// the base nor the one your own checkout is on (`mine`); a PR whose branch is here and whose checks started failing. A branch that
/// became a PR is the same branch.
pub fn turns<'a>(before: &PrGraph, after: &'a PrGraph, mine: Option<&str>) -> Vec<(News, &'a Pr)> {
    let mut out = vec![];
    for p in &after.prs {
        let was = before
            .prs
            .iter()
            .find(|q| q.head == p.head && (q.id == p.id || q.tip.as_deref().is_some_and(|t| !t.is_empty())));
        let tip = p.tip.as_deref().filter(|t| !t.is_empty());
        if tip.is_some() && p.head != after.base && Some(p.head.as_str()) != mine && was.and_then(|w| w.tip.as_deref()) != tip {
            out.push((News::Commits, p));
        }
        let failing = |q: &Pr| q.checks.as_ref().is_some_and(|c| c.state == "fail");
        if p.entry.is_some() && failing(p) && !before.prs.iter().find(|q| q.id == p.id).is_some_and(failing) {
            out.push((News::Checks, p));
        }
    }
    out
}

/// The notes your agent answered since the last read (prs.ts#answered): one that gained a reply, or was resolved.
pub fn answered<'a>(before: &[Note], after: &'a [Note]) -> Vec<&'a Note> {
    let some = |x: &Option<String>| x.as_deref().is_some_and(|s| !s.is_empty());
    after
        .iter()
        .filter(|n| (some(&n.reply) || some(&n.resolved)) && before.iter().any(|b| b.id == n.id && !some(&b.reply) && !some(&b.resolved)))
        .collect()
}

// The chime (sound.ts)

/// A struck glass's partials, as [multiple of the note, loudness, how long it rings]: glass rings long and inharmonic.
const GLASS: [(f32, f32, f32); 3] = [(1., 1., 1.), (2.756, 0.16, 0.42), (5.404, 0.05, 0.22)];
/// Your turn: a doorbell's two notes, falling, in Hz; the gap between them and how long each rings, in seconds.
const TURN: ([f32; 2], f32, f32) = ([1318.51, 1046.5], 0.16, 1.4);
const RATE: u32 = 44_100;

/// The turn chime as a WAV file, made as the web app's Web Audio graph makes it: each note's partials, sine waves that rise in 6 ms
/// and die away exponentially, the second note softer; all at the volume set, a fifth of full scale at the loudest.
pub fn turn_wav(volume: f32) -> Vec<u8> {
    let (notes, gap, dur) = TURN;
    let t0 = 0.02;
    let end = t0 + gap * (notes.len() - 1) as f32 + dur + 0.05;
    let n = (end * RATE as f32) as usize;
    let mut out = vec![0f32; n];
    let master = volume.clamp(0., 1.) * 0.22;
    for (i, f) in notes.iter().enumerate() {
        let g = if i > 0 { 0.55 } else { 0.7 };
        let at = t0 + i as f32 * gap;
        for (mult, amp, len) in GLASS {
            let peak = g * amp;
            let fall = dur * len;
            let (start, stop) = ((at * RATE as f32) as usize, (((at + fall + 0.05) * RATE as f32) as usize).min(n));
            for (k, s) in out.iter_mut().enumerate().take(stop).skip(start) {
                let t = k as f32 / RATE as f32 - at;
                // exponentialRampToValueAtTime: 0.0001 to the peak in 6 ms, then down to 0.0001 at the end of its ring
                let e = if t < 0.006 {
                    1e-4 * (peak / 1e-4).powf(t / 0.006)
                } else if t < fall {
                    peak * (1e-4 / peak).powf((t - 0.006) / (fall - 0.006))
                } else {
                    1e-4
                };
                *s += e * (std::f32::consts::TAU * f * mult * t).sin();
            }
        }
    }
    let mut wav = Vec::with_capacity(44 + n * 2);
    let data = (n * 2) as u32;
    for (tag, v) in [(b"RIFF", 36 + data), (b"WAVE", 0)] {
        wav.extend_from_slice(tag);
        if tag == b"RIFF" {
            wav.extend_from_slice(&v.to_le_bytes());
        }
    }
    wav.extend_from_slice(b"fmt ");
    for v in [16u32, 1 | (1 << 16), RATE, RATE * 2, 2 | (16 << 16)] {
        wav.extend_from_slice(&v.to_le_bytes());
    }
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data.to_le_bytes());
    for s in out {
        wav.extend_from_slice(&(((s * master).clamp(-1., 1.) * 32767.) as i16).to_le_bytes());
    }
    wav
}

/// Plays the turn chime through the system's player, off the main thread; anything that fails stays quiet.
pub fn chime(volume: f32) {
    std::thread::spawn(move || {
        let file = std::env::temp_dir().join(format!("treefy-turn-{}.wav", (volume.clamp(0., 1.) * 100.) as u32));
        if !file.exists() && std::fs::write(&file, turn_wav(volume)).is_err() {
            return;
        }
        let players: &[&[&str]] = if cfg!(target_os = "macos") {
            &[&["afplay"]]
        } else if cfg!(windows) {
            &[&[
                "powershell",
                "-NoProfile",
                "-Command",
                "(New-Object Media.SoundPlayer $args[0]).PlaySync()",
            ]]
        } else {
            &[&["pw-play"], &["paplay"], &["aplay", "-q"]]
        };
        for p in players {
            let ran = std::process::Command::new(p[0])
                .args(&p[1..])
                .arg(&file)
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
            if ran.is_ok_and(|s| s.success()) {
                return;
            }
        }
    });
}

// The glyphs the web app draws inline (Prs.tsx#MergeIcon, #Broom, the bell)

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Glyph {
    Bell,
    Merge,
    Broom,
}

impl Glyph {
    /// Its SVG paths and circles, on a 24-unit box, stroked 1.6 wide with round ends.
    fn parts(self) -> (&'static [&'static str], &'static [(f32, f32, f32)]) {
        match self {
            Glyph::Bell => (&["M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z", "M10 20.5a2 2 0 0 0 4 0"], &[]),
            Glyph::Merge => (
                &["M6 7.2v9.6M6 7.5c0 3 3 4.5 9.8 4.5"],
                &[(6., 5., 2.2), (6., 19., 2.2), (18., 12., 2.2)],
            ),
            Glyph::Broom => (&["M14.5 3.5 10 11M7 11h7l1.5 9.5h-10zM9.5 15v5.5M12.5 15v5.5"], &[]),
        }
    }
}

/// An SVG path's numbers, in order.
fn numbers(d: &str) -> Vec<(char, Vec<f32>)> {
    let mut out: Vec<(char, Vec<f32>)> = vec![];
    let mut num = String::new();
    let flush = |num: &mut String, out: &mut Vec<(char, Vec<f32>)>| {
        if let (Ok(v), Some(last)) = (num.parse::<f32>(), out.last_mut()) {
            last.1.push(v);
        }
        num.clear();
    };
    for c in d.chars() {
        match c {
            'a'..='z' | 'A'..='Z' if c != 'e' => {
                flush(&mut num, &mut out);
                out.push((c, vec![]));
            }
            '-' if !num.is_empty() && !num.ends_with('e') => {
                flush(&mut num, &mut out);
                num.push(c);
            }
            '.' if num.contains('.') => {
                flush(&mut num, &mut out);
                num.push(c);
            }
            ' ' | ',' => flush(&mut num, &mut out),
            _ => num.push(c),
        }
    }
    flush(&mut num, &mut out);
    out
}

/// Feeds an SVG path's commands (M, L, H, V, C, A, Z, absolute or relative) into a path builder, in the path's own units.
fn trace(d: &str, b: &mut PathBuilder) {
    let p = |x: f32, y: f32| point(px(x), px(y));
    let (mut at, mut start) = ((0f32, 0f32), (0f32, 0f32));
    for (cmd, v) in numbers(d) {
        let rel = cmd.is_ascii_lowercase();
        let base = |at: (f32, f32)| if rel { at } else { (0., 0.) };
        match cmd.to_ascii_uppercase() {
            'M' | 'L' => {
                for (k, xy) in v.chunks_exact(2).enumerate() {
                    let o = base(at);
                    at = (o.0 + xy[0], o.1 + xy[1]);
                    if cmd.eq_ignore_ascii_case(&'m') && k == 0 {
                        b.move_to(p(at.0, at.1));
                        start = at;
                    } else {
                        b.line_to(p(at.0, at.1));
                    }
                }
            }
            'H' => {
                for x in &v {
                    at.0 = if rel { at.0 + x } else { *x };
                    b.line_to(p(at.0, at.1));
                }
            }
            'V' => {
                for y in &v {
                    at.1 = if rel { at.1 + y } else { *y };
                    b.line_to(p(at.0, at.1));
                }
            }
            'C' => {
                for c in v.chunks_exact(6) {
                    let o = base(at);
                    let (a, bb, to) = ((o.0 + c[0], o.1 + c[1]), (o.0 + c[2], o.1 + c[3]), (o.0 + c[4], o.1 + c[5]));
                    b.cubic_bezier_to(p(to.0, to.1), p(a.0, a.1), p(bb.0, bb.1));
                    at = to;
                }
            }
            'A' => {
                for c in v.chunks_exact(7) {
                    let o = base(at);
                    at = (o.0 + c[5], o.1 + c[6]);
                    b.arc_to(p(c[0], c[1]), px(c[2]), c[3] != 0., c[4] != 0., p(at.0, at.1));
                }
            }
            'Z' => {
                b.close();
                at = start;
            }
            _ => {}
        }
    }
}

/// A glyph in one colour, `size` square, turned `deg` degrees about a point (in its 24-unit box): drawn on a canvas, as the web app's
/// inline SVGs are.
pub fn glyph_turned(g: Glyph, size: f32, color: Hsla, deg: f32, pivot: (f32, f32)) -> impl IntoElement {
    canvas(
        |_, _, _| {},
        move |bounds: Bounds<Pixels>, _, window, _| {
            let s = bounds.size.width.as_f32() / 24.;
            let (paths, circles) = g.parts();
            let mut b = PathBuilder::stroke(px(1.6 * s)).with_style(PathStyle::Stroke(StrokeOptions {
                line_width: 1.6 * s,
                line_cap: LineCap::Round,
                line_join: LineJoin::Round,
                miter_limit: 4.,
            }));
            for d in paths {
                trace(d, &mut b);
            }
            for (cx, cy, r) in circles {
                b.move_to(point(px(cx + r), px(*cy)));
                b.arc_to(point(px(*r), px(*r)), px(0.), false, true, point(px(cx - r), px(*cy)));
                b.arc_to(point(px(*r), px(*r)), px(0.), false, true, point(px(cx + r), px(*cy)));
                b.close();
            }
            if deg != 0. {
                b.translate(point(px(-pivot.0), px(-pivot.1)));
                b.rotate(deg.rem_euclid(360.));
                b.translate(point(px(pivot.0), px(pivot.1)));
            }
            b.scale(s);
            b.translate(bounds.origin);
            if let Ok(path) = b.build() {
                window.paint_path(path, color);
            }
        },
    )
    .size(u(size))
    .flex_none()
}

/// A glyph in one colour, `size` square.
pub fn glyph(g: Glyph, size: f32, color: Hsla) -> impl IntoElement {
    glyph_turned(g, size, color, 0., (12., 12.))
}

/// The web app's ease-smooth-out, cubic-bezier(0.22, 1, 0.36, 1), at t.
pub fn smooth_out(t: f32) -> f32 {
    // Its ends exactly, so what has finished moving reads as finished
    if t <= 0. {
        return 0.;
    }
    if t >= 1. {
        return 1.;
    }
    let (x1, y1, x2, y2) = (0.22f32, 1f32, 0.36f32, 1f32);
    let bez = |a: f32, b: f32, s: f32| 3. * a * s * (1. - s).powi(2) + 3. * b * s * s * (1. - s) + s.powi(3);
    // x(s) = t, by bisection: x rises with s
    let (mut lo, mut hi) = (0f32, 1f32);
    for _ in 0..24 {
        let mid = (lo + hi) / 2.;
        if bez(x1, x2, mid) < t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    bez(y1, y2, (lo + hi) / 2.)
}

/// How far the bell swings `t` seconds after it rang (styles.css's pr-ring: 0.9 s, each step eased out), in degrees.
pub fn swing(t: f32) -> f32 {
    const KEYS: [(f32, f32); 7] = [(0., 0.), (0.15, 16.), (0.3, -14.), (0.45, 10.), (0.6, -6.), (0.75, 3.), (1., 0.)];
    let x = (t / 0.9).clamp(0., 1.);
    let k = KEYS.windows(2).find(|w| x <= w[1].0).unwrap_or(&KEYS[5..7]);
    let (a, b) = (k[0], k[1]);
    a.1 + (b.1 - a.1) * smooth_out((x - a.0) / (b.0 - a.0))
}

// The bell

/// What pressing a notification opens.
#[derive(Clone, Debug)]
enum Open {
    Route(Route),
    Session,
}

/// Each notification shown, by its tag: its window and what pressing it opens.
#[derive(Default)]
struct Told(HashMap<SharedString, (WeakEntity<Workspace>, AnyWindowHandle, Open)>, bool);
impl gpui::Global for Told {}

fn open(ws: &Entity<Workspace>, o: &Open, cx: &mut App) {
    ws.update(cx, |w, cx| match o {
        Open::Route(r) => w.go(r.clone(), cx),
        Open::Session => {
            w.session_open = true;
            cx.notify();
        }
    });
}

/// A PR of a stack opened: its review when its branch is here, else its card in the PR atlas (Prs.tsx#openPr).
fn open_pr(p: &Pr) -> Route {
    match &p.entry {
        Some(e) => Route {
            view: View::Review,
            entry: Some(e.clone()),
            ..Default::default()
        },
        None => Route {
            view: View::Prs,
            pr: Some(p.id.clone()),
            ..Default::default()
        },
    }
}

pub struct Bell {
    ws: Entity<Workspace>,
    /// The project the reads below are of, and the last read of its PRs and notes
    at: String,
    prs: Option<Arc<PrGraph>>,
    notes: Option<Vec<Note>>,
    /// How many times it told you, and when it last rang: it swings each time
    rang: u32,
    rung: Option<Instant>,
    tick: Option<Task<()>>,
}

impl Bell {
    fn new(ws: Entity<Workspace>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe_in(&ws, window, |this: &mut Bell, ws, window, cx| this.read(&ws, window, cx))
            .detach();
        let mut b = Bell {
            ws,
            at: String::new(),
            prs: None,
            notes: None,
            rang: 0,
            rung: None,
            tick: None,
        };
        if inbox::kept(cx).turns {
            b.start(cx);
        }
        b
    }

    /// Reads the PRs and the notes now and every 20 seconds, while it's on.
    fn start(&mut self, cx: &mut Context<Self>) {
        self.tick = Some(cx.spawn(async move |this, cx| {
            loop {
                let read = this.update(cx, |b, cx| {
                    b.ws.update(cx, |w, cx| {
                        w.load_prs(false, cx);
                        w.load_notes(cx);
                    })
                });
                if read.is_err() {
                    return;
                }
                cx.background_executor().timer(Duration::from_secs(20)).await;
            }
        }));
    }

    /// Each read against the one before, per project: what's news is told while it's on.
    fn read(&mut self, ws: &Entity<Workspace>, window: &mut Window, cx: &mut Context<Self>) {
        let (name, prs, notes, mine) = {
            let w = ws.read(cx);
            let mine = w.project.as_ref().and_then(|p| p.head.branch.clone());
            (w.name.clone(), w.prs.clone(), w.notes.clone(), mine)
        };
        if name != self.at {
            self.at = name;
            self.prs = prs;
            self.notes = None;
            return;
        }
        let on = inbox::kept(cx).turns;
        let mut news: Vec<(String, String, Open)> = vec![];
        if let Some(g) = prs.filter(|g| !self.prs.as_ref().is_some_and(|p| Arc::ptr_eq(p, g))) {
            if let Some(was) = self.prs.as_ref().filter(|_| on) {
                for (kind, p) in turns(was, &g, mine.as_deref()) {
                    let what = match p.number {
                        Some(n) => format!("#{n} {}", p.title),
                        None => p.title.clone(),
                    };
                    news.push(match kind {
                        News::Commits => (format!("New commits on {}", p.head), what, Open::Route(open_pr(p))),
                        News::Checks => {
                            let failing: Vec<&str> = p.checks.iter().flat_map(|c| &c.failing).map(|f| f.name.as_str()).collect();
                            (
                                format!("Checks failing on {}", p.number.map_or(p.head.clone(), |n| format!("#{n}"))),
                                if failing.is_empty() { what } else { failing.join(", ") },
                                Open::Route(Route {
                                    view: View::Prs,
                                    pr: Some(p.id.clone()),
                                    ..Default::default()
                                }),
                            )
                        }
                    });
                }
            }
            self.prs = Some(g);
        }
        if self.notes.as_ref() != Some(&notes) {
            if let Some(was) = self.notes.as_ref().filter(|_| on) {
                for n in answered(was, &notes) {
                    let say = n.reply.as_deref().filter(|r| !r.is_empty()).unwrap_or(&n.text);
                    let line: String = say.lines().next().unwrap_or("").chars().take(140).collect();
                    news.push(("Your agent answered a note".into(), line, Open::Session));
                }
            }
            self.notes = Some(notes);
        }
        self.tell(news, window, cx);
    }

    /// Tells you, at once for all that's new: a chime, and a notification when you're away from the window, else a toast.
    fn tell(&mut self, news: Vec<(String, String, Open)>, window: &mut Window, cx: &mut Context<Self>) {
        if news.is_empty() {
            return;
        }
        let p = theme::prefs(cx);
        if p.sound {
            chime(p.volume);
        }
        self.rang += 1;
        self.rung = Some(Instant::now());
        cx.notify();
        let away = !window.is_window_active();
        if away && !cx.default_global::<Told>().1 {
            cx.default_global::<Told>().1 = true;
            cx.on_system_notification_response(|r, cx| {
                let Some((ws, win, o)) = cx.default_global::<Told>().0.get(&r.tag).cloned() else {
                    return;
                };
                let _ = win.update(cx, |_, window, _| window.activate_window());
                if let Some(ws) = ws.upgrade() {
                    open(&ws, &o, cx);
                }
            });
        }
        for (title, body, o) in news {
            if away {
                let tag: SharedString = format!("{title}\n{body}").into();
                let (weak, handle) = (self.ws.downgrade(), window.window_handle());
                cx.default_global::<Told>().0.insert(tag.clone(), (weak, handle, o));
                cx.show_system_notification(SystemNotification {
                    tag,
                    title: title.into(),
                    body: body.into(),
                    actions: vec![],
                });
            } else {
                self.ws.update(cx, |w, cx| w.toast(format!("{title}: {body}"), cx));
            }
        }
    }

    /// Turns it on or off. On: what's news counts from the next read on; the chime you'll hear plays once.
    fn flip(&mut self, cx: &mut Context<Self>) {
        let on = !inbox::kept(cx).turns;
        inbox::keep(cx, |k| k.turns = on);
        if !on {
            self.tick = None;
            self.ws.update(cx, |w, cx| w.toast("I won't tell you when it's your turn", cx));
            return cx.notify();
        }
        self.prs = None;
        let p = theme::prefs(cx);
        if p.sound {
            chime(p.volume);
        }
        self.ws.update(cx, |w, cx| w.toast("I'll tell you when it's your turn", cx));
        self.start(cx);
        cx.notify();
    }
}

/// The bell in the top bar, beside the box's field: pressed like a key while it's on, its dot popping on; it swings when it tells you.
#[derive(IntoElement)]
pub struct TurnBell(pub Entity<Workspace>);

impl RenderOnce for TurnBell {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = theme::current(window, cx);
        let ws = self.0;
        let bell = window.use_keyed_state("turn-bell", cx, move |window, cx| Bell::new(ws, window, cx));
        let on = inbox::kept(cx).turns;
        let (rang, rung) = {
            let b = bell.read(cx);
            (b.rang, b.rung)
        };
        // The swing, driven by hand: it holds still with less motion
        let since = rung.map(|r| r.elapsed().as_secs_f32()).filter(|s| *s < 0.9 && !cx.reduce_motion());
        if since.is_some() {
            window.request_animation_frame();
        }
        let deg = since.map_or(0., swing);
        let tip = if on {
            "Telling you when it's your turn: an agent's new commits, a failing check, an answer to a note. Press to stop."
        } else {
            "Tell me when it's my turn: an agent's new commits, a failing check, an answer to a note"
        };
        let b2 = bell.clone();
        btn("turn-bell", Kind::Icon)
            .on(on)
            .tip(tip)
            .child(glyph_turned(Glyph::Bell, 16., if on { t.fg } else { t.fg2 }, deg, (12., 3.6)))
            .child(
                div()
                    .absolute()
                    .top(u(5.))
                    .right(u(5.))
                    .size(u(10.))
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(div().rounded_full().bg(t.accent_fill).border(u(2.)).border_color(t.bg).with_spring(
                        ("turn-bell-dot", rang as usize),
                        SpringAnimation::new(SNAP).to(if on { 1. } else { 0. }).from(0.),
                        |el, p| el.size(u(10. * p.max(0.))).opacity(p.clamp(0., 1.)),
                    )),
            )
            .click(move |_, _, cx| b2.update(cx, |b, cx| b.flip(cx)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn pr(id: &str, more: Value) -> Pr {
        let mut base = json!({ "id": id, "title": id, "state": "open", "base": "main", "head": id, "created": "2026-11-20T10:00:00Z",
            "additions": 1, "deletions": 0, "files": [], "mentions": [], "entry": format!("branch:{id}") });
        for (k, v) in more.as_object().cloned().unwrap_or_default() {
            if v.is_null() {
                base.as_object_mut().unwrap().remove(&k);
            } else {
                base[k] = v;
            }
        }
        serde_json::from_value(base).unwrap()
    }
    fn g(prs: Vec<Pr>) -> PrGraph {
        PrGraph {
            base: "main".into(),
            source: "github".into(),
            prs,
            method: None,
        }
    }
    fn what(before: &PrGraph, after: &PrGraph, mine: Option<&str>) -> Vec<(News, String)> {
        turns(before, after, mine).into_iter().map(|(k, p)| (k, p.id.clone())).collect()
    }

    #[test]
    fn an_agents_branch_with_new_commits_a_new_branch_among_them_not_the_bases_nor_the_one_your_checkout_is_on() {
        let before = g(vec![
            pr("a", json!({ "tip": "1" })),
            pr("mine", json!({ "tip": "1" })),
            pr("main", json!({ "tip": "1" })),
            pr("pr:7", json!({ "head": "b", "tip": "1", "entry": "branch:b" })),
        ]);
        let after = g(vec![
            pr("a", json!({ "tip": "2" })),
            pr("mine", json!({ "tip": "2" })),
            pr("main", json!({ "tip": "2" })),
            pr("pr:7", json!({ "head": "b", "tip": "1", "entry": "branch:b" })),
            pr("c", json!({ "tip": "1" })),
        ]);
        assert_eq!(
            what(&before, &after, Some("mine")),
            [(News::Commits, "a".to_string()), (News::Commits, "c".to_string())]
        );
    }

    #[test]
    fn a_branch_that_became_a_pr_keeps_its_commits_as_they_were_no_news() {
        let before = g(vec![pr("branch:x", json!({ "head": "x", "tip": "1" }))]);
        let after = g(vec![pr("pr:9", json!({ "head": "x", "tip": "1", "entry": "branch:x" }))]);
        assert_eq!(what(&before, &after, None), []);
    }

    #[test]
    fn a_check_that_starts_failing_on_a_pr_whose_branch_is_here_not_one_failing_already_nor_one_not_here() {
        let fail = json!({ "state": "fail", "pass": 0, "fail": 1, "pending": 0, "failing": [{ "name": "lint" }] });
        let pass = json!({ "state": "pass", "pass": 1, "fail": 0, "pending": 0, "failing": [] });
        let before = g(vec![
            pr("pr:1", json!({ "head": "a", "tip": "1", "checks": pass })),
            pr("pr:2", json!({ "head": "b", "tip": "1", "checks": fail })),
            pr("pr:3", json!({ "head": "c", "entry": null, "checks": pass })),
        ]);
        let after = g(vec![
            pr("pr:1", json!({ "head": "a", "tip": "1", "checks": fail })),
            pr("pr:2", json!({ "head": "b", "tip": "1", "checks": fail })),
            pr("pr:3", json!({ "head": "c", "entry": null, "checks": fail })),
        ]);
        assert_eq!(what(&before, &after, None), [(News::Checks, "pr:1".to_string())]);
    }

    #[test]
    fn a_note_that_gained_a_reply_or_was_resolved_not_one_answered_already_nor_a_new_one() {
        let note = |id: &str, more: Value| -> Note {
            let mut base = json!({ "id": id, "session": "s1", "at": {}, "text": "Why?", "created": "2026-11-28T10:00:00Z" });
            for (k, v) in more.as_object().cloned().unwrap_or_default() {
                base[k] = v;
            }
            serde_json::from_value(base).unwrap()
        };
        let done = "2026-11-28T11:00:00Z";
        let before = [
            note("a", json!({})),
            note("b", json!({})),
            note("c", json!({ "reply": "Done.", "resolved": done })),
            note("d", json!({})),
        ];
        let after = [
            note("a", json!({ "reply": "Because.", "resolved": done })),
            note("b", json!({ "resolved": done })),
            note("c", json!({ "reply": "Done.", "resolved": done })),
            note("d", json!({})),
            note("e", json!({ "reply": "Hi" })),
        ];
        let ids: Vec<&str> = answered(&before, &after).iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, ["a", "b"]);
    }

    #[test]
    fn the_turn_chime_is_two_falling_notes_heard_and_never_clipping() {
        let wav = turn_wav(1.);
        assert_eq!(&wav[..4], b"RIFF");
        let samples: Vec<i16> = wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
        // 20 ms of lead, the second note 160 ms on, each ringing 1.4 s
        assert!((samples.len() as f32 / RATE as f32 - 1.63).abs() < 0.01);
        let peak = samples.iter().map(|s| s.unsigned_abs()).max().unwrap();
        assert!(peak > 3000 && peak < 32767, "{peak}");
        assert!(turn_wav(0.).len() == wav.len() && turn_wav(0.)[44..].iter().all(|b| *b == 0));
    }

    #[test]
    fn reads_svg_paths_as_the_browser_does() {
        assert_eq!(
            numbers("M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z"),
            [
                ('M', vec![6., 16.5]),
                ('V', vec![11.]),
                ('a', vec![6., 6., 0., 1., 1., 12., 0.]),
                ('v', vec![5.5]),
                ('l', vec![1.5, 2.]),
                ('h', vec![-15.]),
                ('z', vec![]),
            ]
        );
        assert_eq!(
            numbers("M6 7.2v9.6M.5-1.5.5"),
            [('M', vec![6., 7.2]), ('v', vec![9.6]), ('M', vec![0.5, -1.5, 0.5])]
        );
    }

    #[test]
    fn the_bell_swings_as_pr_ring_does_and_comes_to_rest() {
        assert!(swing(0.).abs() < 1e-3);
        assert!((swing(0.135) - 16.).abs() < 0.01);
        assert!((swing(0.27) + 14.).abs() < 0.01);
        assert!(swing(0.9).abs() < 1e-3);
        assert!((smooth_out(0.5) - 0.92).abs() < 0.05);
    }
}

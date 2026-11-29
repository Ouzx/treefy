//! Where the work stands, as the web app's (apps/local/app/ui/Lanes.tsx#LaneGraph): `git log --graph` turned on its side, the base's
//! newest commits on top and a lane under it for each branch ahead of it, or with uncommitted changes in its worktree, leaving the base
//! where they part, or the tip of the branch it was built on. Each tip in its inbox section's colour, the section beside its name with
//! why; a dashed ring that turns stands for uncommitted changes, the base's own checkout's too. The lane under the pointer lights and the
//! rest dim; its review is read ahead once the pointer rests there, and it opens pressed. Lines draw in, commits pop on after them, all
//! by hand on a canvas, still with less motion.

use crate::store::{Route, View, Workspace};
use crate::theme::{self, MD, RADIUS_L, SM, Theme, XS, u};
use crate::types::{Lane, Lanes};
use crate::ui;
use crate::views::inbox::{self, Section, Sorted};
use gpui::{
    AnimationExt, AnyElement, App, BorderStyle, Bounds, Context, ElementId, Entity, FontWeight, Hsla, InteractiveElement, IntoElement,
    LineCap, LineJoin, ParentElement, PathBuilder, PathStyle, Pixels, Render, SharedString, SpringAnimation, StatefulInteractiveElement,
    StrokeOptions, Styled, Task, Window, canvas, div, point, prelude::FluentBuilder, px, quad, size,
};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::time::{Duration, Instant};

/// A row's height, the room between two commits, the edge's, the most commits a lane draws, and a lane's bend.
const ROW: f32 = 44.;
const STEP: f32 = 18.;
const PAD: f32 = 16.;
const MOST: usize = 8;
const R: f32 = 8.;
/// The labels' column, the graph beside it.
const LABEL: f32 = 270.;

/// A lane's place on the graph: its row, where it leaves (the base, or the tip of the branch it was built on), and its commits' x.
#[derive(Clone, Debug, PartialEq)]
pub struct Pos {
    pub row: usize,
    pub x0: f32,
    pub y0: f32,
    pub xs: Vec<f32>,
}

/// The graph laid out: the lanes drawn, in order, each with the one it was built on (when that's drawn) and its place; how many of the
/// base's commits show, whether a lane left it further back, and the graph's size.
#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    pub order: Vec<usize>,
    pub parent: Vec<Option<String>>,
    pub pos: Vec<Pos>,
    pub span: usize,
    pub older: bool,
    pub left: f32,
    pub width: f32,
    pub height: f32,
}

impl Layout {
    /// A base commit's x, the newest at 0 on the right.
    pub fn bx(&self, i: usize) -> f32 {
        self.left + (self.span as f32 - 1. - i as f32) * STEP
    }
}

fn dirty_of(l: &Lane, dirty: &HashSet<String>) -> bool {
    l.worktree.as_ref().is_some_and(|w| dirty.contains(w))
}

/// Lanes.tsx's layout: each lane after the one it was built on, the newest first; the base's commits back to the oldest place a lane
/// leaves it, a break at its left when one leaves it further back; each lane's commits a step apart, eight at most.
pub fn layout(data: &Lanes, dirty: &HashSet<String>, wip: bool) -> Layout {
    let shown: Vec<usize> = (0..data.lanes.len())
        .filter(|&i| data.lanes[i].ahead > 0 || dirty_of(&data.lanes[i], dirty))
        .collect();
    let names: HashSet<&str> = shown.iter().map(|&i| data.lanes[i].name.as_str()).collect();
    let parent = |i: usize| data.lanes[i].on.as_deref().filter(|on| names.contains(on));
    let mut order: Vec<usize> = vec![];
    fn walk<'a>(on: Option<&str>, shown: &[usize], data: &'a Lanes, parent: &dyn Fn(usize) -> Option<&'a str>, order: &mut Vec<usize>) {
        let mut kids: Vec<usize> = shown.iter().copied().filter(|&i| parent(i) == on).collect();
        kids.sort_by_key(|&i| std::cmp::Reverse(inbox::ms(&data.lanes[i].tip.date).unwrap_or(i64::MIN)));
        for i in kids {
            if !order.contains(&i) {
                order.push(i);
                walk(Some(&data.lanes[i].name), shown, data, parent, order);
            }
        }
    }
    walk(None, &shown, data, &parent, &mut order);
    let roots: Vec<usize> = order.iter().copied().filter(|&i| parent(i).is_none()).collect();
    let older = roots.iter().any(|&i| data.lanes[i].at < 0);
    let reach = roots.iter().map(|&i| data.lanes[i].at).max().unwrap_or(0).max(0) as usize + 1;
    let span = data.commits.len().min(if older { data.commits.len() } else { reach }).max(1);
    let left = PAD + if older { STEP * 1.5 } else { 0. };
    let mut l = Layout {
        order: order.clone(),
        parent: order.iter().map(|&i| parent(i).map(str::to_string)).collect(),
        pos: vec![],
        span,
        older,
        left,
        width: 0.,
        height: (order.len() + 1) as f32 * ROW,
    };
    for (k, &i) in order.iter().enumerate() {
        let x = &data.lanes[i];
        let up = parent(i)
            .and_then(|p| order.iter().position(|&j| data.lanes[j].name == p))
            .map(|j| l.pos[j].clone());
        let x0 = match &up {
            Some(u) => u.xs.last().copied().unwrap_or(u.x0),
            None if x.at >= 0 => l.bx(x.at as usize),
            None => PAD,
        };
        let n = (if up.is_some() { x.own.unwrap_or(0) } else { x.ahead } as usize).min(MOST);
        l.pos.push(Pos {
            row: k + 1,
            x0,
            y0: up.as_ref().map_or(ROW / 2., |u| u.row as f32 * ROW + ROW / 2.),
            xs: (0..n).map(|i| x0 + R + STEP * (i as f32 + 0.6)).collect(),
        });
    }
    let ends = order
        .iter()
        .zip(&l.pos)
        .map(|(&i, p)| p.xs.last().copied().unwrap_or(p.x0) + if dirty_of(&data.lanes[i], dirty) { STEP * 1.6 } else { 0. });
    let base_end = l.bx(0) + if wip { STEP * 1.6 } else { 0. };
    l.width = (ends.fold(base_end, f32::max) + PAD + 8.).ceil();
    l
}

/// Each inbox section as a lane's tag says it.
fn tag(s: Section) -> &'static str {
    match s {
        Section::Yours => "Your turn",
        Section::Agent => "Agent's turn",
        Section::Merge => "Ready to merge",
        Section::Writing => "In progress",
        Section::Merged => "Merged",
    }
}

/// A section's colour and its soft fill, as styles.css's --ix and --ix-soft.
pub fn tone(s: Section, t: &Theme) -> (Hsla, Hsla) {
    match s {
        Section::Yours => (t.accent, t.accent_soft),
        Section::Agent => (t.amber, t.amber_soft),
        Section::Merge => (t.green, t.green_soft),
        Section::Writing => (t.fg3, t.hover),
        Section::Merged => (t.purple, t.purple_soft),
    }
}

/// A lane's own colour on the graph (--lg).
fn lane_color(s: Option<Section>, t: &Theme) -> Hsla {
    match s {
        Some(Section::Agent) => t.amber_fill,
        Some(Section::Merge) => t.green,
        Some(Section::Writing) => t.fg3,
        Some(Section::Merged) => t.purple,
        _ => t.accent_fill,
    }
}

/// A value easing out towards where it's going, for what the pointer lights and dims.
#[derive(Clone, Copy)]
struct Tween {
    from: f32,
    to: f32,
    at: Instant,
}

impl Tween {
    const TIME: Duration = Duration::from_millis(250);
    fn now(&self, still: bool) -> f32 {
        let p = (self.at.elapsed().as_secs_f32() / Self::TIME.as_secs_f32()).clamp(0., 1.);
        if still || p >= 1. {
            return self.to;
        }
        self.from + (self.to - self.from) * (1. - (1. - p).powi(3))
    }
    fn going(&self) -> bool {
        self.at.elapsed() < Self::TIME
    }
}

/// What the graph needs from Overview: each change's section, and the worktrees with uncommitted changes.
#[derive(Default)]
pub struct Shared {
    pub sorted: HashMap<String, Sorted>,
    pub dirty: HashSet<String>,
    /// The base's own checkout has uncommitted changes
    pub wip: bool,
}

pub struct LaneGraph {
    ws: Entity<Workspace>,
    pub shared: Rc<RefCell<Shared>>,
    open: bool,
    hot: Option<String>,
    /// A base commit under the pointer
    dot: Option<usize>,
    /// When each lane first showed, as it draws itself in then
    born: HashMap<String, Instant>,
    /// When each lane's tag last changed, as it pops then
    tags: HashMap<String, (Section, Instant)>,
    lit: HashMap<String, Tween>,
    dim: HashMap<String, Tween>,
    turn: Option<Task<()>>,
    /// The lanes scrolled sideways, and their thumb held: where the pointer pressed it, and the offset then
    scroll: gpui::ScrollHandle,
    held: Option<(f32, f32)>,
}

impl LaneGraph {
    pub fn new(ws: Entity<Workspace>, shared: Rc<RefCell<Shared>>, _: &mut Context<Self>) -> Self {
        LaneGraph {
            ws,
            shared,
            open: true,
            hot: None,
            dot: None,
            born: HashMap::new(),
            tags: HashMap::new(),
            lit: HashMap::new(),
            dim: HashMap::new(),
            turn: None,
            scroll: gpui::ScrollHandle::new(),
            held: None,
        }
    }

    /// Under lanes wider than the card: a thin thumb that shows how far they're scrolled and drags them sideways.
    fn thumb(&self, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        let max = f32::from(self.scroll.max_offset().x);
        let view = f32::from(self.scroll.bounds().size.width);
        if max <= 0. || view <= 0. {
            return None;
        }
        let w = (view * view / (view + max)).max(32.);
        let at = (-f32::from(self.scroll.offset().x)).clamp(0., max) / max * (view - w);
        Some(
            div()
                .id("lg-thumb")
                .absolute()
                .bottom_0()
                .left_0()
                .right_0()
                .h(u(8.))
                .on_mouse_down(
                    gpui::MouseButton::Left,
                    cx.listener(|this, e: &gpui::MouseDownEvent, _, cx| {
                        cx.stop_propagation();
                        this.held = Some((f32::from(e.position.x), -f32::from(this.scroll.offset().x)));
                        cx.notify();
                    }),
                )
                .child(
                    div()
                        .absolute()
                        .bottom(px(1.))
                        .left(px(at))
                        .w(px(w))
                        .h(u(5.))
                        .rounded(u(3.))
                        .bg(theme::fade(t.fg3, if self.held.is_some() { 0.6 } else { 0.3 }))
                        .hover(|s| s.bg(theme::fade(t.fg3, 0.6))),
                )
                .into_any_element(),
        )
    }

    fn drag(&mut self, to: f32, cx: &mut Context<Self>) {
        let Some((from, x0)) = self.held else { return };
        let max = f32::from(self.scroll.max_offset().x);
        let view = f32::from(self.scroll.bounds().size.width);
        let w = (view * view / (view + max)).max(32.);
        let x = (x0 + (to - from) * max / (view - w).max(1.)).clamp(0., max);
        let y = self.scroll.offset().y;
        self.scroll.set_offset(point(px(-x), y));
        cx.notify();
    }

    /// Lights a lane under the pointer and dims the rest, or none.
    fn light(&mut self, hot: Option<String>, names: &[String], cx: &mut Context<Self>) {
        if hot == self.hot {
            return;
        }
        let still = cx.reduce_motion();
        for n in names {
            let lit = if hot.as_ref() == Some(n) { 1. } else { 0. };
            let dim = if hot.is_some() && hot.as_ref() != Some(n) { 1. } else { 0. };
            for (map, to) in [(&mut self.lit, lit), (&mut self.dim, dim)] {
                let from = map.get(n).map_or(0., |t| t.now(still));
                map.insert(
                    n.clone(),
                    Tween {
                        from,
                        to,
                        at: Instant::now(),
                    },
                );
            }
        }
        self.hot = hot;
        cx.notify();
    }

    /// The pointer on a lane, or off them all, as a timing or screenshot run puts it.
    pub fn hover(&mut self, name: Option<String>, names: &[String], cx: &mut Context<Self>) {
        self.light(name, names, cx);
    }

    fn open_lane(&self, entry: String, cx: &mut App) {
        self.ws.update(cx, |w, cx| {
            w.go(
                Route {
                    view: View::Review,
                    entry: Some(entry),
                    ..Default::default()
                },
                cx,
            )
        });
    }
}

/// A circle's quad: filled, its edge `w` wide centred on the radius as an SVG stroke is.
fn circle(c: gpui::Point<Pixels>, r: f32, fill: Hsla, edge: Hsla, w: f32) -> gpui::PaintQuad {
    let outer = r + w / 2.;
    quad(
        Bounds::new(point(c.x - u(outer), c.y - u(outer)), size(u(outer * 2.), u(outer * 2.))),
        u(outer),
        fill,
        u(w),
        edge,
        BorderStyle::Solid,
    )
}

fn stroke(w: f32) -> PathBuilder {
    PathBuilder::stroke(u(w)).with_style(PathStyle::Stroke(StrokeOptions {
        line_width: u(w).as_f32(),
        line_cap: LineCap::Round,
        line_join: LineJoin::Round,
        miter_limit: 4.,
    }))
}

/// A lane's line, drawn in as far as `p` of its length: down from where it leaves, a bend, then along to its tip.
fn lane_line(o: gpui::Point<Pixels>, x0: f32, y0: f32, y: f32, end: f32, p: f32, w: f32) -> Option<gpui::Path> {
    let at = |x: f32, y: f32| point(o.x + u(x), o.y + u(y));
    let down = (y - R - y0).max(0.);
    let bend = R * 1.1478;
    let along = (end - x0 - R).max(0.);
    let mut left = (down + bend + along) * p.clamp(0., 1.);
    let mut b = stroke(w);
    b.move_to(at(x0, y0));
    let d = left.min(down);
    b.line_to(at(x0, y0 + d));
    left -= d;
    if left > 0. {
        // The bend, a quadratic from (x0, y - R) through (x0, y) to (x0 + R, y), cut where the line has got to
        let s = (left / bend).min(1.);
        let (p0, c, p1) = ((x0, y - R), (x0, y), (x0 + R, y));
        let lerp = |a: (f32, f32), b: (f32, f32)| (a.0 + (b.0 - a.0) * s, a.1 + (b.1 - a.1) * s);
        let (q0, q1) = (lerp(p0, c), lerp(c, p1));
        let to = lerp(q0, q1);
        b.curve_to(at(to.0, to.1), at(q0.0, q0.1));
        left -= bend * s;
        if left > 0. {
            b.line_to(at(x0 + R + left.min(along), y));
        }
    }
    b.build().ok()
}

impl Render for LaneGraph {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let still = cx.reduce_motion();
        let Some(data) = self.ws.read(cx).lanes.clone() else {
            return div().into_any_element();
        };
        let (sorted, dirty, wip) = {
            let s = self.shared.borrow();
            (s.sorted.clone(), s.dirty.clone(), s.wip)
        };
        let l = layout(&data, &dirty, wip);
        let now = Instant::now();
        let names: Vec<String> = l.order.iter().map(|&i| data.lanes[i].name.clone()).collect();
        for n in &names {
            self.born.entry(n.clone()).or_insert(now);
        }
        let sec = |x: &Lane| sorted.get(&inbox::lane_entry(x, &dirty)).cloned();
        // What moves by hand: lanes drawing in for a second, the pointer's light, and the rings turning while any shows
        let drawing = !still && names.iter().any(|n| self.born[n].elapsed() < Duration::from_millis(1100));
        let easing = !still && self.lit.values().chain(self.dim.values()).any(Tween::going);
        if drawing || easing {
            window.request_animation_frame();
        }
        let rings = wip || l.order.iter().any(|&i| dirty_of(&data.lanes[i], &dirty));
        if rings && !still && self.open {
            // A ring turns once in 8 s: as often as the page's other slow motion is drawn (overview.rs#AMBIENT)
            if self.turn.is_none() {
                self.turn = Some(cx.spawn(async move |this, cx| {
                    cx.background_executor()
                        .timer(Duration::from_secs_f32(1. / crate::views::overview::AMBIENT))
                        .await;
                    let _ = this.update(cx, |g, cx| {
                        g.turn = None;
                        cx.notify();
                    });
                }));
            }
        }
        let spin = (now.duration_since(*self.born.values().min().unwrap_or(&now)).as_secs_f32() / 8.) * 360.;

        // The graph, painted: computed here, drawn in its canvas
        struct Lit {
            x0: f32,
            y0: f32,
            y: f32,
            end: f32,
            xs: Vec<f32>,
            mine: bool,
            color: Hsla,
            lit: f32,
            alpha: f32,
            born: f32,
        }
        let lanes: Vec<Lit> = l
            .order
            .iter()
            .zip(&l.pos)
            .map(|(&i, p)| {
                let x = &data.lanes[i];
                let mine = dirty_of(x, &dirty);
                let tip = p.xs.last().copied().unwrap_or(p.x0);
                Lit {
                    x0: p.x0,
                    y0: p.y0,
                    y: p.row as f32 * ROW + ROW / 2.,
                    end: if mine { tip + STEP * 1.6 } else { tip.max(p.x0 + R) },
                    xs: p.xs.clone(),
                    mine,
                    color: lane_color(sec(x).map(|s| s.section), &t),
                    lit: self.lit.get(&x.name).map_or(0., |w| w.now(still)),
                    alpha: 1. - 0.68 * self.dim.get(&x.name).map_or(0., |w| w.now(still)),
                    born: if still { 10. } else { self.born[&x.name].elapsed().as_secs_f32() },
                }
            })
            .collect();
        let base_xs: Vec<f32> = (0..l.span).map(|i| l.bx(i)).collect();
        let (older, base_end) = (l.older, l.bx(0) + if wip { STEP * 1.6 } else { 0. });
        let hot_dot = self.dot;
        let graph = canvas(
            |_, _, _| {},
            move |bounds, _, window, _| {
                let o = bounds.origin;
                let at = |x: f32, y: f32| point(o.x + u(x), o.y + u(y));
                let y = ROW / 2.;
                if older {
                    let mut b = stroke(2.).dash_array(&[u(1.), u(4.)]);
                    b.move_to(at(PAD - 6., y));
                    b.line_to(at(base_xs[base_xs.len() - 1], y));
                    if let Ok(p) = b.build() {
                        window.paint_path(p, t.fg3);
                    }
                }
                let mut b = stroke(2.);
                b.move_to(at(base_xs[base_xs.len() - 1], y));
                b.line_to(at(base_end, y));
                if let Ok(p) = b.build() {
                    window.paint_path(p, t.fg3);
                }
                for (i, x) in base_xs.iter().enumerate() {
                    let hot = hot_dot == Some(i);
                    window.paint_quad(if i == 0 {
                        circle(at(*x, y), 5., t.fg, t.surface, 2.)
                    } else {
                        circle(at(*x, y), if hot { 5. } else { 3. }, t.surface, t.fg3, 1.5)
                    });
                }
                let ring = |window: &mut Window, c: gpui::Point<Pixels>, color: Hsla, pop: f32| {
                    if pop <= 0. {
                        return;
                    }
                    let r = 4.5 * pop;
                    let mut b = stroke(1.5).dash_array(&[u(2.4 * pop), u(2.4 * pop)]);
                    b.move_to(point(u(r), px(0.)));
                    b.arc_to(point(u(r), u(r)), px(0.), false, true, point(u(-r), px(0.)));
                    b.arc_to(point(u(r), u(r)), px(0.), false, true, point(u(r), px(0.)));
                    b.rotate(spin);
                    b.translate(c);
                    if let Ok(p) = b.build() {
                        window.paint_path(p, color);
                    }
                };
                if wip {
                    ring(window, at(base_end, y), t.fg3, 1.);
                }
                // Pops as CSS's ease-bounce does: in 350 ms, after its delay, overshooting a little
                let pop = |born: f32, delay: f32| {
                    let p = ((born - delay) / 0.35).clamp(0., 1.);
                    if p >= 1. {
                        1.
                    } else {
                        let s = 1. - p;
                        1. - s * s * s + 0.36 * (p * std::f32::consts::PI).sin() * s
                    }
                };
                for x in &lanes {
                    let a = x.alpha;
                    let line = theme::mix(x.color, t.border2, x.lit);
                    let draw = 1. - (1. - (x.born / 0.35).clamp(0., 1.)).powi(3);
                    if let Some(p) = lane_line(o, x.x0, x.y0, x.y, x.end, draw, 2. + 0.5 * x.lit) {
                        window.paint_path(p, theme::fade(line, a));
                    }
                    let f = pop(x.born, 0.15);
                    if f > 0. {
                        window.paint_quad(circle(
                            at(x.x0, x.y0),
                            8. * f,
                            gpui::transparent_black(),
                            theme::fade(x.color, a * (0.55 + 0.45 * x.lit)),
                            1.5,
                        ));
                    }
                    let n = x.xs.len();
                    for (k, cx) in x.xs.iter().enumerate().take(n.saturating_sub(1)) {
                        let d = pop(x.born, 0.25 + k as f32 * 0.04);
                        if d > 0. {
                            window.paint_quad(circle(
                                at(*cx, x.y),
                                3. * d,
                                theme::fade(t.surface, a),
                                theme::fade(x.color, a),
                                1.5,
                            ));
                        }
                    }
                    if let Some(tip) = x.xs.last() {
                        let d = pop(x.born, 0.35);
                        if d > 0. {
                            let r = (5.5 + 1.5 * x.lit) * d;
                            window.paint_quad(circle(at(*tip, x.y), r, theme::fade(x.color, a), theme::fade(t.surface, a), 2.));
                        }
                    }
                    if x.mine {
                        let tip = x.xs.last().copied().unwrap_or(x.x0);
                        ring(window, at(tip + STEP * 1.6, x.y), theme::fade(x.color, a), pop(x.born, 0.39));
                    }
                }
            },
        )
        .absolute()
        .top_0()
        .left(u(LABEL))
        .w(u(l.width))
        .h(u(l.height));

        // The rows: the base's, then a lane's each, its name, section, how far ahead and behind
        let me = cx.entity();
        let parents: HashMap<String, Option<String>> = names.iter().cloned().zip(l.parent.iter().cloned()).collect();
        let mut rows: Vec<gpui::AnyElement> = vec![];
        let facts = |s: String| div().truncate().text_color(t.fg3).text_size(u(SM)).child(s);
        let name_of = |s: String, bold: bool| {
            div()
                .min_w_0()
                .truncate()
                .font_family(theme::MONO)
                .text_size(u(MD))
                .font_weight(if bold { FontWeight::SEMIBOLD } else { FontWeight::MEDIUM })
                .child(s)
        };
        let label = |l1: gpui::Div, l2: gpui::Div| {
            div()
                .flex_none()
                .w(u(LABEL - 28.))
                .min_w_0()
                .flex()
                .flex_col()
                .gap(px(1.))
                .child(l1)
                .child(l2)
        };
        let row = || {
            div()
                .h(u(ROW))
                .flex()
                .items_center()
                .pl(u(16.))
                .pr(u(12.))
                .border_b_1()
                .border_dashed()
                .border_color(t.border)
        };
        rows.push(
            row()
                .child(label(
                    div().flex().items_center().gap(u(8.)).child(name_of(data.base.clone(), true)),
                    facts(format!(
                        "the base, its last {}{}",
                        inbox::plural(l.span, "commit", "commits"),
                        if wip { ", and uncommitted changes" } else { "" }
                    )),
                ))
                .into_any_element(),
        );
        for (k, &i) in l.order.iter().enumerate() {
            let x = &data.lanes[i];
            let entry = inbox::lane_entry(x, &dirty);
            let s = sec(x);
            let up = parents.get(&x.name).cloned().flatten();
            let hot = self.hot.as_ref() == Some(&x.name);
            let mine = dirty_of(x, &dirty);
            let tip = format!(
                "Open the review of {}: {} {}{}",
                x.name,
                x.tip.short,
                x.tip.subject,
                if mine { ", and uncommitted changes in its worktree" } else { "" }
            );
            let more = match &up {
                Some(p) => format!(" · on {p}"),
                None if x.at < 0 && x.behind > 0 => format!(" · left {} further back", data.base),
                None => String::new(),
            };
            let l1 = div()
                .flex()
                .items_center()
                .gap(u(8.))
                .min_w_0()
                .child(
                    div()
                        .min_w_0()
                        .flex()
                        .overflow_hidden()
                        .when(up.is_some(), |d| {
                            d.child(
                                div()
                                    .flex_none()
                                    .text_color(t.fg3)
                                    .font_family(theme::MONO)
                                    .text_size(u(MD))
                                    .child("↳ "),
                            )
                        })
                        .child(name_of(x.name.clone(), false)),
                )
                .when_some(s.clone(), |d, s| {
                    let at = self.tags.entry(x.name.clone()).or_insert((s.section, now));
                    if at.0 != s.section {
                        *at = (s.section, now);
                    }
                    let pop = if still {
                        1.
                    } else {
                        bounce((at.1.elapsed().as_secs_f32() / 0.35).min(1.))
                    };
                    if pop < 1. {
                        window.request_animation_frame();
                    }
                    d.child(lane_tag(s.section, s.why, k, pop.clamp(0., 1.), &t))
                });
            let l2 = div()
                .flex()
                .min_w_0()
                .overflow_hidden()
                .text_size(u(SM))
                .text_color(t.fg3)
                .child(div().flex_none().text_color(t.green).child(format!("{} ahead", x.ahead)))
                .child(div().flex_none().child("\u{a0}·\u{a0}"))
                .child(
                    div()
                        .flex_none()
                        .when(x.behind > 0, |d| d.text_color(t.amber))
                        .child(format!("{} behind", x.behind)),
                )
                .child(div().truncate().child(more));
            let (m1, m2) = (me.clone(), me.clone());
            let (n1, all) = (x.name.clone(), names.clone());
            let (e1, e2) = (entry.clone(), entry.clone());
            let ws = self.ws.clone();
            rows.push(
                row()
                    .id(("lg-row", k))
                    .cursor_pointer()
                    .when(hot, |d| d.bg(t.bg2))
                    .hover(|s| s.bg(t.bg2))
                    .on_hover(move |on, _, cx| {
                        m1.update(cx, |g, cx| {
                            if *on {
                                g.light(Some(n1.clone()), &all, cx)
                            } else if g.hot.as_ref() == Some(&n1) {
                                g.light(None, &all, cx)
                            }
                        });
                        if *on {
                            inbox::rest(&ws, &e1, cx);
                        } else {
                            inbox::leave(cx);
                        }
                    })
                    .on_click(move |_, _, cx| m2.update(cx, |g, cx| g.open_lane(e2.clone(), cx)))
                    .tooltip(move |_, cx| ui::tooltip(tip.clone().into(), cx))
                    .child(label(l1, l2))
                    .into_any_element(),
            );
        }
        // The base's commits, each its words under the pointer
        let dots: Vec<gpui::AnyElement> = (0..l.span)
            .filter_map(|i| data.commits.get(i).map(|c| (i, c)))
            .map(|(i, c)| {
                let me = me.clone();
                let words: SharedString = format!("{} {}", c.short, c.subject).into();
                div()
                    .id(("lg-dot", i))
                    .absolute()
                    .left(u(LABEL + l.bx(i) - 6.))
                    .top(u(ROW / 2. - 6.))
                    .size(u(12.))
                    .rounded_full()
                    .on_hover(move |on, _, cx| {
                        me.update(cx, |g, cx| {
                            g.dot = if *on { Some(i) } else { g.dot.filter(|d| *d != i) };
                            cx.notify();
                        })
                    })
                    .tooltip(move |_, cx| ui::tooltip(words.clone(), cx))
                    .into_any_element()
            })
            .collect();
        let quiet = |s: String| {
            div()
                .px(u(16.))
                .py(u(12.))
                .border_t_1()
                .border_color(t.border)
                .text_color(t.fg3)
                .text_size(u(MD))
                .child(s)
        };
        let me2 = cx.entity();
        let open = self.open;
        div()
            .rounded(u(RADIUS_L))
            .border_1()
            .border_color(t.border)
            .bg(t.surface)
            .overflow_hidden()
            .child(section_head(
                "lg-head",
                t.fg2,
                t.hover,
                "Where work stands".into(),
                names.len(),
                div()
                    .flex()
                    .min_w_0()
                    .overflow_hidden()
                    .child(div().flex_none().child("each branch against\u{a0}"))
                    .child(div().flex_none().font_family(theme::MONO).child(data.base.clone()))
                    .child(div().truncate().child(": where it left it, how far ahead and behind"))
                    .into_any_element(),
                open,
                false,
                &t,
                move |_, cx| {
                    me2.update(cx, |g, cx| {
                        g.open = !g.open;
                        cx.notify();
                    })
                },
            ))
            .when(open, |d| {
                d.child(
                    div()
                        .relative()
                        .on_mouse_move(cx.listener(|this, e: &gpui::MouseMoveEvent, _, cx| {
                            if this.held.is_some() {
                                this.drag(f32::from(e.position.x), cx)
                            }
                        }))
                        .on_mouse_up(gpui::MouseButton::Left, cx.listener(|this, _, _, cx| {
                            this.held = None;
                            cx.notify()
                        }))
                        .on_mouse_up_out(gpui::MouseButton::Left, cx.listener(|this, _, _, cx| {
                            this.held = None;
                            cx.notify()
                        }))
                        .child(
                            div().id("lg-body").overflow_x_scroll().track_scroll(&self.scroll).child(
                                div()
                                    .relative()
                                    .min_w_full()
                                    .w(u(LABEL + l.width))
                                    .flex()
                                    .flex_col()
                                    .children(rows)
                                    .child(graph)
                                    .children(dots),
                            ),
                        )
                        .children(self.thumb(&t, cx)),
                )
                .when(names.is_empty(), |d| {
                    d.child(quiet(format!("No branch here is ahead of {}.", data.base)))
                })
                .when(data.more > 0, |d| {
                    d.child(quiet(format!(
                        "{} with older commits left out.",
                        inbox::plural(data.more as usize, "branch", "branches")
                    )))
                })
            })
            .into_any_element()
    }
}

/// A lane's section as a tag (.ix-tag): its colour, a dot of it, its words; why under the pointer; it pops as it changes.
fn lane_tag(s: Section, why: String, k: usize, pop: f32, t: &Theme) -> AnyElement {
    let (fg, soft) = tone(s, t);
    let fg = if s == Section::Writing { t.fg2 } else { fg };
    div()
        .id(("ix-tag", k))
        .flex_none()
        .h(u(20.))
        .px(u(8.))
        .flex()
        .items_center()
        .gap(u(4.))
        .rounded_full()
        .bg(soft)
        .text_color(fg)
        .text_size(u(XS))
        .font_weight(FontWeight::MEDIUM)
        .tooltip(move |_, cx| ui::tooltip(why.clone().into(), cx))
        .child(div().size(u(6.)).rounded_full().bg(fg))
        .child(tag(s))
        .opacity(pop)
        .into_any_element()
}

/// A section's header (.ix-head): its dot, title, count, what sorts into it, and a chevron that turns as it folds open and shut.
#[allow(clippy::too_many_arguments)]
pub fn section_head(
    id: &'static str,
    ix: Hsla,
    soft: Hsla,
    title: SharedString,
    n: usize,
    about: gpui::AnyElement,
    open: bool,
    pulse: bool,
    t: &Theme,
    toggle: impl Fn(&mut Window, &mut App) + 'static,
) -> AnyElement {
    let count_fg = if pulse { t.fg2 } else { ix };
    div()
        .id(id)
        .flex()
        .items_center()
        .gap(u(8.))
        .min_w_0()
        .px(u(16.))
        .py(u(12.))
        .text_size(u(theme::BASE))
        .cursor_pointer()
        .hover(|s| s.bg(t.bg2))
        .when(open, |d| d.border_b_1().border_color(t.border))
        .on_click(move |_, w, cx| toggle(w, cx))
        .child(div().size(u(8.)).flex_none().rounded_full().bg(ix))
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
                .text_color(count_fg)
                .text_size(u(SM))
                .font_weight(FontWeight::SEMIBOLD)
                .child(n.to_string()),
        )
        .child(
            div()
                .min_w_0()
                .flex_1()
                .overflow_hidden()
                .text_color(t.fg3)
                .text_size(u(MD))
                .child(about),
        )
        .child(div().flex_none().ml_auto().child(chevron(id, open, t.fg3)))
        .into_any_element()
}

/// A chevron that turns a quarter as what it heads folds open, on a spring.
pub fn chevron(id: &'static str, open: bool, color: Hsla) -> impl IntoElement {
    gpui::svg()
        .path(crate::assets::icon("chevron-right"))
        .size(u(14.))
        .flex_none()
        .text_color(color)
        .with_spring(
            ElementId::Name(format!("{id}·chev").into()),
            SpringAnimation::new(theme::SPRING).to(open),
            |el, p| el.with_transformation(gpui::Transformation::rotate(gpui::radians(p.0 * std::f32::consts::FRAC_PI_2))),
        )
}

/// CSS's ease-bounce, cubic-bezier(0.34, 1.36, 0.64, 1): a pop that overshoots a little.
pub fn bounce(t: f32) -> f32 {
    // Its ends exactly, so what has finished moving reads as finished
    if t <= 0. {
        return 0.;
    }
    if t >= 1. {
        return 1.;
    }
    let (x1, y1, x2, y2) = (0.34f32, 1.36f32, 0.64f32, 1f32);
    let bez = |a: f32, b: f32, s: f32| 3. * a * s * (1. - s).powi(2) + 3. * b * s * s * (1. - s) + s.powi(3);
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn lane(name: &str, at: i64, ahead: u32, more: serde_json::Value) -> serde_json::Value {
        let mut l = json!({ "name": name, "tip": { "rev": name, "short": name, "subject": name, "author": "a",
            "date": format!("2026-11-28T1{}:00:00Z", ahead % 10) }, "fork": "f", "at": at, "ahead": ahead, "behind": 0 });
        for (k, v) in more.as_object().cloned().unwrap_or_default() {
            l[k] = v;
        }
        l
    }

    fn lanes(list: Vec<serde_json::Value>, commits: usize) -> Lanes {
        let commits: Vec<serde_json::Value> = (0..commits)
            .map(|i| json!({ "rev": format!("c{i}"), "short": format!("c{i}"), "subject": "s", "author": "a", "date": "2026-11-28T10:00:00Z" }))
            .collect();
        serde_json::from_value(json!({ "base": "main", "commits": commits, "lanes": list, "more": 0 })).unwrap()
    }

    #[test]
    fn each_lane_after_the_one_it_was_built_on_the_newest_first_one_neither_ahead_nor_dirty_left_out() {
        let data = lanes(
            vec![
                lane("a", 1, 2, json!({})),
                lane("b", 1, 3, json!({ "on": "a", "own": 1 })),
                lane("c", 0, 4, json!({})),
                lane("done", 0, 0, json!({})),
                lane("wt", 0, 0, json!({ "worktree": "/w" })),
            ],
            3,
        );
        let dirty: HashSet<String> = ["/w".to_string()].into();
        let l = layout(&data, &dirty, false);
        let names: Vec<&str> = l.order.iter().map(|&i| data.lanes[i].name.as_str()).collect();
        // c's tip is the newest (ahead 4 → 14:00), then a (12:00) with b on it, then wt (10:00)
        assert_eq!(names, ["c", "a", "b", "wt"]);
        assert_eq!(l.parent[2].as_deref(), Some("a"));
        // The base back to where a leaves it: two commits
        assert_eq!((l.span, l.older, l.left), (2, false, PAD));
        let a = &l.pos[1];
        assert_eq!((a.row, a.x0, a.y0), (2, l.bx(1), ROW / 2.));
        assert_eq!(a.xs, [a.x0 + R + STEP * 0.6, a.x0 + R + STEP * 1.6]);
        // b leaves a's tip, one commit of its own
        let b = &l.pos[2];
        assert_eq!((b.x0, b.y0, b.xs.len()), (a.xs[1], 2. * ROW + ROW / 2., 1));
        assert_eq!(l.height, 5. * ROW);
        assert_eq!(l.width, (l.pos[0].xs[3] + PAD + 8.).ceil());
    }

    #[test]
    fn a_lane_that_left_the_base_further_back_starts_at_a_break_on_the_left_its_commits_eight_at_most() {
        let data = lanes(vec![lane("old", -1, 12, json!({ "behind": 30 }))], 5);
        let l = layout(&data, &HashSet::new(), true);
        assert_eq!((l.span, l.older, l.left), (5, true, PAD + STEP * 1.5));
        assert_eq!((l.pos[0].x0, l.pos[0].xs.len()), (PAD, MOST));
        // The base's own uncommitted changes reach past its tip
        let none = layout(&lanes(vec![], 1), &HashSet::new(), true);
        assert_eq!((none.span, none.width), (1, (PAD + STEP * 1.6 + PAD + 8.).ceil()));
    }
}

//! An atlas's stage, which the PRs and the Docs views each hold, as the web app's (apps/local/app/ui/Atlas.tsx#Atlas, Graph.tsx#GraphDraw):
//! a graph in one of five shapes (views/graph.rs), drawn on one canvas, panned and zoomed. Its ground (trunks and lines, lanes, islands,
//! rings), the lines between nodes, the nodes as markers, stars, cards or hubs, their names on a halo. Nodes glide between shapes on
//! springs and follow the pointer; a dropped one stays, pinned, in every shape, until Unpin; in force its neighbours follow it through
//! their links while it's held, and in metro its line, its joins and its line's end follow it. A new node pops in, a PR's mark pops in.
//! Hovering a node lights it, its neighbours and their lines; a press picks it, two open it, the background pans, the wheel zooms toward
//! the pointer. The view fits the whole graph as it opens and as the data changes, gliding to a pick only as one is made. Floating over
//! it: the zoom, Fit and Unpin; the shape picker beside the legend. Once nothing moves, nothing draws.

use super::graph::{self, Align, BBox, Checks, EdgeKind, Font, GEdge, GNode, GroundKind, Plan, Pt, Seg, Shape, Sim, pt};
use crate::theme::{self, RADIUS, SM, Theme, u};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AnimationExt, App, AppContext, Bounds, BoxShadow, Context, CursorStyle, DispatchPhase, ElementId, EventEmitter, FillOptions, FillRule,
    Font as GFont, FontWeight, Hitbox, HitboxBehavior, Hsla, InteractiveElement, IntoElement, LineCap, LineJoin, MouseButton,
    MouseDownEvent, MouseMoveEvent, MouseUpEvent, ParentElement, PathBuilder, PathStyle, Pixels, Point, Render, ScrollEvent, SharedString,
    SpringConfig, SpringState, StrokeOptions, Styled, Task, TextRun, Window, canvas, div, point, prelude::FluentBuilder, px, quad, size,
    svg,
};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// What the atlases read off the tree docs with the core, from the server (GET /api/atlas, apps/local/atlas.ts#atlasFacts): each doc's
/// nodes, the docs its links open, the code it names; what an entry's review does to each doc; that review's changes to mark, its head.
#[derive(Clone, Debug, Default, serde::Deserialize)]
pub struct AtlasFacts {
    #[serde(default)]
    pub docs: Vec<DocFacts>,
    #[serde(default)]
    pub lit: Vec<LitDoc>,
    #[serde(default)]
    pub units: Vec<String>,
    pub head: Option<String>,
}

#[derive(Clone, Debug, Default, serde::Deserialize)]
pub struct DocFacts {
    pub path: String,
    #[serde(default)]
    pub nodes: usize,
    #[serde(default)]
    pub links: Vec<String>,
    #[serde(default)]
    pub files: Vec<String>,
}

#[derive(Clone, Debug, Default, serde::Deserialize)]
pub struct LitDoc {
    pub path: String,
    pub status: String,
    #[serde(default)]
    pub tones: Vec<Option<String>>,
}

/// What the stage tells the view holding it.
#[derive(Clone, Debug, PartialEq)]
pub enum StageEvent {
    /// A press on a node that didn't move: pick it.
    Pick(String),
    /// Two presses: open it.
    Open(String),
    /// A press on the background that didn't move: let the pick go.
    Background,
    /// The node under the pointer, and where the pointer is on the stage, for a tip.
    Hover(Option<String>, Point<Pixels>),
}

impl EventEmitter<StageEvent> for Stage {}

/// How wide each text of the atlas draws: the atlas's own fonts, measured from their glyphs' advances, so a plan made off the main
/// thread cuts names as they draw (apps/local/app/ui/Graph.tsx#measure).
pub struct Measurer {
    ts: Arc<gpui::TextSystem>,
    ids: [gpui::FontId; 5],
    widths: Mutex<HashMap<(u8, char), f32>>,
    /// Each pair of letters' kerning, as the font's own tables shape it: what a browser's canvas adds between them
    kerns: Mutex<HashMap<(u8, char, char), f32>>,
}

/// Each proportional font's file and its shaping data, for kerning; the monospaced ones have none.
fn shaper_of(f: Font) -> Option<&'static (harfrust::FontRef<'static>, harfrust::ShaperData)> {
    use harfrust::{FontRef, ShaperData};
    use std::sync::OnceLock;
    static FONTS: [OnceLock<Option<(FontRef<'static>, ShaperData)>>; 3] = [OnceLock::new(), OnceLock::new(), OnceLock::new()];
    let (k, bytes): (usize, &'static [u8]) = match f {
        Font::Name => (0, include_bytes!("../../assets/fonts/Geist-Medium.ttf")),
        Font::Strong => (1, include_bytes!("../../assets/fonts/Geist-Bold.ttf")),
        Font::Label => (2, include_bytes!("../../assets/fonts/Geist-SemiBold.ttf")),
        Font::Sub | Font::Hub => return None,
    };
    FONTS[k]
        .get_or_init(|| {
            let font = FontRef::new(bytes).ok()?;
            let data = ShaperData::new(&font);
            Some((font, data))
        })
        .as_ref()
}

/// How far two letters' shaped width differs from their advances: their kerning, in px at a size, the font's units per em given.
fn kern_of(f: Font, a: char, b: char, size: f32, upem: f32) -> f32 {
    let Some((font, data)) = shaper_of(f) else { return 0. };
    let shaper = data.shaper(font).build();
    let width = |s: &str| {
        let mut buf = harfrust::UnicodeBuffer::new();
        buf.push_str(s);
        buf.guess_segment_properties();
        let out = shaper.shape(buf, harfrust::ShapeOptions::new());
        out.glyph_positions().iter().map(|p| p.x_advance as f32).sum::<f32>()
    };
    let (mut one, mut two) = ([0u8; 4], [0u8; 8]);
    let pair = {
        let x = a.encode_utf8(&mut two).len();
        let y = b.encode_utf8(&mut two[x..]).len();
        std::str::from_utf8(&two[..x + y]).unwrap_or_default().to_string()
    };
    let k = width(&pair) - width(a.encode_utf8(&mut one)) - width(b.encode_utf8(&mut [0u8; 4]));
    k * size / upem
}

/// Each font as the stylesheet sets it: family, weight, size, the letter spacing per character, and whether it's in capitals.
fn spec(f: Font) -> (&'static str, f32, f32, f32, bool) {
    match f {
        Font::Name => (theme::SANS, 500., 12., -0.12, false),
        Font::Strong => (theme::SANS, 700., 12., -0.12, false),
        Font::Sub => (theme::MONO, 400., 10.5, 0., false),
        Font::Label => (theme::SANS, 600., 11., 0.44, true),
        Font::Hub => (theme::MONO, 600., 11.5, 0., false),
    }
}

fn gfont(f: Font) -> GFont {
    let (family, weight, ..) = spec(f);
    GFont {
        weight: FontWeight(weight),
        ..gpui::font(family)
    }
}

const FONTS: [Font; 5] = [Font::Name, Font::Strong, Font::Sub, Font::Label, Font::Hub];

impl Measurer {
    pub fn new(cx: &App) -> Arc<Measurer> {
        let ts = cx.text_system().clone();
        let ids = FONTS.map(|f| ts.resolve_font(&gfont(f)));
        Arc::new(Measurer {
            ts,
            ids,
            widths: Mutex::new(HashMap::new()),
            kerns: Mutex::new(HashMap::new()),
        })
    }

    pub fn measure(&self, text: &str, f: Font) -> f64 {
        let (_, _, size, spacing, upper) = spec(f);
        let k = FONTS.iter().position(|x| *x == f).unwrap_or(0);
        let mut w = 0f32;
        let mut n = 0usize;
        let mut widths = self.widths.lock().unwrap_or_else(|e| e.into_inner());
        let mut add = |c: char| {
            n += c.len_utf16();
            w += *widths.entry((k as u8, c)).or_insert_with(|| {
                self.ts
                    .advance(self.ids[k], px(size), c)
                    .map(|s| s.width.as_f32())
                    .unwrap_or(size * 0.6)
            });
        };
        let chars: Vec<char> = if upper {
            text.chars().flat_map(char::to_uppercase).collect()
        } else {
            text.chars().collect()
        };
        chars.iter().copied().for_each(&mut add);
        drop(widths);
        // Each pair's kerning, as the browser's canvas applies it
        if shaper_of(f).is_some() {
            let upem = self.ts.units_per_em(self.ids[k]) as f32;
            let mut kerns = self.kerns.lock().unwrap_or_else(|e| e.into_inner());
            for p in chars.windows(2) {
                w += *kerns.entry((k as u8, p[0], p[1])).or_insert_with(|| kern_of(f, p[0], p[1], size, upem));
            }
        }
        (w + spacing * n as f32) as f64
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cam {
    pub k: f64,
    pub x: f64,
    pub y: f64,
}

/// The graph as a shape shows it: hubs in, its lines drawn (in metro a stack and what hangs from what are the lines themselves), each
/// node's neighbours.
pub struct Shown {
    pub nodes: Vec<GNode>,
    pub edges: Vec<GEdge>,
    pub drawn: Vec<usize>,
    pub index: HashMap<String, usize>,
    pub around: HashMap<String, HashSet<String>>,
}

fn shown(shape: Shape, nodes: &[GNode], edges: &[GEdge]) -> Shown {
    let (nodes, edges) = graph::hubbed(shape, nodes, edges);
    let drawn = (0..edges.len())
        .filter(|&i| !(shape == Shape::Metro && matches!(edges[i].kind, EdgeKind::Stack | EdgeKind::Tree)))
        .collect();
    let mut around: HashMap<String, HashSet<String>> = HashMap::new();
    for e in &edges {
        around.entry(e.from.clone()).or_default().insert(e.to.clone());
        around.entry(e.to.clone()).or_default().insert(e.from.clone());
    }
    Shown {
        index: nodes.iter().enumerate().map(|(i, n)| (n.id.clone(), i)).collect(),
        nodes,
        edges,
        drawn,
        around,
    }
}

/// A press on a node, and whether it moved far enough to be a drag.
struct Press {
    id: String,
    at: Point<Pixels>,
    dx: f64,
    dy: f64,
    moved: bool,
    clicks: usize,
}

struct Pan {
    at: Point<Pixels>,
    cam: Cam,
    moved: bool,
}

/// How each node moves: where it is, its springs toward where the shape puts it, the force shape running.
#[derive(Default)]
struct Motion {
    live: HashMap<String, Pt>,
    springs: HashMap<String, [SpringState; 2]>,
    to: HashMap<String, Pt>,
    sim: Option<Sim>,
    ids: Vec<String>,
    /// When each node popped in, by its look; when each mark showed; when a pin was dropped; the pick's halo.
    born: HashMap<String, (Instant, u8)>,
    marks: HashMap<String, [Option<Instant>; 3]>,
    pinned: HashMap<String, Instant>,
    halo: Option<(String, Instant)>,
    /// Each line between nodes as it first showed, to fade in.
    edges: HashMap<(EdgeKind, String, String), Instant>,
    ground: Option<Instant>,
    shape: Option<Shape>,
    /// The scale of markers under the pointer or a press, on their springs.
    scale: HashMap<String, SpringState>,
    last: Option<Instant>,
}

/// The view each node glides along: the nodes' ease-out, without overshoot (theme::GLIDE).
const GLIDE: SpringConfig = theme::GLIDE;
const REST: SpringState = SpringState {
    position: 1.,
    velocity: 0.,
};
const SNAP: SpringConfig = theme::SNAP;

/// A CSS cubic-bezier easing at t.
fn bezier(x1: f32, y1: f32, x2: f32, y2: f32, t: f32) -> f32 {
    if t <= 0. {
        return 0.;
    }
    if t >= 1. {
        return 1.;
    }
    let f = |a: f32, b: f32, s: f32| 3. * a * (1. - s) * (1. - s) * s + 3. * b * (1. - s) * s * s + s * s * s;
    let (mut lo, mut hi) = (0f32, 1f32);
    for _ in 0..24 {
        let m = (lo + hi) / 2.;
        if f(x1, x2, m) < t {
            lo = m;
        } else {
            hi = m;
        }
    }
    f(y1, y2, (lo + hi) / 2.)
}
fn ease_out(t: f32) -> f32 {
    bezier(0.22, 1., 0.36, 1., t)
}
fn ease_bounce(t: f32) -> f32 {
    bezier(0.34, 1.36, 0.64, 1., t)
}
fn ease(t: f32) -> f32 {
    bezier(0.25, 0.1, 0.25, 1., t)
}

/// How far along an animation is: 0 before its delay is out, 1 once it's done or with less motion.
fn phase(born: Instant, delay: f32, len: f32, now: Instant, calm: bool) -> f32 {
    if calm {
        return 1.;
    }
    ((now.saturating_duration_since(born).as_secs_f32() - delay) / len).clamp(0., 1.)
}

pub struct Stage {
    pub docs: bool,
    pub shape: Shape,
    nodes: Vec<GNode>,
    edges: Vec<GEdge>,
    pub shown: Arc<Shown>,
    pub plan: Option<Arc<Plan>>,
    planning: Option<Task<()>>,
    made: u64,
    /// Where nodes were dropped, each shape its own.
    pins: HashMap<Shape, HashMap<String, Pt>>,
    m: Motion,
    pub cam: Cam,
    aim: Option<Cam>,
    /// The stage on the window, and its size in the app's own pixels.
    origin: Point<Pixels>,
    pub size: (f64, f64),
    fitted: bool,
    /// The plan's box the view was fitted to last.
    fit_box: Option<BBox>,
    pub sel: Option<String>,
    pub near: Option<Arc<HashSet<String>>>,
    pub news: HashSet<String>,
    hover: Option<String>,
    hover_at: Point<Pixels>,
    press: Option<Press>,
    pan: Option<Pan>,
    measure: Arc<Measurer>,
    backdrop: gpui::Entity<Backdrop>,
    /// The tip of the PR under the pointer, once it has rested there.
    tip: Option<(String, Point<Pixels>)>,
    tip_task: Option<Task<()>>,
    /// Frames drawn, and when the last plan arrived: for a timing run.
    pub frames: u64,
    pub planned: Option<Instant>,
    pub still_since: Option<Instant>,
    /// A timing run's frames: when each began, and how long it took to build and draw (TREEFY_BENCH).
    pub costs: Option<Arc<Mutex<Vec<(Instant, Duration)>>>>,
}

impl Stage {
    pub fn new(docs: bool, cx: &mut Context<Self>) -> Stage {
        let key = if docs { "docs" } else { "prs" };
        let shape = theme::prefs(cx)
            .shapes
            .get(key)
            .and_then(|s| Shape::from_key(s))
            .unwrap_or(if docs { Shape::Radial } else { Shape::Metro });
        Stage {
            docs,
            shape,
            nodes: vec![],
            edges: vec![],
            shown: Arc::new(shown(shape, &[], &[])),
            plan: None,
            planning: None,
            made: 0,
            pins: HashMap::new(),
            m: Motion::default(),
            cam: Cam { k: 1., x: 0., y: 0. },
            aim: None,
            origin: Point::default(),
            size: (0., 0.),
            fitted: false,
            fit_box: None,
            sel: None,
            near: None,
            news: HashSet::new(),
            hover: None,
            hover_at: Point::default(),
            press: None,
            pan: None,
            measure: Measurer::new(cx),
            backdrop: cx.new(|_| Backdrop),
            tip: None,
            tip_task: None,
            frames: 0,
            planned: None,
            still_since: None,
            costs: std::env::var("TREEFY_BENCH").is_ok().then(Default::default),
        }
    }

    /// The graph to draw; planned again off the main thread when it changed.
    pub fn set_graph(&mut self, nodes: Vec<GNode>, edges: Vec<GEdge>, cx: &mut Context<Self>) {
        if nodes == self.nodes && edges == self.edges {
            return;
        }
        self.nodes = nodes;
        self.edges = edges;
        self.replan(cx);
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    /// Draws it in another shape, kept for this atlas.
    pub fn set_shape(&mut self, shape: Shape, cx: &mut Context<Self>) {
        if shape == self.shape {
            return;
        }
        self.shape = shape;
        let key = if self.docs { "docs" } else { "prs" };
        theme::set(cx, |s| {
            s.shapes.insert(key.into(), shape.key().into());
        });
        self.replan(cx);
    }

    /// Lets every node dropped in this shape go back to its place.
    pub fn unpin(&mut self, cx: &mut Context<Self>) {
        self.pins.remove(&self.shape);
        self.m.pinned.clear();
        self.replan(cx);
    }

    pub fn pins(&self) -> usize {
        self.pins.get(&self.shape).map_or(0, HashMap::len)
    }

    /// What's picked, what stays bright, and which PRs are news: the view holding it says.
    pub fn set_focus(&mut self, sel: Option<String>, near: Option<HashSet<String>>, news: HashSet<String>, cx: &mut Context<Self>) {
        let near = near.map(Arc::new);
        if sel == self.sel && near.as_deref() == self.near.as_deref() && news == self.news {
            return;
        }
        if sel != self.sel {
            self.m.halo = sel.clone().map(|s| (s, Instant::now()));
        }
        self.sel = sel;
        self.near = near;
        self.news = news;
        cx.notify();
    }

    fn replan(&mut self, cx: &mut Context<Self>) {
        let shape = self.shape;
        let s = Arc::new(shown(shape, &self.nodes, &self.edges));
        let pins = self.pins.get(&shape).cloned().unwrap_or_default();
        let measure = self.measure.clone();
        self.made += 1;
        let made = self.made;
        let s2 = s.clone();
        let job = cx.background_spawn(async move {
            let m = |t: &str, f: Font| measure.measure(t, f);
            graph::plan(shape, &s2.nodes, &s2.edges, &m, Some(&pins))
        });
        self.planning = Some(cx.spawn(async move |this, cx| {
            let p = job.await;
            this.update(cx, |this, cx| {
                if this.made == made {
                    this.shown = s;
                    this.arrive(Arc::new(p), cx);
                }
            })
            .ok();
        }));
    }

    /// Every node on its way to where the shape puts it, a pinned one to its pin; at once for new nodes, or with less motion.
    fn arrive(&mut self, p: Arc<Plan>, cx: &mut Context<Self>) {
        let now = Instant::now();
        let calm = cx.reduce_motion();
        let shape_changed = self.m.shape != Some(self.shape);
        self.m.shape = Some(self.shape);
        let pins = self.pins.get(&self.shape).cloned().unwrap_or_default();
        let to: HashMap<String, Pt> = p
            .pos
            .iter()
            .map(|(id, q)| (id.clone(), pins.get(id).copied().unwrap_or(*q)))
            .collect();
        let first = self.m.live.is_empty();
        self.m.live.retain(|id, _| to.contains_key(id));
        self.m.springs.clear();
        let look = look_of(self.shape, self.docs);
        for (i, n) in self.shown.nodes.iter().enumerate() {
            let Some(q) = to.get(&n.id) else { continue };
            let lk = if n.state == "hub" { 3 } else { look };
            match self.m.born.get(&n.id) {
                Some((_, l)) if *l == lk => {}
                _ => {
                    self.m
                        .born
                        .insert(n.id.clone(), (now + Duration::from_millis(14 * i.min(30) as u64), lk));
                }
            }
            if let Some(marks) = &n.marks {
                let e = self.m.marks.entry(n.id.clone()).or_insert([None; 3]);
                let has = [marks.clash, marks.checks.is_some(), marks.restack];
                for (k, on) in has.into_iter().enumerate() {
                    if !on {
                        e[k] = None;
                    } else if e[k].is_none() {
                        e[k] = Some(now);
                    }
                }
            }
            match self.m.live.get(&n.id) {
                Some(at) if !calm && !first => {
                    self.m.springs.insert(
                        n.id.clone(),
                        [
                            SpringState {
                                position: at.x as f32,
                                velocity: 0.,
                            },
                            SpringState {
                                position: at.y as f32,
                                velocity: 0.,
                            },
                        ],
                    );
                }
                _ => {
                    self.m.live.insert(n.id.clone(), *q);
                }
            }
        }
        let keys: HashSet<(EdgeKind, String, String)> = self.shown.edges.iter().map(|e| (e.kind, e.from.clone(), e.to.clone())).collect();
        self.m.edges.retain(|k, _| keys.contains(k));
        for (i, &e) in self.shown.drawn.iter().enumerate() {
            let e = &self.shown.edges[e];
            self.m
                .edges
                .entry((e.kind, e.from.clone(), e.to.clone()))
                .or_insert(now + Duration::from_millis(120 + 8 * i.min(40) as u64));
        }
        if shape_changed {
            self.m.ground = Some(now);
        }
        self.m.ids = self.shown.nodes.iter().map(|n| n.id.clone()).collect();
        self.m.sim = (self.shape == Shape::Force).then(|| {
            let mut s = graph::simulate(&self.shown.nodes, &self.shown.edges, &to, &p.labels, 0.);
            for (i, id) in self.m.ids.iter().enumerate() {
                if let Some(q) = pins.get(id) {
                    s.bodies[i].fx = Some(q.x);
                    s.bodies[i].fy = Some(q.y);
                }
            }
            s
        });
        self.m.to = to;
        self.plan = Some(p);
        self.planned = Some(now);
        self.still_since = None;
        self.refit(cx);
        cx.notify();
    }

    /// Fitted once there is a graph and a stage: at once the first time, gliding when the data or the shape moves it.
    fn refit(&mut self, cx: &mut Context<Self>) {
        let Some(bx) = self.plan.as_ref().map(|p| p.bx) else { return };
        if self.nodes.is_empty() || self.fit_box == Some(bx) {
            return;
        }
        let smooth = self.fitted;
        if self.fit(smooth, cx) {
            self.fitted = true;
            self.fit_box = Some(bx);
        }
    }

    /// The whole graph in view; whether there was a stage to fit it to.
    pub fn fit(&mut self, smooth: bool, cx: &mut Context<Self>) -> bool {
        let (w, h) = self.size;
        let Some(p) = &self.plan else { return false };
        if w <= 0. || h <= 0. {
            return false;
        }
        let b = p.bx;
        let k = (w / (b.x1 - b.x0)).min(h / (b.y1 - b.y0)).min(1.6);
        self.glide(
            Cam {
                k,
                x: w / 2. - (b.x0 + b.x1) / 2. * k,
                y: h / 2. - (b.y0 + b.y1) / 2. * k,
            },
            smooth,
            cx,
        );
        true
    }

    fn glide(&mut self, to: Cam, smooth: bool, cx: &mut Context<Self>) {
        if !smooth || cx.reduce_motion() {
            self.cam = to;
            self.aim = None;
        } else {
            self.aim = Some(to);
        }
        cx.notify();
    }

    /// Zooms by a factor about a point of the stage (its middle unless said).
    pub fn zoom(&mut self, f: f64, at: Option<(f64, f64)>, cx: &mut Context<Self>) {
        let (cx_, cy) = at.unwrap_or((self.size.0 / 2., self.size.1 / 2.));
        let v = self.aim.unwrap_or(self.cam);
        let k = (v.k * f).clamp(0.05, 4.);
        self.glide(
            Cam {
                k,
                x: cx_ - (cx_ - v.x) / v.k * k,
                y: cy - (cy - v.y) / v.k * k,
            },
            true,
            cx,
        );
    }

    /// Glides to a node: from the atlas as it is, from the side closer.
    pub fn center(&mut self, id: &str, closer: bool, cx: &mut Context<Self>) {
        let (Some(at), (w, h)) = (self.m.live.get(id).copied(), self.size) else {
            return;
        };
        if w <= 0. {
            return;
        }
        let v = self.aim.unwrap_or(self.cam);
        let k = if closer { v.k.max(1.) } else { v.k };
        self.glide(
            Cam {
                k,
                x: w / 2. - at.x * k,
                y: h / 2. - at.y * k,
            },
            true,
            cx,
        );
    }

    /// A point on the window, in the graph's own units.
    fn to_world(&self, p: Point<Pixels>) -> Pt {
        let z = theme::zoom() as f64;
        pt(
            (((p.x - self.origin.x).as_f32() as f64) / z - self.cam.x) / self.cam.k,
            (((p.y - self.origin.y).as_f32() as f64) / z - self.cam.y) / self.cam.k,
        )
    }

    /// Where a node is on the window now.
    pub fn on_window(&self, id: &str) -> Option<Point<Pixels>> {
        let q = self.m.live.get(id)?;
        let z = theme::zoom() as f64;
        Some(point(
            px((self.origin.x.as_f32() as f64 + z * (self.cam.x + q.x * self.cam.k)) as f32),
            px((self.origin.y.as_f32() as f64 + z * (self.cam.y + q.y * self.cam.k)) as f32),
        ))
    }

    /// A press, a move or a release as the pointer makes them, for a scripted run (TREEFY_BENCH=tour).
    pub fn poke(&mut self, at: Point<Pixels>, what: u8, cx: &mut Context<Self>) {
        match what {
            0 => self.down(
                &MouseDownEvent {
                    button: MouseButton::Left,
                    position: at,
                    modifiers: Default::default(),
                    click_count: 1,
                    first_mouse: false,
                },
                cx,
            ),
            1 => self.moved(
                &MouseMoveEvent {
                    position: at,
                    pressed_button: self.press.as_ref().map(|_| MouseButton::Left),
                    modifiers: Default::default(),
                },
                true,
                cx,
            ),
            _ => self.up(
                &MouseUpEvent {
                    button: MouseButton::Left,
                    position: at,
                    modifiers: Default::default(),
                    click_count: 1,
                },
                cx,
            ),
        }
    }

    /// The node under a point of the window: its marker or its name, the one drawn last on top.
    fn node_at(&self, p: Point<Pixels>) -> Option<String> {
        let plan = self.plan.as_ref()?;
        let w = self.to_world(p);
        let look = look_of(self.shape, self.docs);
        self.shown.nodes.iter().rev().find_map(|n| {
            let q = self.m.live.get(&n.id)?;
            let l = plan.labels.get(&n.id)?;
            let (dx, dy) = (w.x - q.x, w.y - q.y);
            let hit = match (n.state == "hub", look) {
                (true, _) | (_, LOOK_CARD) => dx >= l.bx.x0 && dx <= l.bx.x1 && dy >= l.bx.y0 && dy <= l.bx.y1,
                (_, LOOK_STAR) => dx.hypot(dy) <= n.r.unwrap_or(16.) + 14. || in_text(l, dx, dy),
                _ => dx.hypot(dy) <= 14. || in_text(l, dx, dy),
            };
            hit.then(|| n.id.clone())
        })
    }

    // The pointer

    fn down(&mut self, e: &MouseDownEvent, cx: &mut Context<Self>) {
        self.tip = None;
        self.tip_task = None;
        if let Some(id) = self.node_at(e.position) {
            let Some(q) = self.m.live.get(&id).copied() else { return };
            let w = self.to_world(e.position);
            self.m.scale.entry(id.clone()).or_insert(REST);
            self.press = Some(Press {
                id,
                at: e.position,
                dx: w.x - q.x,
                dy: w.y - q.y,
                moved: false,
                clicks: e.click_count,
            });
            cx.emit(StageEvent::Hover(None, e.position));
        } else {
            self.pan = Some(Pan {
                at: e.position,
                cam: self.cam,
                moved: false,
            });
        }
        cx.notify();
    }

    fn moved(&mut self, e: &MouseMoveEvent, inside: bool, cx: &mut Context<Self>) {
        let z = theme::zoom() as f64;
        if let Some(d) = &mut self.pan {
            if !d.moved && ((e.position.x - d.at.x).as_f32().abs() + (e.position.y - d.at.y).as_f32().abs()) > 3. {
                d.moved = true;
            }
            self.aim = None;
            self.cam = Cam {
                x: d.cam.x + (e.position.x - d.at.x).as_f32() as f64 / z,
                y: d.cam.y + (e.position.y - d.at.y).as_f32() as f64 / z,
                ..self.cam
            };
            cx.notify();
            return;
        }
        let w = self.to_world(e.position);
        if let Some(d) = &mut self.press {
            if !d.moved {
                // A press that barely moves is still a press
                if (e.position.x - d.at.x).as_f32().hypot((e.position.y - d.at.y).as_f32()) < 4. {
                    return;
                }
                d.moved = true;
            }
            let (id, x, y) = (d.id.clone(), w.x - d.dx, w.y - d.dy);
            if let Some(s) = &mut self.m.sim
                && let Some(i) = self.m.ids.iter().position(|x| *x == id)
            {
                let b = &mut s.bodies[i];
                (b.x, b.y, b.fx, b.fy) = (x, y, Some(x), Some(y));
                // Its neighbours follow through the links while it's held
                if !cx.reduce_motion() {
                    s.target = 0.3;
                }
            }
            self.m.springs.remove(&id);
            self.m.live.insert(id, pt(x, y));
            cx.notify();
            return;
        }
        let at = if inside { self.node_at(e.position) } else { None };
        let changed = at != self.hover;
        if changed {
            if let Some(h) = &self.hover {
                self.m.scale.entry(h.clone()).or_insert(REST);
            }
            if let Some(h) = &at {
                self.m.scale.entry(h.clone()).or_insert(REST);
            }
            self.hover = at.clone();
            self.tip = None;
            // A PR's tip once the pointer rests on it, as a title shows
            self.tip_task = (!self.docs && at.is_some()).then(|| {
                let (id, p) = (at.clone().unwrap_or_default(), e.position);
                cx.spawn(async move |this, cx| {
                    cx.background_executor().timer(Duration::from_millis(600)).await;
                    this.update(cx, |this, cx| {
                        if this.hover.as_deref() == Some(&id) && this.press.is_none() {
                            this.tip = Some((id, p));
                            cx.notify();
                        }
                    })
                    .ok();
                })
            });
            cx.notify();
        }
        if self.docs && (at.is_some() || changed) {
            self.hover_at = e.position;
            cx.emit(StageEvent::Hover(at, e.position - self.origin));
        }
    }

    fn up(&mut self, e: &MouseUpEvent, cx: &mut Context<Self>) {
        if let Some(p) = self.pan.take() {
            if !p.moved {
                cx.emit(StageEvent::Background);
            }
            cx.notify();
            return;
        }
        let Some(d) = self.press.take() else { return };
        self.m.scale.entry(d.id.clone()).or_insert(REST);
        if !d.moved {
            cx.emit(StageEvent::Pick(d.id.clone()));
            if d.clicks >= 2 || e.click_count >= 2 {
                cx.emit(StageEvent::Open(d.id));
            }
            cx.notify();
            return;
        }
        // It stays where it's dropped, in every shape
        let Some(q) = self.m.live.get(&d.id).copied() else { return };
        self.pins.entry(self.shape).or_default().insert(d.id.clone(), q);
        self.m.pinned.insert(d.id.clone(), Instant::now());
        self.m.to.insert(d.id.clone(), q);
        if let Some(s) = &mut self.m.sim {
            s.target = 0.;
            if cx.reduce_motion() {
                while !graph::settled(s) {
                    graph::step(s);
                }
                for (i, id) in self.m.ids.iter().enumerate() {
                    self.m.live.insert(id.clone(), pt(s.bodies[i].x, s.bodies[i].y));
                }
            }
        }
        cx.notify();
    }

    fn wheel(&mut self, e: &ScrollEvent, cx: &mut Context<Self>) {
        let z = theme::zoom() as f64;
        // A wheel's notch as the browser's 100 px; a touchpad's pixels as they come
        let dy = match e.delta {
            gpui::ScrollDelta::Pixels(p) => p.y.as_f32() as f64,
            gpui::ScrollDelta::Lines(l) => l.y as f64 * 100.,
        };
        // GPUI's delta is the content's: down is negative, as the browser's deltaY is positive
        let at = (
            (e.position.x - self.origin.x).as_f32() as f64 / z,
            (e.position.y - self.origin.y).as_f32() as f64 / z,
        );
        self.zoom((dy * 0.0016).exp(), Some(at), cx);
    }

    /// Moves everything a frame on: the nodes along their springs, the force shape a tick, the view toward its aim, the marks' scales.
    /// Whether anything still moves.
    fn advance(&mut self, now: Instant, calm: bool) -> bool {
        let dt = self
            .m
            .last
            .map_or(1. / 60., |l| now.saturating_duration_since(l).as_secs_f32().min(0.05));
        self.m.last = Some(now);
        let mut busy = false;
        let held = self.press.as_ref().filter(|p| p.moved).map(|p| p.id.clone());
        if !self.m.springs.is_empty() {
            let to = &self.m.to;
            let live = &mut self.m.live;
            self.m.springs.retain(|id, s| {
                let Some(t) = to.get(id) else { return false };
                if calm || held.as_deref() == Some(id) {
                    live.insert(id.clone(), *t);
                    return false;
                }
                s[0] = GLIDE.step(s[0], t.x as f32, dt);
                s[1] = GLIDE.step(s[1], t.y as f32, dt);
                let done = GLIDE.is_settled(s[0], t.x as f32, 0.05) && GLIDE.is_settled(s[1], t.y as f32, 0.05);
                live.insert(id.clone(), if done { *t } else { pt(s[0].position as f64, s[1].position as f64) });
                !done
            });
            busy |= !self.m.springs.is_empty();
        }
        if let Some(s) = &mut self.m.sim
            && self.m.springs.is_empty()
            && !graph::settled(s)
        {
            if calm {
                while !graph::settled(s) {
                    graph::step(s);
                }
            } else {
                graph::step(s);
            }
            for (i, id) in self.m.ids.iter().enumerate() {
                self.m.live.insert(id.clone(), pt(s.bodies[i].x, s.bodies[i].y));
            }
            busy = true;
        }
        if let Some(a) = self.aim {
            let f = 1. - (-(dt as f64) * 1000. / 80.).exp();
            let c = self.cam;
            self.cam = Cam {
                k: c.k + (a.k - c.k) * f,
                x: c.x + (a.x - c.x) * f,
                y: c.y + (a.y - c.y) * f,
            };
            if (a.k - c.k).abs() < a.k * 1e-3 && (a.x - c.x).abs() < 0.5 && (a.y - c.y).abs() < 0.5 {
                self.cam = a;
                self.aim = None;
            }
            busy = true;
        }
        // A marker grows under the pointer and while held, gives under a press
        let (hover, press) = (self.hover.clone(), self.press.as_ref().map(|p| (p.id.clone(), p.moved)));
        let look = look_of(self.shape, self.docs);
        let shown = self.shown.clone();
        self.m.scale.retain(|id, s| {
            let hub = shown.index.get(id).is_some_and(|&i| shown.nodes[i].state == "hub");
            // As the stylesheet's rules fall: a dot grows, gives and grows more held; a star only grows; a hub grows and gives; a card a
            // little of each
            let (over, down, held) = match (hub, look) {
                (true, _) => (1.06, 0.95, 0.95),
                (_, LOOK_STAR) => (1.06, 1.06, 1.06),
                (_, LOOK_CARD) => (1.02, 0.98, 0.98),
                _ => (1.22, 0.88, 1.3),
            };
            let target = match &press {
                Some((p, true)) if p == id => held,
                Some((p, false)) if p == id => down,
                _ if hover.as_deref() == Some(id) => over,
                _ => 1.,
            };
            if calm {
                s.position = target;
                s.velocity = 0.;
            } else {
                *s = SNAP.step(*s, target, dt);
            }
            let done = SNAP.is_settled(*s, target, 0.002);
            if done {
                s.position = target;
            }
            busy |= !done;
            !(done && target == 1.)
        });
        busy
    }
}

const LOOK_DOT: u8 = 0;
const LOOK_CARD: u8 = 1;
const LOOK_STAR: u8 = 2;

fn look_of(shape: Shape, docs: bool) -> u8 {
    if shape == Shape::Lanes {
        LOOK_CARD
    } else if docs && matches!(shape, Shape::Radial | Shape::Force) {
        LOOK_STAR
    } else {
        LOOK_DOT
    }
}

/// Whether a point near a node lies on its name or second line.
fn in_text(l: &graph::Label, dx: f64, dy: f64) -> bool {
    dx >= l.bx.x0 && dx <= l.bx.x1 && dy >= l.y.min(l.sy) - 12. && dy <= l.y.max(l.sy) + 4.
}

/// The stage's backdrop: the page's colour, a soft glow of the accent in its middle and a grid of dots fading out to its edges. It draws
/// again only when the stage changes size or the theme changes.
pub struct Backdrop;

impl Render for Backdrop {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        canvas(
            |_, _, _| {},
            move |b, _, window, _| {
                window.paint_quad(gpui::fill(b, t.bg));
                let (w, h) = (b.size.width.as_f32(), b.size.height.as_f32());
                let c = b.center();
                // ellipse 60% 60%, the accent's soft fill to nothing at 70% of it: opaque rings, outside in, each the colour the gradient
                // has there over the page, so no layer's rounding to 8 bits tints it
                let n = 48;
                let a = t.accent_soft.a;
                let solid = Hsla { a: 1., ..t.accent_soft };
                for i in (1..=n).rev() {
                    let f = 0.7 * i as f32 / n as f32;
                    let here = theme::mix(solid, t.bg, a * (1. - (i as f32 - 0.5) / n as f32));
                    let (rx, ry) = (0.6 * w * f, 0.6 * h * f);
                    let mut p = PathBuilder::fill();
                    p.move_to(point(c.x + px(rx), c.y));
                    p.arc_to(point(px(rx), px(ry)), px(0.), false, true, point(c.x - px(rx), c.y));
                    p.arc_to(point(px(rx), px(ry)), px(0.), false, true, point(c.x + px(rx), c.y));
                    p.close();
                    if let Ok(p) = p.build() {
                        window.paint_path(p, here);
                    }
                }
                // Dots 22 px apart, 1.2 px, whole to 40% of an ellipse 80% 80%, gone by 85%
                let step = 22. * theme::zoom();
                let r = 1.2 * theme::zoom();
                let (mut y, mut quads) = (b.origin.y.as_f32() + step / 2., 0);
                while y < b.origin.y.as_f32() + h {
                    let mut x = b.origin.x.as_f32() + step / 2.;
                    while x < b.origin.x.as_f32() + w {
                        let d = (((x - c.x.as_f32()) / (0.8 * w)).powi(2) + ((y - c.y.as_f32()) / (0.8 * h)).powi(2)).sqrt();
                        let m = ((0.85 - d) / 0.45).clamp(0., 1.);
                        if m > 0. {
                            window.paint_quad(
                                gpui::fill(
                                    Bounds::centered_at(point(px(x), px(y)), size(px(2. * r), px(2. * r))),
                                    theme::fade(t.grid, m),
                                )
                                .corner_radii(px(r)),
                            );
                            quads += 1;
                        }
                        x += step;
                    }
                    y += step;
                }
                let _ = quads;
            },
        )
        .size_full()
    }
}

/// The stage's colour under a point of it: the page's, with the glow its middle has.
fn under(t: &Theme, b: &Bounds<Pixels>, p: Point<Pixels>) -> Hsla {
    let c = b.center();
    let d = (((p.x - c.x).as_f32() / (0.6 * b.size.width.as_f32())).powi(2)
        + ((p.y - c.y).as_f32() / (0.6 * b.size.height.as_f32())).powi(2))
    .sqrt();
    let a = t.accent_soft.a * (1. - d / 0.7).clamp(0., 1.);
    theme::mix(Hsla { a: 1., ..t.accent_soft }, t.bg, a)
}

/// The world to the window: a scale and an offset.
#[derive(Clone, Copy)]
struct Xf {
    s: f32,
    tx: f32,
    ty: f32,
}

impl Xf {
    fn p(&self, q: Pt) -> Point<Pixels> {
        point(px(self.tx + q.x as f32 * self.s), px(self.ty + q.y as f32 * self.s))
    }
    fn at(&self, x: f64, y: f64) -> Point<Pixels> {
        self.p(pt(x, y))
    }
    fn l(&self, v: f64) -> f32 {
        v as f32 * self.s
    }
}

/// Strokes drawn as one path each: by colour, width, dashes and caps.
#[derive(Default)]
struct Strokes {
    paths: Vec<((u32, u32, u32, bool), Hsla, f32, Vec<f32>, PathBuilder)>,
}

impl Strokes {
    fn get(&mut self, color: Hsla, width: f32, dash: &[f32], round: bool) -> &mut PathBuilder {
        let rgba = gpui::Rgba::from(color);
        let key = (
            ((rgba.r * 255.) as u32) << 24 | ((rgba.g * 255.) as u32) << 16 | ((rgba.b * 255.) as u32) << 8 | (rgba.a * 255.) as u32,
            width.to_bits(),
            dash.iter().fold(0u32, |h, d| h.wrapping_mul(31).wrapping_add(d.to_bits())),
            round,
        );
        let i = match self.paths.iter().position(|p| p.0 == key) {
            Some(i) => i,
            None => {
                let mut b = PathBuilder::stroke(px(width)).with_style(PathStyle::Stroke(StrokeOptions {
                    line_width: width,
                    line_cap: if round { LineCap::Round } else { LineCap::Butt },
                    line_join: if round { LineJoin::Round } else { LineJoin::Miter },
                    miter_limit: 4.,
                }));
                if !dash.is_empty() {
                    b = b.dash_array(&dash.iter().map(|d| px(*d)).collect::<Vec<_>>());
                }
                self.paths.push((key, color, width, dash.to_vec(), b));
                self.paths.len() - 1
            }
        };
        &mut self.paths[i].4
    }

    fn paint(self, window: &mut Window) {
        for (_, color, _, _, b) in self.paths {
            if let Ok(p) = b.build() {
                window.paint_path(p, color);
            }
        }
    }
}

/// Fills drawn as one path each, by colour.
#[derive(Default)]
struct Fills {
    paths: Vec<(Hsla, PathBuilder)>,
}

impl Fills {
    fn get(&mut self, color: Hsla) -> &mut PathBuilder {
        let i = match self.paths.iter().position(|p| p.0 == color) {
            Some(i) => i,
            None => {
                self.paths.push((
                    color,
                    PathBuilder::fill().with_style(PathStyle::Fill(FillOptions {
                        fill_rule: FillRule::NonZero,
                    })),
                ));
                self.paths.len() - 1
            }
        };
        &mut self.paths[i].1
    }
    fn paint(self, window: &mut Window) {
        for (color, b) in self.paths {
            if let Ok(p) = b.build() {
                window.paint_path(p, color);
            }
        }
    }
}

/// A circle's outline as a path, for a dashed ring.
pub(crate) fn circle(b: &mut PathBuilder, c: Point<Pixels>, r: f32) {
    b.move_to(point(c.x + px(r), c.y));
    b.arc_to(point(px(r), px(r)), px(0.), false, true, point(c.x - px(r), c.y));
    b.arc_to(point(px(r), px(r)), px(0.), false, true, point(c.x + px(r), c.y));
    b.close();
}

fn rrect(b: &mut PathBuilder, x0: f32, y0: f32, x1: f32, y1: f32, r: f32) {
    let r = r.min((x1 - x0) / 2.).min((y1 - y0) / 2.).max(0.);
    b.move_to(point(px(x0 + r), px(y0)));
    b.line_to(point(px(x1 - r), px(y0)));
    b.arc_to(point(px(r), px(r)), px(0.), false, true, point(px(x1), px(y0 + r)));
    b.line_to(point(px(x1), px(y1 - r)));
    b.arc_to(point(px(r), px(r)), px(0.), false, true, point(px(x1 - r), px(y1)));
    b.line_to(point(px(x0 + r), px(y1)));
    b.arc_to(point(px(r), px(r)), px(0.), false, true, point(px(x0), px(y1 - r)));
    b.line_to(point(px(x0), px(y0 + r)));
    b.arc_to(point(px(r), px(r)), px(0.), false, true, point(px(x0 + r), px(y0)));
    b.close();
}

/// A disc with an edge, the edge centred on its radius as SVG strokes one.
pub(crate) fn disc(window: &mut Window, c: Point<Pixels>, r: f32, fill: Hsla, edge: Option<(f32, Hsla)>) {
    let (w, color) = edge.unwrap_or((0., gpui::transparent_black()));
    let outer = r + w / 2.;
    window.paint_quad(quad(
        Bounds::centered_at(c, size(px(2. * outer), px(2. * outer))),
        px(outer),
        fill,
        px(w),
        color,
        gpui::BorderStyle::Solid,
    ));
}

/// A path the shapes draw, from the world to the window.
fn trace(b: &mut PathBuilder, d: &[Seg], xf: &Xf) {
    let (mut x, mut y) = (0f64, 0f64);
    for s in d {
        match *s {
            Seg::M(a, c) => {
                (x, y) = (a, c);
                b.move_to(xf.at(x, y));
            }
            Seg::H(a) => {
                x = a;
                b.line_to(xf.at(x, y));
            }
            Seg::C(x1, y1, x2, y2, x3, y3) => {
                b.cubic_bezier_to(xf.at(x3, y3), xf.at(x1, y1), xf.at(x2, y2));
                (x, y) = (x3, y3);
            }
            Seg::Stop => {
                x += 26.;
                b.line_to(xf.at(x, y));
                y -= 7.;
                b.move_to(xf.at(x, y));
                y += 14.;
                b.line_to(xf.at(x, y));
            }
        }
    }
}

/// A line between two places as a shape draws it: what hangs from what straight, a hub's spokes too, cards on one row edge to edge,
/// the rest bent away from the straight line, so lines that share ends don't hide each other; an arrow stops at the marker it points
/// to. Its end and the direction it arrives in, for the arrowhead.
fn edge_path(shape: Shape, e: &GEdge, a: Pt, b: Pt, card: (f64, f64)) -> (Vec<(Pt, Option<Pt>)>, Pt, Pt) {
    let straight = e.kind == EdgeKind::Base || (matches!(e.kind, EdgeKind::Stack | EdgeKind::Tree) && shape != Shape::Islands);
    if shape == Shape::Lanes && straight && (a.y - b.y).abs() < 1. {
        let s = if b.x - a.x == 0. { 1. } else { (b.x - a.x).signum() };
        let (p, q) = (pt(a.x + s * card.0 / 2., a.y), pt(b.x - s * card.0 / 2., b.y));
        return (vec![(p, None), (q, None)], q, p);
    }
    let cut = if matches!(e.kind, EdgeKind::Stack | EdgeKind::Link) {
        if shape == Shape::Lanes { card.1 / 2. + 2. } else { 11. }
    } else {
        0.
    };
    let to = |from: Pt| {
        let d = (b.x - from.x).hypot(b.y - from.y);
        let d = if d == 0. { 1. } else { d };
        pt(b.x - (b.x - from.x) / d * cut, b.y - (b.y - from.y) / d * cut)
    };
    if straight {
        let q = to(a);
        return (vec![(a, None), (q, None)], q, a);
    }
    let c = pt((a.x + b.x) / 2. - (b.y - a.y) * 0.18, (a.y + b.y) / 2. + (b.x - a.x) * 0.18);
    let q = to(c);
    (vec![(a, None), (q, Some(c))], q, c)
}

/// What a frame draws: the plan and the graph, where each node is, the view, and what's picked and lit.
struct Frame {
    t: Theme,
    docs: bool,
    shape: Shape,
    plan: Arc<Plan>,
    shown: Arc<Shown>,
    live: HashMap<String, Pt>,
    cam: Cam,
    sel: Option<String>,
    near: Option<Arc<HashSet<String>>>,
    news: HashSet<String>,
    hover: Option<String>,
    held: Option<String>,
    pins: HashMap<String, Pt>,
    scale: HashMap<String, f32>,
    born: HashMap<String, (Instant, u8)>,
    marks: HashMap<String, [Option<Instant>; 3]>,
    pinned: HashMap<String, Instant>,
    halo: Option<(String, Instant)>,
    edges: HashMap<(EdgeKind, String, String), Instant>,
    ground: Option<Instant>,
    now: Instant,
    calm: bool,
}

/// Paints a text as the atlas sets it, from its baseline at a world point by its anchor; with a halo of the stage's colour behind it.
/// Shaped once at its own size, its glyphs drawn at the view's: a zoom reshapes nothing.
#[allow(clippy::too_many_arguments)]
fn words(window: &mut Window, s: &str, f: Font, at: Pt, anchor: Align, color: Hsla, halo: Option<Hsla>, xf: &Xf) {
    if s.is_empty() || color.a <= 0.01 {
        return;
    }
    let (_, _, size_, spacing, upper) = spec(f);
    let text: SharedString = if upper { s.to_uppercase().into() } else { s.to_string().into() };
    let font = gfont(f);
    let run = TextRun {
        len: text.len(),
        font,
        color,
        background_color: None,
        underline: None,
        strikethrough: None,
    };
    let layout = window.text_system().layout_line(text.clone(), px(size_), &[run], None);
    let n = text.chars().count() as f32;
    let w = layout.width.as_f32() + spacing * n;
    let x0 = match anchor {
        Align::Start => at.x as f32,
        Align::Middle => at.x as f32 - w / 2.,
        Align::End => at.x as f32 - w,
    };
    let s_ = xf.s;
    // Glyphs drawn at sizes a twentieth of an octave apart, so a zoom gliding reuses each size's rasters frame after frame; where
    // they sit stays exact
    let fs = 2f32.powf((size_ * s_).log2().mul_add(20., 0.).round() / 20.);
    if fs < 1.5 {
        return;
    }
    if let Some(h) = halo {
        let (a, d) = (layout.ascent.as_f32(), layout.descent.as_f32());
        let o = xf.at(x0 as f64 - 1.5, at.y - a as f64 * 0.78 - 1.5);
        let e = xf.at((x0 + w) as f64 + 1.5, at.y + d as f64 * 0.5 + 1.5);
        window.paint_quad(
            gpui::fill(
                Bounds::from_corners(o, e),
                Hsla {
                    a: h.a * color.a.min(1.),
                    ..h
                },
            )
            .corner_radii(px(2. * s_)),
        );
    }
    let ascii = text.is_ascii();
    for r in &layout.runs {
        for g in &r.glyphs {
            let i = if ascii { g.index } else { text[..g.index].chars().count() } as f32;
            let o = xf.at(
                (x0 + g.position.x.as_f32() + spacing * i) as f64,
                at.y + g.position.y.as_f32() as f64,
            );
            if g.is_emoji {
                let _ = window.paint_emoji(o, r.font_id, g.id, px(fs));
            } else {
                let _ = window.paint_glyph(o, r.font_id, g.id, px(fs), color);
            }
        }
    }
}

/// A PR's marker or a doc's square, as views/graph.rs places them: a doc's part in a change; a PR's state as the shape and fill in a ring
/// of its line's colour, a red ring when it conflicts, its checks' glyph, an amber mark when its parent moved on. `pop` scales each
/// mark in as it comes; `k` is the marker's own scale, at the window's pixels per world unit.
#[allow(clippy::too_many_arguments)]
pub fn marker(
    window: &mut Window,
    n: &GNode,
    docs: bool,
    c: Point<Pixels>,
    k: f32,
    alpha: f32,
    sel: bool,
    pops: [f32; 3],
    t: &Theme,
    pulse: f32,
) {
    let f = |c: Hsla| theme::fade(c, alpha);
    let at = |x: f32, y: f32| point(c.x + px(x * k), c.y + px(y * k));
    if docs {
        let (fill, edge, w) = match n.state.as_str() {
            "root" => (t.fg, t.fg, 1.5),
            "chg" => (t.amber_fill, t.amber_fill, 1.5),
            "lit" => (t.surface, t.amber_fill, 2.),
            "loose" => (t.surface, t.red, 1.5),
            _ => (t.surface, t.fg3, 1.5),
        };
        let (edge, w) = if sel { (t.accent, 3.) } else { (edge, w) };
        let (x0, y0, x1, y1) = (
            c.x.as_f32() - 6. * k,
            c.y.as_f32() - 6. * k,
            c.x.as_f32() + 6. * k,
            c.y.as_f32() + 6. * k,
        );
        let mut b = PathBuilder::fill();
        rrect(&mut b, x0, y0, x1, y1, 3. * k);
        if let Ok(p) = b.build() {
            window.paint_path(p, f(fill));
        }
        let mut s = PathBuilder::stroke(px(w * k));
        if n.state == "loose" && !sel {
            s = s.dash_array(&[px(2. * k), px(2. * k)]);
        }
        rrect(&mut s, x0, y0, x1, y1, 3. * k);
        if let Ok(p) = s.build() {
            window.paint_path(p, f(edge));
        }
        return;
    }
    let m = n.marks.clone().unwrap_or_default();
    let hue = n.hue.map_or(t.fg3, |h| t.lines[h % 7]);
    let pr = |s: &str| match s {
        "open" => t.green,
        "draft" => t.fg3,
        "local" => t.accent,
        "merged" => t.purple,
        "closed" => t.red,
        _ => t.green,
    };
    if m.clash && pops[0] > 0. {
        let p = ease_bounce(pops[0]);
        let r = (0.3 + 0.7 * p) * 11.5 * k;
        let mut s = PathBuilder::stroke(px(1.8 * k));
        circle(&mut s, c, r);
        if let Ok(path) = s.build() {
            window.paint_path(path, f(theme::fade(t.red, p.min(1.))));
        }
    }
    disc(window, c, 8. * k, f(t.surface), Some(((if sel { 3. } else { 2.4 }) * k, f(hue))));
    match n.state.as_str() {
        "draft" => {
            let mut s = PathBuilder::stroke(px(1.4 * k)).dash_array(&[px(1.6 * k), px(1.4 * k)]);
            circle(&mut s, c, 4.6 * k);
            if let Ok(p) = s.build() {
                window.paint_path(p, f(pr("draft")));
            }
        }
        "local" => disc(window, c, 4.6 * k, gpui::transparent_black(), Some((1.8 * k, f(pr("local"))))),
        "closed" => {}
        s => disc(window, c, 4.6 * k, f(pr(s)), None),
    }
    let ink = |window: &mut Window, pts: &[&[(f32, f32)]], w: f32, color: Hsla| {
        let mut s = PathBuilder::stroke(px(w * k)).with_style(PathStyle::Stroke(StrokeOptions {
            line_width: w * k,
            line_cap: LineCap::Round,
            line_join: LineJoin::Round,
            miter_limit: 4.,
        }));
        for line in pts {
            for (i, (x, y)) in line.iter().enumerate() {
                if i == 0 {
                    s.move_to(at(*x, *y));
                } else {
                    s.line_to(at(*x, *y));
                }
            }
        }
        if let Ok(p) = s.build() {
            window.paint_path(p, color);
        }
    };
    if n.state == "merged" {
        ink(window, &[&[(-2.4, 0.1), (-0.7, 1.8), (2.5, -1.7)]], 1.5, f(gpui::white()));
    }
    if n.state == "closed" {
        ink(
            window,
            &[&[(-2.2, -2.2), (2.2, 2.2)], &[(2.2, -2.2), (-2.2, 2.2)]],
            1.8,
            f(pr("closed")),
        );
    }
    if m.restack && pops[2] > 0. {
        let p = ease_bounce(pops[2]);
        let (o, kk) = (at(-7.2, 6.8), (0.3 + 0.7 * p) * k);
        let a = theme::fade(gpui::white(), p.min(1.) * alpha);
        disc(
            window,
            o,
            4. * kk,
            f(theme::fade(t.amber_fill, p.min(1.))),
            Some((1.4 * kk, f(t.surface))),
        );
        let mut s = PathBuilder::stroke(px(1.4 * kk)).with_style(PathStyle::Stroke(StrokeOptions {
            line_width: 1.4 * kk,
            line_cap: LineCap::Round,
            line_join: LineJoin::Round,
            miter_limit: 4.,
        }));
        let q = |x: f32, y: f32| point(o.x + px(x * kk), o.y + px(y * kk));
        s.move_to(q(-1.9, 0.3));
        s.arc_to(point(px(1.9 * kk), px(1.9 * kk)), px(0.), true, true, q(0.4, 1.85));
        s.move_to(q(-1.9, 0.3));
        s.line_to(q(-2.3, -1.3));
        s.move_to(q(-1.9, 0.3));
        s.line_to(q(-0.4, -0.2));
        if let Ok(p) = s.build() {
            window.paint_path(p, a);
        }
    }
    if let Some(ch) = m.checks.filter(|_| pops[1] > 0.) {
        let p = ease_bounce(pops[1]);
        let (o, kk) = (at(7.2, 6.8), (0.3 + 0.7 * p) * k);
        let fill = match ch {
            Checks::Pass => t.green,
            Checks::Fail => t.red,
            Checks::Pending => t.amber_fill,
        };
        disc(window, o, 4.2 * kk, f(theme::fade(fill, p.min(1.))), Some((1.4 * kk, f(t.surface))));
        let white = theme::fade(gpui::white(), p.min(1.) * alpha);
        let q = |x: f32, y: f32| (x * kk / k, y * kk / k);
        let rel = |x: f32, y: f32| {
            let (a, b) = q(x, y);
            (a + 7.2, b + 6.8)
        };
        match ch {
            Checks::Pass => ink(window, &[&[rel(-1.9, 0.1), rel(-0.5, 1.5), rel(2., -1.3)]], 1.4 * kk / k, white),
            Checks::Fail => ink(
                window,
                &[&[rel(-1.5, -1.5), rel(1.5, 1.5)], &[rel(1.5, -1.5), rel(-1.5, 1.5)]],
                1.4 * kk / k,
                white,
            ),
            Checks::Pending => disc(window, o, 1.6 * kk, theme::fade(white, 1. - 0.45 * pulse), None),
        }
    }
}

/// The tree doc's glyph, a root and two branches, 14 px across at `k`.
pub(crate) fn glyph(window: &mut Window, c: Point<Pixels>, k: f32, color: Hsla) {
    let s = 14. / 24. * k;
    let at = |x: f32, y: f32| point(c.x + px((x - 12.) * s), c.y + px((y - 12.) * s));
    let mut b = PathBuilder::stroke(px(2. * s)).with_style(PathStyle::Stroke(StrokeOptions {
        line_width: 2. * s,
        line_cap: LineCap::Round,
        line_join: LineJoin::Round,
        miter_limit: 4.,
    }));
    b.move_to(at(5., 4.));
    b.line_to(at(5., 20.));
    b.move_to(at(5., 9.));
    b.line_to(at(12., 9.));
    b.move_to(at(5., 16.));
    b.line_to(at(12., 16.));
    circle(&mut b, at(15., 9.), 2.2 * s);
    circle(&mut b, at(15., 16.), 2.2 * s);
    if let Ok(p) = b.build() {
        window.paint_path(p, color);
    }
}

/// Paints a frame of the graph.
fn paint(f: &Frame, bounds: Bounds<Pixels>, window: &mut Window) {
    let t = &f.t;
    let z = theme::zoom();
    let xf = Xf {
        s: z * f.cam.k as f32,
        tx: bounds.origin.x.as_f32() + z * f.cam.x as f32,
        ty: bounds.origin.y.as_f32() + z * f.cam.y as f32,
    };
    let p = &f.plan;
    let at = |id: &str| f.live.get(id).copied();
    let hovering = f.hover.as_ref().filter(|h| p.pos.contains_key(*h));
    let bright: Option<HashSet<String>> = match hovering {
        Some(h) => {
            let mut s: HashSet<String> = f.shown.around.get(h).cloned().unwrap_or_default();
            s.insert(h.clone());
            Some(s)
        }
        None => f.near.as_deref().cloned(),
    };
    let lead = hovering.cloned().or_else(|| f.near.as_ref().and(f.sel.clone()));
    let hue_of = |id: &str| f.shown.index.get(id).and_then(|&i| f.shown.nodes[i].hue);
    // What's on the stage, give or take a node's reach
    let (vx0, vy0, vx1, vy1) = {
        let a = (
            ((bounds.origin.x.as_f32() - xf.tx) / xf.s) as f64,
            ((bounds.origin.y.as_f32() - xf.ty) / xf.s) as f64,
        );
        let b = (
            ((bounds.origin.x.as_f32() + bounds.size.width.as_f32() - xf.tx) / xf.s) as f64,
            ((bounds.origin.y.as_f32() + bounds.size.height.as_f32() - xf.ty) / xf.s) as f64,
        );
        (a.0, a.1, b.0, b.1)
    };
    let seen = |q: Pt, l: &graph::Label| {
        q.x + l.bx.x1 >= vx0 - 20. && q.x + l.bx.x0 <= vx1 + 20. && q.y + l.bx.y1 >= vy0 - 20. && q.y + l.bx.y0 <= vy1 + 20.
    };
    let look = look_of(f.shape, f.docs);
    let ground_a = f.ground.map_or(1., |g| ease(phase(g, 0., 0.4, f.now, f.calm)));
    // A doc's line in metro takes the page's quieter edge; a PR's line its colour, quieter once merged or closed
    // In three layers, the ground, then the lines between nodes, then the nodes: each layer's quads, paths and glyphs drawn in turn
    window.paint_layer(|window| {
        let mut strokes = Strokes::default();
        let mut fills = Fills::default();
        let mut labels: Vec<(String, Pt, Align, Font, bool)> = vec![];
        for g in &p.ground {
            match g.kind {
                GroundKind::Lane => {
                    let (x, y, w, h) = (g.x.unwrap_or(0.), g.y.unwrap_or(0.), g.w.unwrap_or(0.), g.h.unwrap_or(0.));
                    let (o, e) = (xf.at(x, y), xf.at(x + w, y + h));
                    rrect(
                        fills.get(theme::fade(t.fg, 0.03 * ground_a)),
                        o.x.as_f32(),
                        o.y.as_f32(),
                        e.x.as_f32(),
                        e.y.as_f32(),
                        xf.l(14.),
                    );
                    rrect(
                        strokes.get(theme::fade(t.border, ground_a), 1., &[], false),
                        o.x.as_f32(),
                        o.y.as_f32(),
                        e.x.as_f32(),
                        e.y.as_f32(),
                        xf.l(14.),
                    );
                    labels.push((
                        g.label.clone().unwrap_or_default(),
                        pt(g.lx.unwrap_or(0.), g.ly.unwrap_or(0.)),
                        Align::Start,
                        Font::Label,
                        true,
                    ));
                }
                GroundKind::Island => {
                    let c = xf.at(g.cx.unwrap_or(0.), g.cy.unwrap_or(0.));
                    let r = xf.l(g.r.unwrap_or(0.));
                    circle(fills.get(theme::fade(t.accent, 0.05 * ground_a)), c, r);
                    circle(
                        strokes.get(theme::fade(theme::mix(t.accent, t.border, 0.3), ground_a), 1., &[4., 6.], false),
                        c,
                        r,
                    );
                    labels.push((
                        g.label.clone().unwrap_or_default(),
                        pt(g.lx.unwrap_or(0.), g.ly.unwrap_or(0.)),
                        Align::Middle,
                        Font::Label,
                        true,
                    ));
                }
                GroundKind::Ring => {
                    let c = xf.at(g.cx.unwrap_or(0.), g.cy.unwrap_or(0.));
                    let r = xf.l(g.r.unwrap_or(0.));
                    if let Some(l) = &g.label {
                        circle(fills.get(theme::fade(t.surface, ground_a)), c, r);
                        circle(strokes.get(theme::fade(t.fg3, ground_a), 1., &[], false), c, r);
                        labels.push((l.clone(), pt(0., 4.), Align::Middle, Font::Label, false));
                    } else {
                        circle(strokes.get(theme::fade(t.border, ground_a), 1., &[2., 6.], false), c, r);
                    }
                }
                GroundKind::Trunk => {
                    if let Some(d) = &g.d {
                        trace(strokes.get(theme::fade(t.fg3, 0.5 * ground_a), 4. * xf.s, &[], true), d, &xf);
                    }
                    labels.push((
                        g.label.clone().unwrap_or_default(),
                        pt(g.lx.unwrap_or(0.), g.ly.unwrap_or(0.)),
                        Align::Start,
                        Font::Label,
                        true,
                    ));
                }
                GroundKind::Line | GroundKind::Join => {
                    // Metro's lines through where their stations are now
                    let Some(d) = graph::track(g, &at) else { continue };
                    let state = g.state.as_deref().unwrap_or("");
                    let hue = g.at.as_deref().and_then(hue_of);
                    let (color, alpha) = match hue {
                        Some(h) => (
                            t.lines[h % 7],
                            match state {
                                "merged" => 0.6,
                                "closed" => 0.4,
                                _ => 1.,
                            },
                        ),
                        None => match state {
                            "open" => (t.green, 1.),
                            "draft" => (t.fg3, 1.),
                            "local" => (t.accent, 1.),
                            "merged" => (t.purple, 1.),
                            "closed" => (t.red, 0.7),
                            "plain" | "lit" | "root" | "chg" => (t.border2, 1.),
                            _ => (t.fg3, 1.),
                        },
                    };
                    let dash: &[f32] = if state == "draft" { &[2. * xf.s, 6. * xf.s] } else { &[] };
                    trace(strokes.get(theme::fade(color, alpha * ground_a), 3. * xf.s, dash, true), &d, &xf);
                }
            }
        }
        fills.paint(window);
        strokes.paint(window);
        // The ground's names, on their halo
        let ga = ground_a;
        for (l, q, a, font, halo) in labels {
            let h = halo.then(|| under(t, &bounds, xf.p(q)));
            words(window, &l, font, q, a, theme::fade(t.fg3, ga), h, &xf);
        }
    });
    window.paint_layer(|window| {
        // The lines between nodes
        // A lit line flows on, 28 px each 1.1 s, toward the change
        let flow = if f.calm { 0. } else { epoch_secs() % 1.1 / 1.1 };
        let mut strokes = Strokes::default();
        let mut heads: Vec<(Pt, Pt, f32, Hsla)> = vec![];
        for &ei in &f.shown.drawn {
            let e = &f.shown.edges[ei];
            let (Some(a), Some(b)) = (at(&e.from), at(&e.to)) else { continue };
            let on = bright.as_ref().is_some_and(|s| s.contains(&e.from) && s.contains(&e.to));
            let hot = on && lead.as_ref().is_some_and(|l| *l == e.from || *l == e.to);
            let dim = bright.is_some() && !on;
            let born = f
                .edges
                .get(&(e.kind, e.from.clone(), e.to.clone()))
                .map_or(1., |b| ease(phase(*b, 0., 0.5, f.now, f.calm)));
            let hue = if matches!(e.kind, EdgeKind::Stack | EdgeKind::Base) {
                hue_of(&e.to)
            } else {
                None
            };
            let stars = look == LOOK_STAR;
            let (mut color, mut width, mut dash, mut round): (Hsla, f32, Vec<f32>, bool) = (t.border2, 1.4, vec![], false);
            match e.kind {
                EdgeKind::Tree | EdgeKind::Stack => (color, width) = (t.fg3, 1.6),
                EdgeKind::Mention => (color, dash) = (t.amber_fill, vec![5., 5.]),
                EdgeKind::Link => (color, width, dash, round) = (t.accent, 2.2, vec![1.5, 5.], true),
                EdgeKind::Cross => (color, dash) = (t.fg3, vec![3., 5.]),
                EdgeKind::Base => width = 1.2,
            }
            if stars && e.kind == EdgeKind::Tree && !e.lit && !hot {
                (color, width) = (t.border2, 1.2);
            }
            if e.lit {
                (color, width, dash) = (t.accent, 1.8, vec![6., 8.]);
            }
            if hot {
                (color, width) = (t.accent, 2.2);
            }
            if let Some(h) = hue {
                color = t.lines[h % 7];
                if hot {
                    width = 2.6;
                }
            }
            if e.kind == EdgeKind::Base {
                width = if hot { 2. } else { 1.2 };
            }
            // The stylesheet's cascade: a pick dims every line not its own; a hover dims all but a hub's spokes, which stay quiet
            let alpha = if !hovering.is_some() && dim {
                0.28
            } else if e.kind == EdgeKind::Base {
                if hot { 1. } else { 0.45 }
            } else if dim {
                0.1
            } else if e.kind == EdgeKind::Cross {
                0.6
            } else {
                1.
            };
            let color = theme::fade(color, alpha * born);
            let (pts, end, from) = edge_path(f.shape, e, a, b, p.card);
            let w = width * xf.s;
            let dash: Vec<f32> = dash.iter().map(|d| d * xf.s).collect();
            let dash = if e.lit {
                let total: f32 = dash.iter().sum();
                flowed(&dash, total - (28. * xf.s * flow).rem_euclid(total))
            } else {
                dash
            };
            let b_ = strokes.get(color, w, &dash, round);
            b_.move_to(xf.p(pts[0].0));
            match pts[1].1 {
                Some(c) => b_.curve_to(xf.p(pts[1].0), xf.p(c)),
                None => b_.line_to(xf.p(pts[1].0)),
            }
            if matches!(e.kind, EdgeKind::Stack | EdgeKind::Link) {
                heads.push((end, from, w, color));
            }
        }
        strokes.paint(window);
        // Arrowheads: 7 strokes wide, their tip a stroke's 0.7 past the line's end
        let mut fills = Fills::default();
        for (end, from, w, color) in heads {
            let (dx, dy) = ((end.x - from.x) as f32, (end.y - from.y) as f32);
            let d = dx.hypot(dy).max(1e-3);
            let (ux, uy) = (dx / d, dy / d);
            let e = xf.p(end);
            let u = 0.7 * w;
            let tip = point(e.x + px(ux * u), e.y + px(uy * u));
            let back = point(e.x - px(ux * 9. * u), e.y - px(uy * 9. * u));
            let b = fills.get(color);
            b.move_to(tip);
            b.line_to(point(back.x - px(uy * 5. * u), back.y + px(ux * 5. * u)));
            b.line_to(point(back.x + px(uy * 5. * u), back.y - px(ux * 5. * u)));
            b.close();
        }
        fills.paint(window);
    });
    window.paint_layer(|window| {
        // The nodes
        // Far out, second lines fade, then names: each over a short span of the zoom around where the web app switches them
        // (k 0.5 and 0.3), as its 0.2 s fade does while a zoom passes
        let name_f = ((f.cam.k - 0.27) / 0.06).clamp(0., 1.) as f32;
        let sub_f = ((f.cam.k - 0.47) / 0.06).clamp(0., 1.) as f32;
        let pulse = if f.calm {
            0.
        } else {
            ((epoch_secs() % 1.2) / 1.2 * std::f32::consts::TAU).sin() * 0.5 + 0.5
        };
        for (i, n) in f.shown.nodes.iter().enumerate() {
            let (Some(q), Some(l)) = (at(&n.id), p.labels.get(&n.id)) else {
                continue;
            };
            if !seen(q, l) && f.held.as_deref() != Some(&n.id) {
                continue;
            }
            let _ = i;
            let lk = if n.state == "hub" { 3 } else { look };
            let sel = f.sel.as_deref() == Some(&n.id);
            let dim = bright.as_ref().is_some_and(|s| !s.contains(&n.id));
            let alpha = if !dim {
                1.
            } else if hovering.is_some() {
                if sel { 0.6 } else { 0.22 }
            } else {
                0.5
            };
            let pop = f.born.get(&n.id).map_or(1., |(b, _)| phase(*b, 0., 0.42, f.now, f.calm));
            let pe = ease_out(pop);
            let alpha = alpha * pe.clamp(0., 1.);
            if alpha <= 0.005 {
                continue;
            }
            let grow = 0.35 + 0.65 * pe;
            let mk = f.scale.get(&n.id).copied().unwrap_or(1.);
            let c = xf.p(q);
            let k = xf.s * grow;
            // Its pin: a dashed ring around it, popping in from wider
            if f.pins.contains_key(&n.id) {
                let pp = f.pinned.get(&n.id).map_or(1., |b| ease_bounce(phase(*b, 0., 0.35, f.now, f.calm)));
                let sc = 1.5 - 0.5 * pp;
                let mut s = PathBuilder::stroke(px(1.5 * xf.s)).dash_array(&[px(2. * xf.s), px(3. * xf.s)]);
                if lk == LOOK_CARD || lk == 3 {
                    let (bw, bh) = (l.bx.x1 - l.bx.x0, l.bx.y1 - l.bx.y0);
                    let rx = if lk == LOOK_CARD { 14. } else { bh / 2. + 5. };
                    let o = xf.at(q.x + (l.bx.x0 - 5.) * sc as f64, q.y + (l.bx.y0 - 5.) * sc as f64);
                    let e = xf.at(q.x + (l.bx.x0 + bw + 5.) * sc as f64, q.y + (l.bx.y0 + bh + 5.) * sc as f64);
                    rrect(&mut s, o.x.as_f32(), o.y.as_f32(), e.x.as_f32(), e.y.as_f32(), xf.l(rx));
                } else {
                    circle(&mut s, c, xf.l(if lk == LOOK_STAR { n.r.unwrap_or(16.) + 19. } else { 15. }) * sc);
                }
                if let Ok(path) = s.build() {
                    window.paint_path(path, theme::fade(t.accent, alpha * pp.min(1.)));
                }
            }
            // The PR picked: a halo that rings in around its marker
            if sel && lk == LOOK_DOT && !f.docs {
                let hp = f
                    .halo
                    .as_ref()
                    .filter(|h| h.0 == n.id)
                    .map_or(1., |h| ease_bounce(phase(h.1, 0., 0.3, f.now, f.calm)));
                let r = xf.l(15.) * (1.5 - 0.5 * hp);
                disc(
                    window,
                    c,
                    r,
                    theme::fade(t.accent, 0.12 * alpha * hp.min(1.)),
                    Some((2. * xf.s, theme::fade(t.accent, alpha * hp.min(1.)))),
                );
            }
            let pops = f
                .marks
                .get(&n.id)
                .map_or([1.; 3], |m| m.map(|b| b.map_or(1., |b| phase(b, 0., 0.42, f.now, f.calm))));
            match lk {
                3 => {
                    // A branch: its name in a pill of ink, apart from the PRs around it
                    let s = mk;
                    let kk = k * s;
                    let (o, e) = (
                        point(c.x + px(l.bx.x0 as f32 * kk), c.y + px(l.bx.y0 as f32 * kk)),
                        point(c.x + px(l.bx.x1 as f32 * kk), c.y + px(l.bx.y1 as f32 * kk)),
                    );
                    let h = e.y.as_f32() - o.y.as_f32();
                    window.paint_quad(quad(
                        Bounds::from_corners(o, e),
                        px(h / 2.),
                        theme::fade(t.fg, alpha),
                        px(if sel { 3. * kk } else { kk }),
                        theme::fade(if sel { t.accent } else { t.fg }, alpha),
                        gpui::BorderStyle::Solid,
                    ));
                    let xs = Xf {
                        s: kk,
                        tx: c.x.as_f32(),
                        ty: c.y.as_f32(),
                    };
                    words(
                        window,
                        &l.name,
                        Font::Hub,
                        pt(0., l.y),
                        Align::Middle,
                        theme::fade(t.bg, alpha),
                        None,
                        &xs,
                    );
                    continue;
                }
                LOOK_CARD => {
                    let (w, h) = p.card;
                    let s = mk;
                    let kk = k * s;
                    let xs = Xf {
                        s: kk,
                        tx: c.x.as_f32(),
                        ty: c.y.as_f32(),
                    };
                    let hovered = f.hover.as_deref() == Some(&n.id);
                    let edge = if sel {
                        (2., t.accent)
                    } else if hovered {
                        (1., t.fg3)
                    } else {
                        (1., t.border2)
                    };
                    let (o, e) = (xs.at(-w / 2., -h / 2.), xs.at(w / 2., h / 2.));
                    window.paint_quad(quad(
                        Bounds::from_corners(o, e),
                        px(10. * kk),
                        theme::fade(t.surface, alpha),
                        px(edge.0 * kk),
                        theme::fade(edge.1, alpha),
                        gpui::BorderStyle::Solid,
                    ));
                    if let Some(hu) = n.hue {
                        window.paint_quad(
                            gpui::fill(
                                Bounds::from_corners(xs.at(-w / 2. + 4., -h / 2. + 12.), xs.at(-w / 2. + 7., h / 2. - 12.)),
                                theme::fade(t.lines[hu % 7], alpha),
                            )
                            .corner_radii(px(1.5 * kk)),
                        );
                    }
                    let mc = xs.at(-w / 2. + 19., -h / 2. + 20.);
                    marker(window, n, f.docs, mc, kk, alpha, sel, pops, t, pulse);
                    let name_c = if f.news.contains(&n.id) { Font::Strong } else { Font::Name };
                    let ta = if sel || (hovering.is_some() && !dim) { 1. } else { name_f };
                    words(
                        window,
                        &l.name,
                        name_c,
                        pt(l.x, l.y),
                        l.anchor,
                        theme::fade(t.fg, alpha * ta),
                        None,
                        &xs,
                    );
                    if sub_f > 0. {
                        words(
                            window,
                            &l.sub,
                            Font::Sub,
                            pt(l.x, l.sy),
                            l.anchor,
                            theme::fade(t.fg3, alpha * sub_f),
                            None,
                            &xs,
                        );
                    }
                    continue;
                }
                LOOK_STAR => {
                    let r = n.r.unwrap_or(16.) as f32;
                    let s = mk;
                    let kk = k * s;
                    if n.state == "chg" && !f.calm {
                        let ph = (epoch_secs() % 2.6) / 2.6;
                        let pr = ease_out(ph);
                        let mut b = PathBuilder::stroke(px(1.5 * k));
                        circle(&mut b, c, (r + 4.) * k * (1. + 1.1 * pr));
                        if let Ok(path) = b.build() {
                            window.paint_path(path, theme::fade(t.amber_fill, 0.7 * (1. - pr) * alpha));
                        }
                    }
                    let dots = n.dots.as_deref().unwrap_or(&[]);
                    let many = dots.len() > 40;
                    for (j, tone) in dots.iter().enumerate() {
                        let ring = if many && j % 2 == 1 { r + 14. } else { r + 8. };
                        let a = j as f32 / dots.len() as f32 * std::f32::consts::TAU - std::f32::consts::FRAC_PI_2;
                        let color = match tone {
                            Some(graph::Tone::Add) => t.green,
                            Some(graph::Tone::Del) => t.red,
                            Some(graph::Tone::Flag) => t.amber_fill,
                            None => t.border2,
                        };
                        let dc = point(c.x + px(a.cos() * ring * kk), c.y + px(a.sin() * ring * kk));
                        disc(window, dc, 2.2 * kk, theme::fade(color, alpha), None);
                    }
                    let hovered = f.hover.as_deref() == Some(&n.id);
                    let (fill, edge, w) = match n.state.as_str() {
                        _ if sel => (if n.state == "root" { t.fg } else { t.surface }, t.accent, 2.5),
                        "root" => (t.fg, t.fg, 1.2),
                        "chg" => (t.surface, t.amber_fill, 2.),
                        "loose" => (t.surface, t.red, 1.2),
                        _ if hovered => (t.surface, t.fg, 1.2),
                        _ => (t.surface, t.border2, 1.2),
                    };
                    if n.state == "loose" && !sel {
                        disc(window, c, r * kk, theme::fade(fill, alpha), None);
                        let mut b = PathBuilder::stroke(px(w * kk)).dash_array(&[px(3. * kk), px(3. * kk)]);
                        circle(&mut b, c, r * kk);
                        if let Ok(path) = b.build() {
                            window.paint_path(path, theme::fade(edge, alpha));
                        }
                    } else {
                        disc(
                            window,
                            c,
                            r * kk,
                            theme::fade(fill, alpha),
                            Some((w * kk, theme::fade(edge, alpha))),
                        );
                    }
                    glyph(window, c, kk, theme::fade(if n.state == "root" { t.bg } else { t.fg2 }, alpha));
                }
                _ => {
                    let s = mk;
                    marker(window, n, f.docs, c, k * s, alpha, sel, pops, t, pulse);
                }
            }
            // Its names: far out, second lines fade, then names, but for the ones lit
            let lit_name = sel || (hovering.is_some() && !dim);
            let name_a = if lit_name { 1. } else { name_f };
            let sub_a = sub_f;
            let xs = Xf {
                s: k,
                tx: c.x.as_f32(),
                ty: c.y.as_f32(),
            };
            let halo = under(t, &bounds, c);
            let strong = f.news.contains(&n.id);
            words(
                window,
                &l.name,
                if strong { Font::Strong } else { Font::Name },
                pt(l.x, l.y),
                l.anchor,
                theme::fade(t.fg, alpha * name_a),
                Some(halo),
                &xs,
            );
            words(
                window,
                &l.sub,
                Font::Sub,
                pt(l.x, l.sy),
                l.anchor,
                theme::fade(t.fg3, alpha * sub_a),
                Some(halo),
                &xs,
            );
        }
    });
}

/// Seconds since a fixed point, for what loops: a lit line's flow, a pulse.
fn epoch_secs() -> f32 {
    static T0: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    T0.get_or_init(Instant::now).elapsed().as_secs_f32()
}

/// A dash pattern started `at` into itself, as CSS's stroke-dashoffset moves it: dashes and gaps still alternating, the pattern still
/// even, so the stroker repeats it as it is.
fn flowed(p: &[f32], at: f32) -> Vec<f32> {
    let total: f32 = p.iter().sum();
    if p.len() % 2 == 1 || total <= 0. {
        return p.to_vec();
    }
    let s = at.rem_euclid(total);
    let (mut acc, mut k, mut r) = (0., 0, 0.);
    for (i, d) in p.iter().enumerate() {
        if s < acc + d {
            (k, r) = (i, s - acc);
            break;
        }
        acc += d;
    }
    let mut out = vec![];
    if k % 2 == 1 {
        out.push(0.);
    }
    out.push(p[k] - r);
    for j in 1..p.len() {
        out.push(p[(k + j) % p.len()]);
    }
    out.push(r);
    if out.len() % 2 == 1 {
        out.push(0.);
    }
    out
}

impl Render for Stage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let now = Instant::now();
        let calm = cx.reduce_motion();
        let mut busy = self.advance(now, calm);
        self.frames += 1;
        let began = Instant::now();
        let costs = self.costs.clone();
        let f = self.plan.clone().map(|plan| {
            // What still pops or fades in, and what loops: a lit line, a changed doc's pulse, a running check
            let pending = self.m.born.values().any(|(b, _)| phase(*b, 0., 0.42, now, calm) < 1.)
                || self.m.edges.values().any(|b| phase(*b, 0., 0.5, now, calm) < 1.)
                || self.m.ground.is_some_and(|g| phase(g, 0., 0.4, now, calm) < 1.)
                || self
                    .m
                    .marks
                    .values()
                    .flatten()
                    .flatten()
                    .any(|b| phase(*b, 0., 0.42, now, calm) < 1.)
                || self.m.pinned.values().any(|b| phase(*b, 0., 0.35, now, calm) < 1.)
                || self.m.halo.as_ref().is_some_and(|h| phase(h.1, 0., 0.3, now, calm) < 1.);
            let loops = !calm
                && (self.shown.edges.iter().any(|e| e.lit)
                    || (look_of(self.shape, self.docs) == LOOK_STAR && self.shown.nodes.iter().any(|n| n.state == "chg"))
                    || self
                        .shown
                        .nodes
                        .iter()
                        .any(|n| n.marks.as_ref().is_some_and(|m| m.checks == Some(Checks::Pending))));
            busy |= pending || loops;
            Arc::new(Frame {
                t,
                docs: self.docs,
                shape: self.shape,
                plan,
                shown: self.shown.clone(),
                live: self.m.live.clone(),
                cam: self.cam,
                sel: self.sel.clone(),
                near: self.near.clone(),
                news: self.news.clone(),
                hover: self.hover.clone(),
                held: self.press.as_ref().filter(|p| p.moved).map(|p| p.id.clone()),
                pins: self.pins.get(&self.shape).cloned().unwrap_or_default(),
                scale: self.m.scale.iter().map(|(k, s)| (k.clone(), s.position)).collect(),
                born: self.m.born.clone(),
                marks: self.m.marks.clone(),
                pinned: self.m.pinned.clone(),
                halo: self.m.halo.clone(),
                edges: self.m.edges.clone(),
                ground: self.m.ground,
                now,
                calm,
            })
        });
        if busy {
            self.still_since = None;
            window.request_animation_frame();
        } else if self.still_since.is_none() && self.plan.is_some() {
            self.still_since = Some(now);
        }
        let me = cx.entity();
        let empty = self.nodes.is_empty();
        let cursor = if self.pan.as_ref().is_some_and(|p| p.moved) || self.press.as_ref().is_some_and(|p| p.moved) {
            CursorStyle::ClosedHand
        } else if self.hover.is_some() {
            CursorStyle::PointingHand
        } else {
            CursorStyle::OpenHand
        };
        let tip = self.tip.clone().and_then(|(id, at)| {
            let n = self.shown.nodes.get(*self.shown.index.get(&id)?)?;
            Some((
                if n.state == "hub" {
                    format!("{}: the branch the PRs around it merge into", n.label)
                } else {
                    match n.sub.as_deref().filter(|s| !s.is_empty()) {
                        Some(s) => format!("{}\n{s}", n.label),
                        None => n.label.clone(),
                    }
                },
                at - self.origin,
            ))
        });
        div()
            .id("atlas-stage")
            .relative()
            .size_full()
            .overflow_hidden()
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .child(gpui::AnyView::from(self.backdrop.clone()).cached(gpui::StyleRefinement::default().size_full())),
            )
            .child(
                canvas(
                    {
                        let me = me.clone();
                        move |b, window, cx| {
                            me.update(cx, |s, cx| {
                                let z = theme::zoom() as f64;
                                let size = (b.size.width.as_f32() as f64 / z, b.size.height.as_f32() as f64 / z);
                                s.origin = b.origin;
                                if size != s.size {
                                    // A stage that changes size keeps what's in its middle there; one that had no size yet fits
                                    let (w0, h0) = s.size;
                                    s.size = size;
                                    if s.fitted && w0 > 0. {
                                        for v in [Some(&mut s.cam), s.aim.as_mut()].into_iter().flatten() {
                                            v.x += (size.0 - w0) / 2.;
                                            v.y += (size.1 - h0) / 2.;
                                        }
                                    } else {
                                        s.refit(cx);
                                    }
                                    cx.notify();
                                }
                            });
                            window.insert_hitbox(b, HitboxBehavior::Normal)
                        }
                    },
                    move |b, hitbox: Hitbox, window, cx| {
                        window.set_cursor_style(cursor, &hitbox);
                        if let Some(f) = &f {
                            // One layer: its primitives keep the order they're painted in, none sorted against the rest one by one
                            window.with_content_mask(Some(gpui::ContentMask { bounds: b }), |window| {
                                window.paint_layer(|window| paint(f, b, window))
                            });
                            if let Some(c) = &costs {
                                c.lock().unwrap_or_else(|e| e.into_inner()).push((began, began.elapsed()));
                            }
                        }
                        let (h1, h2) = (hitbox.clone(), hitbox.clone());
                        let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me.clone());
                        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
                            if phase == DispatchPhase::Bubble && e.button == MouseButton::Left && h1.is_hovered(window) {
                                m1.update(cx, |s, cx| s.down(e, cx));
                            }
                        });
                        window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| {
                            if phase == DispatchPhase::Bubble {
                                let inside = h2.is_hovered(window);
                                m2.update(cx, |s, cx| s.moved(e, inside, cx));
                            }
                        });
                        window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| {
                            if phase == DispatchPhase::Bubble && e.button == MouseButton::Left {
                                m3.update(cx, |s, cx| s.up(e, cx));
                            }
                        });
                        window.on_mouse_event(move |e: &ScrollEvent, phase, window, cx| {
                            if phase == DispatchPhase::Bubble && hitbox.is_hovered(window) {
                                m4.update(cx, |s, cx| s.wheel(e, cx));
                            }
                        });
                        let _ = cx;
                    },
                )
                .absolute()
                .inset_0(),
            )
            .when(!empty, |d| d.child(self.tools(&t, cx)).child(self.float(&t, cx)))
            .children(tip.map(|(text, at)| {
                let left = at.x + u(14.);
                div()
                    .absolute()
                    .left(left)
                    .top(at.y + u(18.))
                    .max_w(u(360.))
                    .px(u(8.))
                    .py(u(4.))
                    .rounded(u(theme::RADIUS_S))
                    .bg(if t.dark { t.active } else { t.fg })
                    .text_color(if t.dark { t.fg } else { t.bg })
                    .text_size(u(SM))
                    .children(text.split('\n').map(|l| div().child(l.to_string())).collect::<Vec<_>>())
            }))
    }
}

/// The shapes' icons, as the web app draws them beside the legend (apps/local/app/ui/Atlas.tsx#SHAPE_ICONS).
fn shape_icon(s: Shape) -> &'static str {
    match s {
        Shape::Radial => {
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="2.4"/><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="3.5" r="1.6" fill="#000"/><circle cx="19.4" cy="16.2" r="1.6" fill="#000"/><circle cx="4.6" cy="16.2" r="1.6" fill="#000"/></svg>"##
        }
        Shape::Metro => {
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"><path d="M3 8h18M8 8c3.5 0 3.5 8 7 8h6"/><circle cx="15" cy="16" r="1.6" fill="#000"/></svg>"##
        }
        Shape::Lanes => {
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"><rect x="3" y="4.5" width="7.5" height="5.5" rx="1.6"/><rect x="13.5" y="4.5" width="7.5" height="5.5" rx="1.6"/><rect x="3" y="14" width="7.5" height="5.5" rx="1.6"/></svg>"##
        }
        Shape::Islands => {
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="9" r="5"/><circle cx="16.5" cy="15.5" r="4.5"/></svg>"##
        }
        Shape::Force => {
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"><circle cx="6" cy="7" r="2.2"/><circle cx="17.5" cy="5.5" r="1.8"/><circle cx="11.5" cy="17.5" r="2.4"/><circle cx="19.5" cy="15.5" r="1.6"/><path d="M8.1 6.6 15.7 5.8M7.1 9 10.4 15.4M14 16.9l3.9-1.1M17.8 7.3l1.4 6.5"/></svg>"##
        }
    }
}

const PIN: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6M10 4v5.5L7 13h10l-3-3.5V4M12 13v7"/></svg>"##;

/// An inline icon from its SVG, in one colour.
pub fn glyph_svg(data: &'static str, size_: f32, color: Hsla) -> impl IntoElement {
    svg().data(data.as_bytes()).size(u(size_)).flex_none().text_color(color)
}

/// A small canvas drawing a marker or a line for the legend.
fn sample(n: GNode, docs: bool, plain_ring: bool) -> impl IntoElement {
    canvas(
        |_, _, _| {},
        move |b, _, window, cx| {
            let t = theme::current(window, cx);
            let mut n = n.clone();
            if plain_ring {
                n.hue = None;
            }
            marker(
                window,
                &n,
                docs,
                b.center(),
                b.size.width.as_f32() / 22.,
                1.,
                false,
                [1.; 3],
                &t,
                0.,
            );
        },
    )
    .size(u(18.))
    .flex_none()
}

fn line_sample(kind: Option<EdgeKind>, lit: bool, hue: Option<usize>) -> impl IntoElement {
    canvas(
        |_, _, _| {},
        move |b, _, window, cx| {
            let t = theme::current(window, cx);
            let z = theme::zoom();
            let (mut color, mut w, mut dash) = (t.border2, 1.4, vec![]);
            match kind {
                Some(EdgeKind::Tree | EdgeKind::Stack) => (color, w) = (t.fg3, 1.6),
                Some(EdgeKind::Mention) => (color, dash) = (t.amber_fill, vec![5., 5.]),
                Some(EdgeKind::Link) => (color, w, dash) = (t.accent, 2.2, vec![1.5, 5.]),
                Some(EdgeKind::Cross) => (color, dash) = (theme::fade(t.fg3, 0.6), vec![3., 5.]),
                _ => {}
            }
            if kind.is_none() {
                // The overview's paths: border-2, a cross-link dashed and quiet
                (color, w) = (t.border2, 1.2);
            }
            if lit {
                (color, w, dash) = (t.accent, 1.8, vec![6., 8.]);
            }
            if let Some(h) = hue {
                color = t.lines[h % 7];
            }
            let mut p = PathBuilder::stroke(px(w * z)).with_style(PathStyle::Stroke(StrokeOptions {
                line_width: w * z,
                line_cap: if kind == Some(EdgeKind::Link) {
                    LineCap::Round
                } else {
                    LineCap::Butt
                },
                line_join: LineJoin::Miter,
                miter_limit: 4.,
            }));
            if !dash.is_empty() {
                p = p.dash_array(&dash.iter().map(|d| px(d * z)).collect::<Vec<_>>());
            }
            let y = b.center().y;
            p.move_to(point(b.origin.x + px(z), y));
            p.line_to(point(b.origin.x + px(21. * z), y));
            if let Ok(p) = p.build() {
                window.paint_path(p, color);
            }
        },
    )
    .w(u(22.))
    .h(u(10.))
    .flex_none()
}

fn pr(state: &str, marks: graph::Marks) -> GNode {
    GNode {
        state: state.into(),
        marks: Some(marks),
        ..Default::default()
    }
}

impl Stage {
    /// The zoom, Fit and Unpin, floating at the stage's bottom left.
    fn tools(&self, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity();
        let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me);
        let pins = self.pins();
        div()
            .id("atlas-tools")
            .occlude()
            .absolute()
            .left(u(16.))
            .bottom(u(16.))
            .flex()
            .gap(u(8.))
            .child(
                btn("atlas-zoom-in", Kind::Plain)
                    .small()
                    .tip("Zoom in")
                    .child(icon("plus", 14., t.fg))
                    .click(move |_, _, cx| m1.update(cx, |s, cx| s.zoom(1.25, None, cx))),
            )
            .child(
                btn("atlas-zoom-out", Kind::Plain)
                    .small()
                    .tip("Zoom out")
                    .child(icon("minus", 14., t.fg))
                    .click(move |_, _, cx| m2.update(cx, |s, cx| s.zoom(0.8, None, cx))),
            )
            .child(
                btn("atlas-fit", Kind::Plain)
                    .small()
                    .child(icon("fit", 14., t.fg))
                    .child("Fit")
                    .click(move |_, _, cx| {
                        m3.update(cx, |s, cx| {
                            s.fit(true, cx);
                        })
                    }),
            )
            .when(pins > 0, |d| {
                d.child(ui::opening(
                    "atlas-unpin-in",
                    div().child(
                        btn("atlas-unpin", Kind::Plain)
                            .small()
                            .tip("Let every node you dropped in this shape go back to its place")
                            .child(glyph_svg(PIN, 14., t.fg))
                            .child("Unpin")
                            .child(div().font_family(theme::SANS).child(ui::fmt(pins)))
                            .click(move |_, _, cx| m4.update(cx, |s, cx| s.unpin(cx))),
                    ),
                ))
            })
    }

    /// The shape picker and the legend, floating at the stage's bottom right.
    fn float(&self, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity();
        let at = Shape::ALL.iter().position(|s| *s == self.shape).unwrap_or(0);
        let glass = theme::mix(t.surface, t.bg, 0.86);
        let shadow = vec![BoxShadow {
            color: t.shadow2,
            offset: point(px(0.), u(4.)),
            blur_radius: u(12.),
            spread_radius: px(0.),
            inset: false,
        }];
        let picker = div()
            .relative()
            .flex()
            .gap(px(2.))
            .p(u(4.))
            .rounded_full()
            .border_1()
            .border_color(t.border)
            .bg(glass)
            .shadow(shadow)
            .child(
                div()
                    .absolute()
                    .top(u(3.))
                    .h(u(30.))
                    .w(u(34.))
                    .rounded_full()
                    .bg(t.accent_soft)
                    .with_spring(
                        "atlas-shape-pill",
                        gpui::SpringAnimation::new(theme::GLIDE).to(u(3. + 36. * at as f32)),
                        |el, x| el.left(x),
                    ),
            )
            .children(Shape::ALL.iter().map(|&s| {
                let on = s == self.shape;
                let me = me.clone();
                btn(ElementId::Name(format!("shape-{}", s.key()).into()), Kind::Icon)
                    .tip(s.label())
                    .with(move |d| d.w(u(34.)).h(u(30.)).rounded_full())
                    .child(glyph_svg(shape_icon(s), 18., if on { t.accent } else { t.fg3 }))
                    .click(move |_, _, cx| me.update(cx, |st, cx| st.set_shape(s, cx)))
            }));
        let sky = self.docs && matches!(self.shape, Shape::Radial | Shape::Force);
        let hubs = matches!(self.shape, Shape::Radial | Shape::Force | Shape::Islands);
        let row = || div().flex().items_center().gap(u(8.));
        let legend = div()
            .id(ElementId::Name(format!("legend-{}-{}", self.docs, sky).into()))
            .flex()
            .flex_col()
            .gap(u(8.))
            .p(u(12.))
            .rounded(u(RADIUS))
            .border_1()
            .border_color(t.border)
            .bg(glass)
            .text_size(u(SM))
            .text_color(t.fg2);
        let legend = if sky {
            legend
                .child(row().child(line_sample(None, true, None)).child("path to a change"))
                .child(row().child(line_sample(Some(EdgeKind::Cross), false, None)).child("cross-link"))
                .child(
                    row()
                        .child(ui::dot(t.green))
                        .child("added")
                        .child(ui::dot(t.red))
                        .child("removed")
                        .child(ui::dot(t.amber_fill))
                        .child("flagged"),
                )
                .child(row().child(sample_loose()).child("the root can't reach it"))
        } else if self.docs {
            let d = |s: &str| GNode {
                state: s.into(),
                ..Default::default()
            };
            legend
                .child(
                    row()
                        .child(sample(d("root"), true, false))
                        .child("root")
                        .child(sample(d("chg"), true, false))
                        .child("changed")
                        .child(sample(d("lit"), true, false))
                        .child("on the way")
                        .child(sample(d("plain"), true, false))
                        .child("untouched"),
                )
                .child(
                    row()
                        .child(line_sample(Some(EdgeKind::Tree), false, None))
                        .child("attached")
                        .child(line_sample(Some(EdgeKind::Cross), false, None))
                        .child("cross-link"),
                )
        } else {
            let m = graph::Marks::default;
            legend
                .child(
                    row()
                        .child(sample(pr("open", m()), false, true))
                        .child("open")
                        .child(sample(pr("draft", m()), false, true))
                        .child("draft")
                        .child(sample(pr("local", m()), false, true))
                        .child("branch")
                        .child(sample(pr("merged", m()), false, true))
                        .child("merged")
                        .child(sample(pr("closed", m()), false, true))
                        .child("closed"),
                )
                .child(
                    row()
                        .child(
                            div()
                                .flex()
                                .gap(u(4.))
                                .children((0..7).map(|h| div().size(u(9.)).rounded_full().border(u(2.2)).border_color(t.lines[h]))),
                        )
                        .child("its line's colour")
                        .when(hubs, |r| {
                            r.child(div().w(u(28.)).h(u(12.)).rounded(u(6.)).bg(t.fg))
                                .child("the branch it merges into")
                        }),
                )
                .child(
                    row()
                        .child(sample(
                            pr(
                                "open",
                                graph::Marks {
                                    checks: Some(Checks::Pass),
                                    ..m()
                                },
                            ),
                            false,
                            true,
                        ))
                        .child("checks pass")
                        .child(sample(
                            pr(
                                "open",
                                graph::Marks {
                                    checks: Some(Checks::Fail),
                                    ..m()
                                },
                            ),
                            false,
                            true,
                        ))
                        .child("fail")
                        .child(sample(
                            pr(
                                "open",
                                graph::Marks {
                                    checks: Some(Checks::Pending),
                                    ..m()
                                },
                            ),
                            false,
                            true,
                        ))
                        .child("running"),
                )
                .child(
                    row()
                        .child(sample(pr("open", graph::Marks { clash: true, ..m() }), false, true))
                        .child("conflicts")
                        .child(sample(pr("open", graph::Marks { restack: true, ..m() }), false, true))
                        .child("restack")
                        .child(div().text_color(t.fg).font_weight(FontWeight::BOLD).child("bold"))
                        .child("new since you looked"),
                )
                .child(
                    row()
                        .child(line_sample(Some(EdgeKind::Stack), false, Some(0)))
                        .child("stacked")
                        .child(line_sample(Some(EdgeKind::Mention), false, None))
                        .child("names")
                        .child(line_sample(Some(EdgeKind::Link), false, None))
                        .child("your link"),
                )
        };
        div()
            .id("atlas-float")
            .occlude()
            .absolute()
            .right(u(16.))
            .bottom(u(16.))
            .flex()
            .flex_col()
            .items_end()
            .gap(u(8.))
            .child(picker)
            .child(ui::opening(
                ElementId::Name(format!("legend-in-{}-{}", self.docs, sky).into()),
                legend,
            ))
    }
}

/// The legend's ring the root can't reach: dashed red.
fn sample_loose() -> impl IntoElement {
    canvas(
        |_, _, _| {},
        |b, _, window, cx| {
            let t = theme::current(window, cx);
            let z = theme::zoom();
            let mut p = PathBuilder::stroke(px(z)).dash_array(&[px(3. * z), px(3. * z)]);
            circle(&mut p, b.center(), 5.5 * z);
            if let Ok(p) = p.build() {
                window.paint_path(p, t.red);
            }
        },
    )
    .size(u(14.))
    .flex_none()
}

/// A timing run (TREEFY_BENCH set, from the view holding the stage once its graph shows): how long the graph took to open and settle,
/// each shape to plan and settle, a drag's frames in force (pressed, moved a frame at a time along a curve, dropped, driven through
/// the same handlers the pointer runs), and then it idles for six seconds for the CPU to be read; TREEFY_BENCH=exit quits after.
pub fn bench(stage: gpui::WeakEntity<Stage>, t0: Option<std::time::SystemTime>, cx: &mut gpui::AsyncApp) -> Task<()> {
    cx.spawn(async move |cx| {
        let tick = Duration::from_millis(16);
        let wait = async |cx: &mut gpui::AsyncApp, f: &dyn Fn(&Stage) -> bool| {
            let start = Instant::now();
            loop {
                if stage.read_with(cx, |s, _| f(s)).unwrap_or(true) || start.elapsed() > Duration::from_secs(60) {
                    return start.elapsed();
                }
                cx.background_executor().timer(tick).await;
            }
        };
        let ms = |d: Duration| d.as_secs_f64() * 1e3;
        let costs = |cx: &mut gpui::AsyncApp, from: Instant| -> Vec<(Instant, Duration)> {
            stage
                .read_with(cx, |s, _| {
                    s.costs
                        .as_ref()
                        .map(|c| {
                            c.lock()
                                .unwrap_or_else(|e| e.into_inner())
                                .iter()
                                .filter(|x| x.0 >= from)
                                .copied()
                                .collect()
                        })
                        .unwrap_or_default()
                })
                .unwrap_or_default()
        };
        let summary = |c: &[(Instant, Duration)]| {
            let mut cost: Vec<f64> = c.iter().map(|x| ms(x.1)).collect();
            cost.sort_by(f64::total_cmp);
            let mut gaps: Vec<f64> = c.windows(2).map(|w| ms(w[1].0 - w[0].0)).collect();
            gaps.sort_by(f64::total_cmp);
            let at = |v: &[f64], q: f64| v.get(((v.len() as f64 - 1.) * q) as usize).copied().unwrap_or(0.);
            format!(
                "{} frames, each built and drawn in {:.1} ms (p95 {:.1}), one every {:.1} ms (p95 {:.1})",
                c.len(),
                at(&cost, 0.5),
                at(&cost, 0.95),
                at(&gaps, 0.5),
                at(&gaps, 0.95)
            )
        };
        wait(cx, &|s| s.plan.is_some()).await;
        let painted = std::time::SystemTime::now();
        let open = wait(cx, &|s| s.still_since.is_some()).await;
        let nodes = stage.read_with(cx, |s, _| s.shown.nodes.len()).unwrap_or(0);
        eprintln!(
            "bench open: {nodes} nodes; graph shown {:.0} ms after launch, still {:.0} ms after it showed",
            t0.and_then(|t| painted.duration_since(t).ok()).map_or(-1., ms),
            ms(open)
        );
        for shape in [
            Shape::Metro,
            Shape::Force,
            Shape::Radial,
            Shape::Islands,
            Shape::Lanes,
            Shape::Metro,
            Shape::Force,
        ] {
            let at = Instant::now();
            if stage.read_with(cx, |s, _| s.shape == shape).unwrap_or(true) {
                continue;
            }
            let _ = stage.update(cx, |s, cx| {
                s.planned = None;
                s.set_shape(shape, cx)
            });
            let planned = wait(cx, &|s| s.planned.is_some()).await;
            cx.background_executor().timer(tick).await;
            let still = wait(cx, &|s| s.still_since.is_some()).await + planned;
            eprintln!(
                "bench shape {}: planned and first drawn {:.0} ms, still {:.0} ms; {}",
                shape.label(),
                ms(planned),
                ms(still),
                summary(&costs(cx, at))
            );
        }
        // A drag in force: the middle node pressed, moved a frame at a time, its neighbours following through their links
        let Ok(Some(from)) = stage.read_with(cx, |s, _| {
            let id = s.shown.nodes.get(s.shown.nodes.len() / 2)?.id.clone();
            let q = s.m.live.get(&id)?;
            let z = theme::zoom() as f64;
            Some(point(
                px((s.origin.x.as_f32() as f64 + z * (s.cam.x + q.x * s.cam.k)) as f32),
                px((s.origin.y.as_f32() as f64 + z * (s.cam.y + q.y * s.cam.k)) as f32),
            ))
        }) else {
            return;
        };
        let at = Instant::now();
        let _ = stage.update(cx, |s, cx| {
            s.down(
                &MouseDownEvent {
                    button: MouseButton::Left,
                    position: from,
                    modifiers: Default::default(),
                    click_count: 1,
                    first_mouse: false,
                },
                cx,
            )
        });
        for i in 0..90 {
            let p = point(
                from.x + px(120. * (i as f32 / 14.).sin()),
                from.y + px(80. * (1. - (i as f32 / 14.).cos())),
            );
            let _ = stage.update(cx, |s, cx| {
                s.moved(
                    &MouseMoveEvent {
                        position: p,
                        pressed_button: Some(MouseButton::Left),
                        modifiers: Default::default(),
                    },
                    true,
                    cx,
                )
            });
            cx.background_executor().timer(tick).await;
        }
        let _ = stage.update(cx, |s, cx| {
            s.up(
                &MouseUpEvent {
                    button: MouseButton::Left,
                    position: from,
                    modifiers: Default::default(),
                    click_count: 1,
                },
                cx,
            )
        });
        let dragged = costs(cx, at);
        eprintln!("bench drag: 90 moves in {:.0} ms; {}", ms(at.elapsed()), summary(&dragged));
        let dropped = Instant::now();
        let still = wait(cx, &|s| s.still_since.is_some()).await;
        eprintln!("bench drop: still {:.0} ms after; {}", ms(still), summary(&costs(cx, dropped)));
        let pins = stage.read_with(cx, |s, _| s.pins()).unwrap_or(0);
        let idle = Instant::now();
        eprintln!("bench idle: {pins} pinned; idling 6 s now");
        cx.background_executor().timer(Duration::from_secs(6)).await;
        eprintln!("bench idle: {} frames drawn in 6 s", costs(cx, idle).len());
        if std::env::var("TREEFY_BENCH").is_ok_and(|v| v == "exit") {
            let _ = cx.update(|cx| cx.quit());
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_kern_as_their_font_shapes_them() {
        // Pairs a type designer kerns close, none for monospaced text (Geist's units per em: 1000)
        assert!(kern_of(Font::Name, 'A', 'V', 12., 1000.) < 0.);
        assert!(kern_of(Font::Strong, 'T', 'o', 12., 1000.) < 0.);
        assert_eq!(kern_of(Font::Sub, 'A', 'V', 10.5, 1000.), 0.);
    }
}

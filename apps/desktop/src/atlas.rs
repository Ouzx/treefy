//! The atlas: every branch and worktree with changes around their base, linked to the flows each changes. A force simulation runs
//! on the background executor and stops once it cools; each node follows it on a spring, and once all have settled nothing draws.

use crate::review::Model;
use crate::theme::{self, Theme};
use gpui::{
    App, AppContext, Bounds, Hsla, PathBuilder, Pixels, Point, SharedString, SpringConfig, SpringState, Task, TextAlign, TextRun, Window,
    fill, font, point, px, size,
};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const HUB: u8 = 0;
const FLOW: u8 = 1;
/// Each node's spring: the motion tokens' ratio, 0.62, so one small overshoot
const FOLLOW: SpringConfig = SpringConfig::new(120., 13.6, 1.);

struct Sim {
    pos: Vec<[f32; 2]>,
    done: bool,
}

/// What doesn't move: the nodes' names, kinds and colours, and the lines between them.
struct Graph {
    labels: Vec<SharedString>,
    kind: Vec<u8>,
    hue: Vec<u8>,
    edges: Vec<(u32, u32)>,
    adj: Vec<Vec<u32>>,
}

pub struct Atlas {
    g: Arc<Graph>,
    shown: Vec<[SpringState; 2]>,
    sim: Arc<Mutex<Sim>>,
    last: Option<Instant>,
    pub settled: bool,
    pub hovered: Option<usize>,
    pub picked: Option<usize>,
    /// Where the last paint put the graph: its scale and offset, to find a node under the pointer
    pub fit: Arc<Mutex<(f32, Point<Pixels>)>>,
    pub opened: Instant,
    pub frames: u32,
    _task: Task<()>,
}

impl Atlas {
    pub fn new(m: &Model, cx: &App) -> Atlas {
        let mut labels: Vec<SharedString> = vec!["base".into()];
        let mut kind = vec![HUB];
        let mut hue = vec![0];
        let mut edges = vec![];
        for (_, title) in &m.flows {
            // Each flow hangs off the base too, so one no branch changes stays in view
            edges.push((0, labels.len() as u32));
            labels.push(title.clone());
            kind.push(FLOW);
            hue.push(0);
        }
        for (label, docs) in &m.variants {
            let i = labels.len() as u32;
            labels.push(label.clone());
            kind.push(2);
            // A stack's branches share their name up to the last '-', and so their colour
            let stem = label.rsplit_once('-').map_or(label.as_ref(), |(s, _)| s);
            hue.push((stem.bytes().fold(7u32, |h, b| h.wrapping_mul(31).wrapping_add(b as u32)) % 7) as u8);
            edges.push((0, i));
            for d in docs {
                if let Some(f) = m.flows.iter().position(|(p, _)| p == d) {
                    edges.push((1 + f as u32, i));
                }
            }
        }
        let n = labels.len();
        let mut adj = vec![vec![]; n];
        for &(a, b) in &edges {
            adj[a as usize].push(b);
            adj[b as usize].push(a);
        }
        let sim = Arc::new(Mutex::new(Sim {
            pos: vec![[0.; 2]; n],
            done: false,
        }));
        let task = cx.background_spawn({
            let (sim, edges, kind) = (sim.clone(), edges.clone(), kind.clone());
            async move { simulate(&edges, &kind, &sim) }
        });
        Atlas {
            g: Arc::new(Graph {
                labels,
                kind,
                hue,
                edges,
                adj,
            }),
            shown: vec![[SpringState::default(); 2]; n],
            sim,
            last: None,
            settled: false,
            hovered: None,
            picked: None,
            fit: Arc::new(Mutex::new((1., Point::default()))),
            opened: Instant::now(),
            frames: 0,
            _task: task,
        }
    }

    /// Moves each node a frame along its spring; false once the simulation is done and every node has settled.
    pub fn advance(&mut self, reduce_motion: bool) -> bool {
        let now = Instant::now();
        let dt = self.last.map_or(0., |l| (now - l).as_secs_f32().min(0.05));
        self.last = Some(now);
        let (targets, done) = {
            let s = self.sim.lock().unwrap();
            (s.pos.clone(), s.done)
        };
        let mut still = done;
        for (s, t) in self.shown.iter_mut().zip(&targets) {
            for a in 0..2 {
                s[a] = if reduce_motion {
                    SpringState {
                        position: t[a],
                        velocity: 0.,
                    }
                } else {
                    FOLLOW.step(s[a], t[a], dt)
                };
                still &= FOLLOW.is_settled(s[a], t[a], 0.05);
            }
        }
        self.frames += 1;
        self.settled = still;
        !still
    }

    /// With less motion asked for, nothing shows until the simulation is done, then the end of it at once.
    pub fn ready(&self, reduce_motion: bool) -> bool {
        !reduce_motion || self.sim.lock().unwrap().done
    }

    pub fn node_at(&self, at: Point<Pixels>) -> Option<usize> {
        let (scale, off) = *self.fit.lock().unwrap();
        let (x, y) = (f32::from(at.x), f32::from(at.y));
        self.shown
            .iter()
            .enumerate()
            .map(|(i, s)| {
                let (px_, py_) = (s[0].position * scale + f32::from(off.x), s[1].position * scale + f32::from(off.y));
                (i, (px_ - x).powi(2) + (py_ - y).powi(2))
            })
            .filter(|&(i, d2)| d2 <= (radius(self.g.kind[i]) + 4.).powi(2))
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(i, _)| i)
    }

    /// What a frame paints: the graph, where each node shows now, and what's in focus.
    pub fn frame(&self, t: &Theme) -> impl FnOnce(Bounds<Pixels>, &mut Window, &mut App) + 'static {
        let (g, t, fit, hovered, picked) = (self.g.clone(), *t, self.fit.clone(), self.hovered, self.picked);
        let shown: Vec<[f32; 2]> = self.shown.iter().map(|s| [s[0].position, s[1].position]).collect();
        let targets = self.sim.lock().unwrap().pos.clone();
        move |bounds, window, cx| paint(&g, &shown, &targets, hovered, picked, &fit, bounds, &t, window, cx)
    }

    pub fn len(&self) -> usize {
        self.g.labels.len()
    }

    pub fn settle_time(&self) -> Duration {
        self.opened.elapsed()
    }
}

fn radius(kind: u8) -> f32 {
    match kind {
        HUB => 10.,
        FLOW => 7.,
        _ => 4.,
    }
}

/// Paints the graph, fitted to its bounds by where the simulation puts it.
#[allow(clippy::too_many_arguments)]
fn paint(
    g: &Graph,
    shown: &[[f32; 2]],
    targets: &[[f32; 2]],
    hovered: Option<usize>,
    picked: Option<usize>,
    fit: &Mutex<(f32, Point<Pixels>)>,
    bounds: Bounds<Pixels>,
    t: &Theme,
    window: &mut Window,
    cx: &mut App,
) {
    let pad = 48.;
    let (mut lo, mut hi) = ([f32::MAX; 2], [f32::MIN; 2]);
    for p in targets {
        for a in 0..2 {
            lo[a] = lo[a].min(p[a]);
            hi[a] = hi[a].max(p[a]);
        }
    }
    let (w, h) = (f32::from(bounds.size.width) - 2. * pad, f32::from(bounds.size.height) - 2. * pad);
    let scale = (w / (hi[0] - lo[0]).max(1.)).min(h / (hi[1] - lo[1]).max(1.)).min(4.);
    let off = point(
        bounds.origin.x + px(pad + (w - (hi[0] - lo[0]) * scale) / 2. - lo[0] * scale),
        bounds.origin.y + px(pad + (h - (hi[1] - lo[1]) * scale) / 2. - lo[1] * scale),
    );
    *fit.lock().unwrap() = (scale, off);
    let at = |i: usize| point(off.x + px(shown[i][0] * scale), off.y + px(shown[i][1] * scale));
    let focus = hovered.or(picked);
    let near = |i: usize| focus.is_none_or(|f| f == i || g.adj[f].contains(&(i as u32)));

    // The lines: the quiet ones, then the ones at the node in focus
    let mut quiet = PathBuilder::stroke(px(1.));
    let mut lit = PathBuilder::stroke(px(1.5));
    for &(a, b) in &g.edges {
        let (a, b) = (a as usize, b as usize);
        let path = if focus.is_some_and(|f| f == a || f == b) {
            &mut lit
        } else {
            &mut quiet
        };
        path.move_to(at(a));
        path.line_to(at(b));
    }
    let quiet_color = if focus.is_some() { theme::fade(t.border, 0.5) } else { t.border };
    if let Ok(p) = quiet.build() {
        window.paint_path(p, quiet_color);
    }
    if let Ok(p) = lit.build() {
        window.paint_path(p, t.accent);
    }

    for i in 0..g.labels.len() {
        let r = radius(g.kind[i]);
        let color: Hsla = match g.kind[i] {
            HUB => t.fg,
            FLOW => t.purple,
            _ => t.hues[g.hue[i] as usize],
        };
        let color = if near(i) { color } else { theme::fade(color, 0.25) };
        let c = at(i);
        window.paint_quad(fill(Bounds::centered_at(c, size(px(2. * r), px(2. * r))), color).corner_radii(px(r)));
        if Some(i) == picked {
            window.paint_quad(
                gpui::outline(
                    Bounds::centered_at(c, size(px(2. * r + 6.), px(2. * r + 6.))),
                    t.accent,
                    gpui::BorderStyle::Solid,
                )
                .corner_radii(px(r + 3.)),
            );
        }
    }

    // Names: the base and the flows always, a branch when it's in focus
    for i in 0..g.labels.len() {
        let named = g.kind[i] != 2 || Some(i) == hovered || Some(i) == picked;
        if !named || !near(i) {
            continue;
        }
        let text = g.labels[i].clone();
        let size_ = if g.kind[i] == HUB { theme::MD } else { theme::SM };
        let run = TextRun {
            len: text.len(),
            font: font(theme::SANS),
            color: if g.kind[i] == 2 { t.fg } else { t.fg2 },
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let line = window.text_system().shape_line(text, px(size_), &[run], None);
        let c = at(i);
        let o = point(c.x + px(radius(g.kind[i]) + 6.), c.y - px(size_ * 0.75));
        let _ = line.paint(o, px(size_ * 1.5), TextAlign::Left, None, window, cx);
    }
}

/// A force layout, as d3's: links pull toward their length, every pair pushes apart, the middle holds them; it cools, then stops.
fn simulate(edges: &[(u32, u32)], kind: &[u8], out: &Mutex<Sim>) {
    let n = kind.len();
    // A sunflower to start from, as d3 places nodes
    let mut p: Vec<[f32; 2]> = (0..n)
        .map(|i| {
            let r = 10. * (0.5 + i as f32).sqrt();
            let a = i as f32 * std::f32::consts::PI * (3. - 5f32.sqrt());
            [r * a.cos(), r * a.sin()]
        })
        .collect();
    let mut v = vec![[0f32; 2]; n];
    let mut deg = vec![0f32; n];
    for &(a, b) in edges {
        deg[a as usize] += 1.;
        deg[b as usize] += 1.;
    }
    let charge: Vec<f32> = kind
        .iter()
        .map(|&k| match k {
            HUB => -600.,
            FLOW => -200.,
            _ => -30.,
        })
        .collect();
    let mut alpha = 1f32;
    let decay = 1. - 0.001f32.powf(1. / 300.);
    let mut tick = 0;
    while alpha > 0.001 {
        alpha += -alpha * decay;
        for &(a, b) in edges {
            let (a, b) = (a as usize, b as usize);
            let rest = match (kind[a], kind[b]) {
                (HUB, FLOW) => 260.,
                (HUB, _) => 140.,
                _ => 70.,
            };
            let (dx, dy) = (p[b][0] + v[b][0] - p[a][0] - v[a][0], p[b][1] + v[b][1] - p[a][1] - v[a][1]);
            let l = (dx * dx + dy * dy).sqrt().max(1e-3);
            let k = (l - rest) / l * alpha / deg[a].min(deg[b]);
            let bias = deg[a] / (deg[a] + deg[b]);
            v[b][0] -= dx * k * bias;
            v[b][1] -= dy * k * bias;
            v[a][0] += dx * k * (1. - bias);
            v[a][1] += dy * k * (1. - bias);
        }
        for i in 0..n {
            for j in i + 1..n {
                let (dx, dy) = (p[j][0] - p[i][0], p[j][1] - p[i][1]);
                let d2 = (dx * dx + dy * dy).max(1.);
                let w = alpha / d2;
                v[i][0] += dx * w * charge[j];
                v[i][1] += dy * w * charge[j];
                v[j][0] -= dx * w * charge[i];
                v[j][1] -= dy * w * charge[i];
            }
        }
        let (mut cx_, mut cy_) = (0., 0.);
        for i in 0..n {
            v[i][0] *= 0.6;
            v[i][1] *= 0.6;
            p[i][0] += v[i][0];
            p[i][1] += v[i][1];
            cx_ += p[i][0];
            cy_ += p[i][1];
        }
        let (cx_, cy_) = (cx_ / n as f32, cy_ / n as f32);
        for q in p.iter_mut() {
            q[0] -= cx_;
            q[1] -= cy_;
        }
        tick += 1;
        if tick % 2 == 0 {
            out.lock().unwrap().pos.clone_from(&p);
        }
    }
    let mut s = out.lock().unwrap();
    s.pos = p;
    s.done = true;
}

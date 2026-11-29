//! Where an atlas puts its graph, as the web app's (apps/local/app/lib/graph.ts, its tests ported below so the two apps never
//! disagree): five shapes (radial, metro, lanes, islands, force), the hubs PRs gather around, each line's colour, labels measured and cut
//! to fit with none over another, the force shape's simulation a tick at a time, and metro's lines drawn from where their stations are.
//! Plus the two graphs the atlases draw, the tree docs' and the PRs' (apps/local/app/ui/Graph.tsx#docsGraph, #prsGraph). Numbers are
//! f64, as JavaScript's, so a plan comes out the same in both apps.

use crate::types::{PrGraph, PrLink};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

/// A PR's checks, as its marker carries them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Checks {
    Pass,
    Fail,
    Pending,
}

/// What a PR's marker carries beside its state: its checks, a conflict, a parent that moved on. A node with marks is a PR, its name
/// measured bold.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Marks {
    pub checks: Option<Checks>,
    pub clash: bool,
    pub restack: bool,
}

/// A doc's node's part in a change: added, removed, flagged.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Tone {
    Add,
    Del,
    Flag,
}

/// A node of an atlas, a doc or a PR, as a shape places it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GNode {
    pub id: String,
    pub label: String,
    /// A second line: a doc's path, a PR's author and branch.
    pub sub: Option<String>,
    /// How its marker draws: a PR's state, a doc's part in a change, `hub`.
    pub state: String,
    /// What it hangs from: a doc's parent in the root tree, the PR it's stacked on.
    pub parent: Option<String>,
    /// The branch it merges into: a trunk, in metro and radial.
    pub base: Option<String>,
    /// When it began, in ms; nodes with none keep their order.
    pub time: Option<f64>,
    /// The row it rides in, in lanes.
    pub lane: String,
    /// The island it sits on, in islands.
    pub group: String,
    /// A doc drawn as a star, in radial and force: its disc's radius, and a dot for each node of its tree, with its part in a change.
    pub r: Option<f64>,
    pub dots: Option<Vec<Option<Tone>>>,
    /// A PR's line colour, one of `LINES`.
    pub hue: Option<usize>,
    pub marks: Option<Marks>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum EdgeKind {
    Tree,
    Stack,
    Mention,
    Link,
    Cross,
    Base,
}

/// A line between two nodes: what hangs from what, a stack, a mention, a link you drew, a cross-link, a PR into its branch's hub.
#[derive(Clone, Debug, PartialEq)]
pub struct GEdge {
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
    /// On the way to a change.
    pub lit: bool,
}

impl GEdge {
    pub fn new(from: &str, to: &str, kind: EdgeKind) -> GEdge {
        GEdge {
            from: from.into(),
            to: to.into(),
            kind,
            lit: false,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Default)]
pub enum Shape {
    #[default]
    Radial,
    Metro,
    Lanes,
    Islands,
    Force,
}

impl Shape {
    pub const ALL: [Shape; 5] = [Shape::Radial, Shape::Metro, Shape::Lanes, Shape::Islands, Shape::Force];
    pub fn label(self) -> &'static str {
        match self {
            Shape::Radial => "Radial",
            Shape::Metro => "Metro",
            Shape::Lanes => "Lanes",
            Shape::Islands => "Islands",
            Shape::Force => "Force",
        }
    }
    /// Its name as the settings keep it.
    pub fn key(self) -> &'static str {
        match self {
            Shape::Radial => "radial",
            Shape::Metro => "metro",
            Shape::Lanes => "lanes",
            Shape::Islands => "islands",
            Shape::Force => "force",
        }
    }
    pub fn from_key(k: &str) -> Option<Shape> {
        Shape::ALL.into_iter().find(|s| s.key() == k)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum GroundKind {
    Trunk,
    Line,
    Join,
    Lane,
    Island,
    #[default]
    Ring,
}

/// A piece of a path as a shape draws it: SVG's M, H and C, and a closed line's end, `h 26 m 0 -7 v 14`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Seg {
    M(f64, f64),
    H(f64),
    C(f64, f64, f64, f64, f64, f64),
    Stop,
}

/// Something a shape draws under its nodes: a trunk or a line in metro, a lane, an island, a ring.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ground {
    pub kind: GroundKind,
    pub d: Option<Vec<Seg>>,
    pub label: Option<String>,
    pub lx: Option<f64>,
    pub ly: Option<f64>,
    pub cx: Option<f64>,
    pub cy: Option<f64>,
    pub r: Option<f64>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub w: Option<f64>,
    pub h: Option<f64>,
    /// The state of the PR a line or join belongs to.
    pub state: Option<String>,
    /// The station a join leads to, or a line starts at.
    pub at: Option<String>,
    /// A line's stations in order; drawn through where they are (`track`).
    pub stops: Option<Vec<String>>,
    /// Where a line runs level at a station's height, before or past it: the station's index in stops (-1 for none), a station of
    /// another line, how far from it.
    pub hold: Option<Vec<(i64, String, f64)>>,
    /// A merged line's end: how far past its last station it rises, into the trunk at `ty` or onto its parent's line at `into`'s height.
    pub rise: Option<f64>,
    pub into: Option<String>,
    /// An open line's end: it runs on to now, this far right.
    pub now: Option<f64>,
    /// A closed line's end: a bar.
    pub stop: bool,
    /// The station on its parent's line a join leaves level with; none when it leaves the trunk at `ty`.
    pub from: Option<String>,
    pub ty: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Pt {
    pub x: f64,
    pub y: f64,
}

pub fn pt(x: f64, y: f64) -> Pt {
    Pt { x, y }
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct BBox {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Align {
    Start,
    Middle,
    End,
}

/// Where a node's name and second line draw from its place, by `anchor`, cut to fit; and the box they and its marker fill around it.
#[derive(Clone, Debug, PartialEq)]
pub struct Label {
    pub name: String,
    pub sub: String,
    pub anchor: Align,
    pub x: f64,
    /// The name's baseline, and the second line's.
    pub y: f64,
    pub sy: f64,
    pub bx: BBox,
}

#[derive(Clone, Debug, Default)]
pub struct Plan {
    /// Each node's place: a marker's centre, or a card's in lanes.
    pub pos: HashMap<String, Pt>,
    pub labels: HashMap<String, Label>,
    pub ground: Vec<Ground>,
    pub bx: BBox,
    /// A card's size, in lanes.
    pub card: (f64, f64),
}

/// Which text a width is of: a node's name, a PR's (bold), its second line (mono), a ground's label (small capitals), a hub's (mono).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Font {
    Name,
    Strong,
    Sub,
    Label,
    Hub,
}

/// How wide a text draws, in px.
pub type Measure<'a> = &'a dyn Fn(&str, Font) -> f64;

/// A width guessed from the characters alone, where nothing can measure one: the tests.
pub fn guess(t: &str, font: Font) -> f64 {
    t.encode_utf16().count() as f64
        * match font {
            Font::Name => 6.6,
            Font::Strong => 7.,
            Font::Sub => 6.3,
            Font::Label => 7.8,
            Font::Hub => 7.3,
        }
}

/// How many line colours there are: the palette's, in an order whose neighbours stay apart.
pub const LINES: usize = 7;

/// A line's colour: a PR's by its number, so PRs opened one after another differ; anything else's by its id.
pub fn slot(id: &str) -> usize {
    if let Some((_, n)) = id.rsplit_once(':')
        && !n.is_empty()
        && n.bytes().all(|b| b.is_ascii_digit())
    {
        // As Number() reads it: big ones lose their last digits, as JavaScript's do
        return (n.parse::<f64>().unwrap_or(0.) % LINES as f64) as usize;
    }
    let mut h: i32 = 0;
    for c in id.chars() {
        let mut b = [0u16; 2];
        let unit = c.encode_utf16(&mut b)[0];
        h = h.wrapping_mul(31).wrapping_add(unit as i32);
    }
    (((h % LINES as i32) + LINES as i32) % LINES as i32) as usize
}

/// What hangs from each node (indices), the nodes that hang from none, and whether every node has a time to order them by.
struct ShapeOf {
    kids: HashMap<String, Vec<usize>>,
    roots: Vec<usize>,
    timed: bool,
}

fn shape_of(nodes: &[GNode]) -> ShapeOf {
    let ids: HashSet<&str> = nodes.iter().map(|n| n.id.as_str()).collect();
    let mut kids: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, n) in nodes.iter().enumerate() {
        if let Some(p) = parent_of(n)
            && ids.contains(p)
        {
            kids.entry(p.to_string()).or_default().push(i);
        }
    }
    let timed = !nodes.is_empty() && nodes.iter().all(|n| n.time.is_some());
    let order: HashMap<&str, usize> = nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i)).collect();
    let before = |a: &usize, b: &usize| before(nodes, &order, timed, *a, *b);
    for list in kids.values_mut() {
        list.sort_by(before);
    }
    let mut roots: Vec<usize> = (0..nodes.len())
        .filter(|&i| parent_of(&nodes[i]).is_none_or(|p| !ids.contains(p)))
        .collect();
    roots.sort_by(before);
    ShapeOf { kids, roots, timed }
}

/// A node's parent, as JavaScript's truthiness reads it: an empty one is none.
fn parent_of(n: &GNode) -> Option<&str> {
    n.parent.as_deref().filter(|p| !p.is_empty())
}

/// An order: by time when every node has one, else as given.
fn before(nodes: &[GNode], order: &HashMap<&str, usize>, timed: bool, a: usize, b: usize) -> Ordering {
    if timed {
        nodes[a]
            .time
            .unwrap_or(0.)
            .partial_cmp(&nodes[b].time.unwrap_or(0.))
            .unwrap_or(Ordering::Equal)
    } else {
        order[nodes[a].id.as_str()].cmp(&order[nodes[b].id.as_str()])
    }
}

fn sorted(nodes: &[GNode], list: &mut [usize]) {
    let s = shape_of(nodes);
    let order: HashMap<&str, usize> = nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i)).collect();
    list.sort_by(|a, b| before(nodes, &order, s.timed, *a, *b));
}

/// Each node's line colour, as metro draws its lines: what goes on along a line, a node's first child, takes the line's colour; a node
/// that starts a line, its own. A colour depends on the node and its parents alone, so nothing else shown or hidden repaints it.
pub fn hues(nodes: &[GNode]) -> HashMap<String, usize> {
    let s = shape_of(nodes);
    let mut out = HashMap::new();
    fn walk(i: usize, hue: usize, nodes: &[GNode], kids: &HashMap<String, Vec<usize>>, out: &mut HashMap<String, usize>) {
        out.insert(nodes[i].id.clone(), hue);
        if let Some(k) = kids.get(&nodes[i].id) {
            for (j, &c) in k.iter().enumerate() {
                walk(c, if j == 0 { hue } else { slot(&nodes[c].id) }, nodes, kids, out);
            }
        }
    }
    for &r in &s.roots {
        walk(r, slot(&nodes[r].id), nodes, &s.kids, &mut out);
    }
    out
}

/// The branches PRs merge into as nodes of their own, in radial, force and islands: a hub for each base, and a line from it to each PR
/// on it not stacked on another shown, which hangs from it; in islands each island its own. Metro's trunks are those branches already,
/// and lanes have none.
pub fn hubbed(shape: Shape, nodes: &[GNode], edges: &[GEdge]) -> (Vec<GNode>, Vec<GEdge>) {
    if matches!(shape, Shape::Metro | Shape::Lanes) {
        return (nodes.to_vec(), edges.to_vec());
    }
    let ids: HashSet<&str> = nodes.iter().map(|n| n.id.as_str()).collect();
    let mut hubs: Vec<GNode> = vec![];
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut spokes = vec![];
    let out: Vec<GNode> = nodes
        .iter()
        .map(|n| {
            let Some(base) = &n.base else { return n.clone() };
            if n.parent.as_deref().is_some_and(|p| ids.contains(p)) {
                return n.clone();
            }
            let id = if shape == Shape::Islands {
                format!("hub:{base}@{}", n.group)
            } else {
                format!("hub:{base}")
            };
            match at.get(&id) {
                // First among its PRs, so the order by time holds
                None => {
                    at.insert(id.clone(), hubs.len());
                    hubs.push(GNode {
                        id: id.clone(),
                        label: base.clone(),
                        state: "hub".into(),
                        lane: n.lane.clone(),
                        group: n.group.clone(),
                        time: n.time,
                        ..Default::default()
                    });
                }
                Some(&h) => {
                    if let (Some(a), Some(b)) = (hubs[h].time, n.time) {
                        hubs[h].time = Some(a.min(b));
                    }
                }
            }
            spokes.push(GEdge::new(&id, &n.id, EdgeKind::Base));
            GNode {
                parent: Some(id),
                ..n.clone()
            }
        })
        .collect();
    hubs.extend(out);
    spokes.extend(edges.iter().cloned());
    (hubs, spokes)
}

/// A text cut to a width, an ellipsis at its end; whole when it fits.
pub fn fit(text: &str, w: f64, font: Font, measure: Measure) -> String {
    if measure(text, font) <= w {
        return text.to_string();
    }
    let chars: Vec<char> = text.chars().collect();
    let cut = |m: usize| format!("{}…", chars[..m].iter().collect::<String>().trim_end());
    let (mut lo, mut hi) = (0usize, chars.len().saturating_sub(1));
    while lo < hi {
        let m = (lo + hi).div_ceil(2);
        if measure(&cut(m), font) <= w {
            lo = m;
        } else {
            hi = m - 1;
        }
    }
    cut(lo)
}

pub const CARD: (f64, f64) = (236., 64.);
/// How wide a label may grow in each shape before it's cut.
const WIDE_RADIAL: f64 = 180.;
const WIDE_METRO: f64 = 220.;
const WIDE_ISLANDS: f64 = 160.;
const WIDE_FORCE: f64 = 150.;

/// Whether two boxes come closer than a few px.
fn meets(a: &BBox, b: &BBox, gap: f64) -> bool {
    a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap
}

pub fn shift(b: &BBox, x: f64, y: f64) -> BBox {
    BBox {
        x0: b.x0 + x,
        y0: b.y0 + y,
        x1: b.x1 + x,
        y1: b.y1 + y,
    }
}

/// Whether boxes keep clear of each other and of the ones already placed.
fn clear(boxes: &[BBox], placed: &[BBox]) -> bool {
    boxes
        .iter()
        .enumerate()
        .all(|(i, b)| !placed.iter().any(|o| meets(b, o, 6.)) && !boxes.iter().skip(i + 1).any(|o| meets(b, o, 6.)))
}

/// How far a node's marker reaches from its place: a hub's pill about, a star with its ring of dots, a PR's ring with its marks, else
/// a dot.
pub fn reach(n: &GNode) -> f64 {
    if n.state == "hub" {
        22.
    } else if let Some(r) = n.r.filter(|r| *r != 0.) {
        r + 16.
    } else if n.marks.is_some() {
        12.
    } else {
        9.
    }
}

/// A hub's label: its branch's name inside its pill, which is its box.
fn pill(n: &GNode, measure: Measure) -> Label {
    let name = fit(&n.label, 160., Font::Hub, measure);
    let w = measure(&name, Font::Hub) + 22.;
    Label {
        name,
        sub: String::new(),
        anchor: Align::Middle,
        x: 0.,
        y: 4.,
        sy: 4.,
        bx: BBox {
            x0: -w / 2.,
            y0: -12.,
            x1: w / 2.,
            y1: 12.,
        },
    }
}

fn sub_of(n: &GNode) -> Option<&str> {
    n.sub.as_deref().filter(|s| !s.is_empty())
}

/// A node's label: its name from (x, y) and its second line from (x, sy), by `anchor`, each cut to `w`; its box holds the marker too.
/// A PR's name is measured bold, so it fits when it's news; a hub's is its pill.
#[allow(clippy::too_many_arguments)]
fn label(n: &GNode, anchor: Align, x: f64, y: f64, sy: f64, w: f64, measure: Measure) -> Label {
    if n.state == "hub" {
        return pill(n, measure);
    }
    let font = if n.marks.is_some() { Font::Strong } else { Font::Name };
    let name = fit(&n.label, w, font, measure);
    let sub = sub_of(n).map(|s| fit(s, w, Font::Sub, measure)).unwrap_or_default();
    // The text, and the halo it's drawn with
    let wide = measure(&name, font).max(if sub.is_empty() { 0. } else { measure(&sub, Font::Sub) }) + 3.;
    let x0 = match anchor {
        Align::Start => x - 1.5,
        Align::End => x - wide + 1.5,
        Align::Middle => x - wide / 2.,
    };
    let e = reach(n);
    let has = !sub.is_empty();
    Label {
        bx: BBox {
            x0: x0.min(-e),
            y0: (y - 11.).min(if has { sy - 10. } else { y }).min(-e),
            x1: (x0 + wide).max(e),
            y1: (y + 4.).max(if has { sy + 4. } else { y }).max(e),
        },
        name,
        sub,
        anchor,
        x,
        y,
        sy,
    }
}

/// A label away from a middle: beside the marker on the left and right, above or below it near the top and bottom.
fn outward(n: &GNode, angle: f64, w: f64, measure: Measure) -> Label {
    let (c, s, e) = (angle.cos(), angle.sin(), reach(n));
    let sub = sub_of(n).is_some();
    if c.abs() < 0.34 {
        return if s < 0. {
            label(n, Align::Middle, 0., if sub { -e - 19. } else { -e - 7. }, -e - 6., w, measure)
        } else {
            label(n, Align::Middle, 0., e + 15., e + 28., w, measure)
        };
    }
    label(
        n,
        if c < 0. { Align::End } else { Align::Start },
        if c < 0. { -e - 6. } else { e + 6. },
        if sub { -2. } else { 4. },
        11.,
        w,
        measure,
    )
}

/// JavaScript's Math.round: half up.
fn round(v: f64) -> f64 {
    (v + 0.5).floor()
}
fn r1(v: f64) -> f64 {
    round(v * 10.) / 10.
}

/// A bend from one place to another, level at both ends: from a line to a branch, between stations at two heights.
fn bend(p: Pt, q: Pt) -> Seg {
    let mx = r1((p.x + q.x) / 2.);
    Seg::C(mx, r1(p.y), mx, r1(q.y), r1(q.x), r1(q.y))
}

/// How wide a metro join or rise bends, and how far a join comes in level to its station, clear of the names in its column.
const BEND: f64 = 36.;
const IN: f64 = 14.;

/// A metro line or join as drawn from where its stations are now. A line through each of its stations, at each one's height as far as
/// the lines leaving it or landing on it there, before or past it, and bending between two at two heights; and its end, rising into the
/// trunk or onto its parent's line, a bar, or on to now. A join from just before its station, over the trunk or level with the station
/// of its parent's line it leaves by, coming in level. Nothing while a station has no place.
pub fn track(g: &Ground, at: &dyn Fn(&str) -> Option<Pt>) -> Option<Vec<Seg>> {
    if g.kind == GroundKind::Join {
        let to = at(g.at.as_deref()?)?;
        let from = match &g.from {
            Some(f) => Some(at(f)?),
            None => None,
        };
        let p = pt(to.x - BEND - IN, from.map_or(g.ty.unwrap_or(f64::NAN), |f| f.y));
        let q = pt(to.x - IN, to.y);
        return Some(vec![Seg::M(r1(p.x), r1(p.y)), bend(p, q), Seg::H(r1(to.x))]);
    }
    let stops = g.stops.as_deref().unwrap_or(&[]);
    let pts: Vec<Pt> = stops.iter().map(|id| at(id)).collect::<Option<_>>()?;
    let holds: Vec<(i64, Pt, f64)> = g
        .hold
        .iter()
        .flatten()
        .map(|(i, id, dx)| at(id).map(|q| (*i, q, *dx)))
        .collect::<Option<_>>()?;
    let into = match &g.into {
        Some(i) => Some(at(i)?),
        None => None,
    };
    if pts.is_empty() {
        return None;
    }
    // Each station's stretch at its height, from the first place on it to the last
    let span = |i: usize| {
        let mut lo = pts[i].x;
        let mut hi = pts[i].x;
        for (j, q, dx) in &holds {
            if *j == i as i64 {
                lo = lo.min(q.x + dx);
                hi = hi.max(q.x + dx);
            }
        }
        (lo, hi)
    };
    let mut d = vec![];
    let mut p: Option<Pt> = None;
    for (i, q) in pts.iter().enumerate() {
        let (a, b) = span(i);
        match p {
            Some(p) if (q.y - p.y).abs() < 0.5 => d.push(Seg::H(r1(a))),
            Some(p) => d.push(bend(p, pt(a, q.y))),
            None => d.push(Seg::M(r1(a), r1(q.y))),
        }
        if b > a {
            d.push(Seg::H(r1(b)));
        }
        p = Some(pt(b, q.y));
    }
    let p = p?;
    if let Some(rise) = g.rise {
        let s = pt(p.x.max(pts[pts.len() - 1].x + rise), p.y);
        d.push(Seg::H(r1(s.x)));
        d.push(bend(s, pt(s.x + BEND, into.map_or(g.ty.unwrap_or(f64::NAN), |i| i.y))));
    } else if g.stop {
        d.push(Seg::Stop);
    } else if let Some(now) = g.now {
        d.push(Seg::H(r1(now.max(p.x + 30.))));
    }
    Some(d)
}

/// A path as SVG writes it, for a log or a test's message.
pub fn svg(d: &[Seg]) -> String {
    d.iter()
        .map(|s| match s {
            Seg::M(x, y) => format!("M {x} {y}"),
            Seg::H(x) => format!("H {x}"),
            Seg::C(a, b, c, e, f, g) => format!("C {a} {b}, {c} {e}, {f} {g}"),
            Seg::Stop => "h 26 m 0 -7 v 14".into(),
        })
        .collect::<Vec<_>>()
        .join(" ")
}

struct Laid {
    pos: HashMap<String, Pt>,
    labels: HashMap<String, Label>,
    ground: Vec<Ground>,
}

/// A metro row's height; the gutter before each column, where lines rise out of the column before it, then join the one after.
const LH: f64 = 58.;
const GUTTER: f64 = 2. * BEND + IN;

#[derive(Clone, Copy, PartialEq)]
enum End {
    Rise,
    Stop,
    Now,
}

struct Block {
    base: Option<String>,
    rows: Vec<Option<usize>>,
    ty: Option<f64>,
    top: f64,
}

struct Line {
    ids: Vec<String>,
    up: Option<usize>,
    block: usize,
    row: usize,
    /// Its stations and the lines leaving it still to place; the last column anything happens on it; and how it ends.
    left: i64,
    e: i64,
    end: Option<End>,
}

/// Metro: each base a trunk in the middle of its PRs' rows, in columns in time order. A column takes PRs one after another, each on the
/// free row nearest its trunk, the one below before the one above, until it holds as many as keep the whole about a screen's shape; then
/// the next begins. Each PR on a trunk starts a line, what hangs from a node goes on along its line, the first of it, and the rest start
/// lines of their own, leaving it. A line holds its row while anything is still to come on it, then ends in the next gutter: a merged
/// line back into its trunk, or a stacked one onto its parent's line, a closed one stops, an open one runs on to now. A row a line has
/// left goes to the next line needing one. Lines move between rows only in the gutters, and each column is as wide as its widest name.
/// Without bases (docs), the roots start the lines, down from the top.
fn metro(nodes: &[GNode], measure: Measure) -> Laid {
    let s = shape_of(nodes);
    let by_id: HashMap<&str, usize> = nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i)).collect();
    // A station's name sits above its line and its second line below, so the line runs between them
    let labels: HashMap<String, Label> = nodes
        .iter()
        .map(|n| (n.id.clone(), label(n, Align::Start, -6., -13., 23., WIDE_METRO, measure)))
        .collect();
    let mut blocks: Vec<Block> = vec![];
    let mut lines: Vec<Line> = vec![];
    let mut line_of: HashMap<String, usize> = HashMap::new();

    struct Ctx<'a> {
        nodes: &'a [GNode],
        by_id: &'a HashMap<&'a str, usize>,
        kids: &'a HashMap<String, Vec<usize>>,
        timed: bool,
        lines: &'a mut Vec<Line>,
        line_of: &'a mut HashMap<String, usize>,
        blocks: &'a [Block],
    }
    fn start(cx: &mut Ctx, n: usize, block: usize, up: Option<usize>) {
        let l = cx.lines.len();
        cx.lines.push(Line {
            ids: vec![],
            up,
            block,
            row: 0,
            left: 0,
            e: 0,
            end: None,
        });
        let mut m = Some(n);
        while let Some(i) = m {
            let id = cx.nodes[i].id.clone();
            cx.lines[l].ids.push(id.clone());
            cx.line_of.insert(id.clone(), l);
            cx.lines[l].left += 1;
            let kids = cx.kids.get(&id).cloned().unwrap_or_default();
            for &c in kids.iter().skip(1) {
                cx.lines[l].left += 1;
                start(cx, c, block, Some(l));
            }
            m = kids.first().copied();
        }
        let state = |id: &str| cx.by_id.get(id).map_or("", |&i| cx.nodes[i].state.as_str());
        let last = state(cx.lines[l].ids.last().unwrap());
        let end = if cx.timed && cx.lines[l].ids.iter().any(|id| !matches!(state(id), "merged" | "closed")) {
            Some(End::Now)
        } else if last == "closed" {
            Some(End::Stop)
        } else if last == "merged" && (up.is_some() || cx.blocks[block].base.is_some()) {
            Some(End::Rise)
        } else {
            None
        };
        cx.lines[l].end = end;
    }
    for &r in &s.roots {
        let base = nodes[r].base.clone();
        let b = match blocks.iter().position(|b| b.base == base) {
            Some(b) => b,
            None => {
                blocks.push(Block {
                    base,
                    rows: vec![],
                    ty: None,
                    top: 0.,
                });
                blocks.len() - 1
            }
        };
        let mut cx = Ctx {
            nodes,
            by_id: &by_id,
            kids: &s.kids,
            timed: s.timed,
            lines: &mut lines,
            line_of: &mut line_of,
            blocks: &blocks,
        };
        start(&mut cx, r, b, None);
    }

    // Each node in time, after what it hangs from, to a column; a line's first to a row
    let mut col: HashMap<String, i64> = HashMap::new();
    let cap = 2f64.max(round(((nodes.len() as f64 * (WIDE_METRO + GUTTER)) / (1.4 * LH)).sqrt())) as usize;
    let (mut sweep, mut used) = (0i64, 0usize);
    let free =
        |lines: &[Line], h: Option<usize>, c: i64| h.is_none_or(|h| lines[h].left == 0 && lines[h].end != Some(End::Now) && lines[h].e < c);
    fn done(lines: &mut [Line], l: usize) {
        let Some(up) = lines[l].up else { return };
        // A merged stacked line lands on its parent's line in the gutter after it ends, and that line goes on past it
        if lines[l].end == Some(End::Rise) {
            lines[up].e = lines[up].e.max(lines[l].e + 1);
        }
        lines[up].left -= 1;
        if lines[up].left == 0 {
            done(lines, up);
        }
    }
    struct Placer<'a> {
        nodes: &'a [GNode],
        by_id: &'a HashMap<&'a str, usize>,
        line_of: &'a HashMap<String, usize>,
        col: &'a mut HashMap<String, i64>,
        lines: &'a mut Vec<Line>,
        blocks: &'a mut Vec<Block>,
        sweep: &'a mut i64,
        used: &'a mut usize,
        cap: usize,
    }
    fn place(p: &mut Placer, n: usize, free: &dyn Fn(&[Line], Option<usize>, i64) -> bool) {
        let id = p.nodes[n].id.clone();
        // Nodes no root reaches, stacked round in a loop, have no line
        if p.col.contains_key(&id) || !p.line_of.contains_key(&id) {
            return;
        }
        let up = p.nodes[n].parent.as_deref().and_then(|x| p.by_id.get(x).copied());
        if let Some(u) = up {
            place(p, u, free);
        }
        let l = p.line_of[&id];
        let mut c = (*p.sweep).max(up.map_or(0, |u| p.col.get(&p.nodes[u].id).copied().unwrap_or(0) + 1));
        if id == p.lines[l].ids[0] {
            let b = p.lines[l].block;
            let rows = p.blocks[b].rows.clone();
            let mut r = rows.iter().position(|h| free(p.lines, *h, c));
            // The column full: the next one as soon as a row frees, else a new row
            let soon = rows
                .iter()
                .map(|h| {
                    let h = &p.lines[h.unwrap()];
                    if h.left == 0 && h.end != Some(End::Now) {
                        h.e + 1
                    } else {
                        i64::MAX
                    }
                })
                .min()
                .unwrap_or(i64::MAX);
            if r.is_none() && *p.used >= p.cap && soon < i64::MAX {
                let c2 = c.max(soon);
                r = rows.iter().position(|h| free(p.lines, *h, c2));
                c = c2;
            }
            let r = match r {
                Some(r) => r,
                None => {
                    *p.used += 1;
                    rows.len()
                }
            };
            let rows = &mut p.blocks[b].rows;
            if r == rows.len() {
                rows.push(Some(l));
            } else {
                rows[r] = Some(l);
            }
            p.lines[l].row = r;
            if let Some(u) = p.lines[l].up {
                p.lines[u].e = p.lines[u].e.max(c);
            }
        }
        p.col.insert(id, c);
        *p.sweep = c;
        p.lines[l].e = p.lines[l].e.max(c);
        p.lines[l].left -= 1;
        if p.lines[l].left == 0 {
            done(p.lines, l);
        }
    }
    let mut order: Vec<usize> = (0..nodes.len()).collect();
    sorted(nodes, &mut order);
    {
        let mut p = Placer {
            nodes,
            by_id: &by_id,
            line_of: &line_of,
            col: &mut col,
            lines: &mut lines,
            blocks: &mut blocks,
            sweep: &mut sweep,
            used: &mut used,
            cap,
        };
        for n in order {
            place(&mut p, n, &free);
        }
    }

    // Each column as wide as its widest name, a gutter before it; each trunk, then its rows
    let last = lines.iter().map(|l| l.e).max().unwrap_or(0).max(0) + 2;
    let mut wide = vec![0f64; last as usize + 1];
    for (id, &c) in &col {
        wide[c as usize] = wide[c as usize].max(labels[id].bx.x1);
    }
    let mut xs = vec![GUTTER];
    for c in 1..=last as usize {
        xs.push(xs[c - 1] + wide[c - 1] + 6. + GUTTER);
    }
    let gutter = |c: i64| xs[c as usize] - GUTTER;
    // Each band in turn, a row apart: a trunk in the middle of its rows, the first below it, the next above, and on out; without one
    // (docs), its rows down from the top
    let mut y = 0.;
    for b in blocks.iter_mut() {
        if b.base.is_none() {
            b.top = y;
        } else {
            b.ty = Some(y + (b.rows.len() >> 1) as f64 * LH);
        }
        y += (b.rows.len() + 2) as f64 * LH;
    }
    let y_of = |l: &Line| {
        let b = &blocks[l.block];
        match b.ty {
            None => b.top + l.row as f64 * LH,
            Some(ty) => ty + if l.row % 2 == 1 { -1. } else { 1. } * ((l.row >> 1) + 1) as f64 * LH,
        }
    };
    let pos: HashMap<String, Pt> = col
        .iter()
        .map(|(id, &c)| (id.clone(), pt(xs[c as usize], y_of(&lines[line_of[id]]))))
        .collect();

    // Where a line leaves l or lands on it in column c's gutter, across from a station of its own: level with l's station in column c,
    // else its last before, whose stretch reaches out to there
    let mut hold: HashMap<usize, Vec<(i64, String, f64)>> = HashMap::new();
    let mut meet = |l: usize, c: i64, id: &str, dx: f64| -> Option<String> {
        let i = lines[l].ids.iter().rposition(|s| col[s] <= c).map_or(-1, |i| i as i64);
        hold.entry(l).or_default().push((i, id.to_string(), dx));
        (i >= 0).then(|| lines[l].ids[i as usize].clone())
    };
    let mut ground: Vec<Ground> = vec![];
    let state = |id: &str| nodes[by_id[id]].state.clone();
    let mut drawn: Vec<Ground> = vec![];
    for l in 0..lines.len() {
        let (first, end) = (lines[l].ids[0].clone(), lines[l].ids.last().unwrap().clone());
        let c = col[&first];
        let st = state(&first);
        // In from the trunk or off its parent's line, in the gutter before its first station
        if let Some(up) = lines[l].up {
            let from = meet(up, c, &first, -BEND - IN);
            ground.push(Ground {
                kind: GroundKind::Join,
                at: Some(first.clone()),
                from,
                state: Some(st),
                ..Default::default()
            });
        } else if let Some(ty) = blocks[lines[l].block].ty {
            ground.push(Ground {
                kind: GroundKind::Join,
                at: Some(first.clone()),
                ty: Some(ty),
                state: Some(st),
                ..Default::default()
            });
        }
        let mut g = Ground {
            kind: GroundKind::Line,
            stops: Some(lines[l].ids.clone()),
            state: Some(state(&end)),
            at: Some(first),
            ..Default::default()
        };
        // Out in the gutter after it ends
        let rise = gutter(lines[l].e + 1) - pos[&end].x;
        match (lines[l].end, lines[l].up) {
            (Some(End::Now), _) => g.now = Some(gutter(last)),
            (Some(End::Stop), _) => g.stop = true,
            (Some(End::Rise), Some(up)) => {
                g.rise = Some(rise);
                g.into = meet(up, lines[l].e + 1, &end, rise + BEND);
            }
            (Some(End::Rise), None) => {
                g.rise = Some(rise);
                g.ty = blocks[lines[l].block].ty;
            }
            _ => {}
        }
        drawn.push(g);
    }
    for (l, g) in drawn.iter_mut().enumerate() {
        if let Some(h) = hold.remove(&l) {
            g.hold = Some(h);
        }
    }
    ground.extend(drawn);
    // Each trunk's name at its left end, in line with it, clear of the lines leaving it up and down
    for b in &blocks {
        let Some(ty) = b.ty else { continue };
        let name = fit(b.base.as_deref().unwrap_or(""), 220., Font::Label, measure);
        ground.push(Ground {
            kind: GroundKind::Trunk,
            d: Some(vec![Seg::M(-20., ty), Seg::H(r1(gutter(last) + 30.))]),
            lx: Some(-28. - measure(&name, Font::Label)),
            ly: Some(ty + 4.),
            label: Some(name),
            x: Some(-20.),
            y: Some(ty),
            w: Some(gutter(last) + 50.),
            h: Some(0.),
            ..Default::default()
        });
    }
    Laid { pos, labels, ground }
}

/// Groups in the order each first shows, as Map.groupBy does.
fn group_by(nodes: &[GNode], key: impl Fn(&GNode) -> &str) -> Vec<(String, Vec<usize>)> {
    let mut out: Vec<(String, Vec<usize>)> = vec![];
    let mut at: HashMap<String, usize> = HashMap::new();
    for (i, n) in nodes.iter().enumerate() {
        let k = key(n);
        match at.get(k) {
            Some(&g) => out[g].1.push(i),
            None => {
                at.insert(k.to_string(), out.len());
                out.push((k.to_string(), vec![i]));
            }
        }
    }
    out
}

/// Lanes: a row of cards for each lane, in time or in order, one card after another; a card's name and second line cut to it.
fn lanes(nodes: &[GNode], measure: Measure) -> Laid {
    let (w, h) = CARD;
    let mut pos = HashMap::new();
    let mut labels = HashMap::new();
    let mut ground = vec![];
    let lh = h + 48.;
    let lab = 132.;
    for (i, (name, mut list)) in group_by(nodes, |n| n.lane.as_str()).into_iter().enumerate() {
        let y = i as f64 * lh;
        sorted(nodes, &mut list);
        for (j, &n) in list.iter().enumerate() {
            pos.insert(nodes[n].id.clone(), pt(lab + j as f64 * (w + 28.) + w / 2., y));
            // After its marker, both lines within the card
            let mut l = label(
                &nodes[n],
                Align::Start,
                -w / 2. + 34.,
                -h / 2. + 25.,
                -h / 2. + 45.,
                w - 42.,
                measure,
            );
            l.bx = BBox {
                x0: -w / 2.,
                y0: -h / 2.,
                x1: w / 2.,
                y1: h / 2.,
            };
            labels.insert(nodes[n].id.clone(), l);
        }
        ground.push(Ground {
            kind: GroundKind::Lane,
            label: Some(fit(&name, lab - 30., Font::Label, measure)),
            x: Some(-16.),
            y: Some(y - h / 2. - 14.),
            w: Some(lab + list.len() as f64 * (w + 28.) + 4.),
            h: Some(h + 28.),
            lx: Some(0.),
            ly: Some(y + 4.),
            ..Default::default()
        });
    }
    Laid { pos, labels, ground }
}

/// Islands: each group an island, its nodes around its middle, each label away from it, as close in as the labels allow; its name above
/// them all; its hubs side by side in its middle, inside the ring. The islands in rows, each as wide as what it holds.
fn islands(nodes: &[GNode], measure: Measure) -> Laid {
    let mut pos = HashMap::new();
    let mut labels = HashMap::new();
    let mut ground = vec![];
    struct Isle {
        title: String,
        list: Vec<usize>,
        ls: Vec<Label>,
        ring: f64,
        r: f64,
        top: f64,
        ext: BBox,
        hubs: Vec<usize>,
        hls: Vec<Label>,
        at: Vec<f64>,
    }
    let angle = |j: usize, len: usize| {
        if len == 1 {
            PI / 2.
        } else {
            (j as f64 / len as f64) * 2. * PI - PI / 2.
        }
    };
    let isles: Vec<Isle> = group_by(nodes, |n| n.group.as_str())
        .into_iter()
        .map(|(name, all)| {
            let hubs: Vec<usize> = all.iter().copied().filter(|&i| nodes[i].state == "hub").collect();
            let mut list: Vec<usize> = all.iter().copied().filter(|&i| nodes[i].state != "hub").collect();
            sorted(nodes, &mut list);
            let hls: Vec<Label> = hubs.iter().map(|&h| pill(&nodes[h], measure)).collect();
            let span = hls.iter().fold(-14., |s, l| s + l.bx.x1 - l.bx.x0 + 14.);
            let mut hx = -span / 2.;
            let at: Vec<f64> = hls
                .iter()
                .map(|l| {
                    let x = hx - l.bx.x0;
                    hx += l.bx.x1 - l.bx.x0 + 14.;
                    x
                })
                .collect();
            let placed: Vec<BBox> = hls.iter().zip(&at).map(|(l, x)| shift(&l.bx, *x, 0.)).collect();
            let len = list.len();
            let ls: Vec<Label> = list
                .iter()
                .enumerate()
                .map(|(j, &n)| outward(&nodes[n], angle(j, len), WIDE_ISLANDS, measure))
                .collect();
            let boxes = |r: f64| -> Vec<BBox> {
                (0..len)
                    .map(|j| shift(&ls[j].bx, angle(j, len).cos() * r, angle(j, len).sin() * r))
                    .collect()
            };
            let mut ring = if len == 1 && hubs.is_empty() { 0. } else { 36. };
            let mut k = 0;
            while ring != 0. && k < 500 && !clear(&boxes(ring), &placed) {
                ring += 6.;
                k += 1;
            }
            let r = (ring + 28.).max(span / 2. + 16.);
            let mut bs = boxes(ring);
            bs.extend(placed.iter().copied());
            let title = fit(&name, 240., Font::Label, measure);
            let top = bs.iter().map(|b| b.y0).fold(-r, f64::min) - 10.;
            let half = measure(&title, Font::Label) / 2.;
            let ext = BBox {
                x0: bs.iter().map(|b| b.x0).fold((-r).min(-half), f64::min),
                y0: top - 12.,
                x1: bs.iter().map(|b| b.x1).fold(r.max(half), f64::max),
                y1: bs.iter().map(|b| b.y1).fold(r, f64::max),
            };
            Isle {
                title,
                list,
                ls,
                ring,
                r,
                top,
                ext,
                hubs,
                hls,
                at,
            }
        })
        .collect();
    let width = 560f64.max(
        isles
            .iter()
            .map(|i| (i.ext.x1 - i.ext.x0) * (i.ext.y1 - i.ext.y0))
            .sum::<f64>()
            .sqrt()
            * 1.5,
    );
    let (mut x, mut y, mut row) = (0., 0., 0f64);
    for i in &isles {
        let (w, h) = (i.ext.x1 - i.ext.x0, i.ext.y1 - i.ext.y0);
        if x > 0. && x + w > width {
            (x, y, row) = (0., y + row + 48., 0.);
        }
        let (cx, cy) = (x - i.ext.x0, y - i.ext.y0);
        ground.push(Ground {
            kind: GroundKind::Island,
            label: Some(i.title.clone()),
            cx: Some(cx),
            cy: Some(cy),
            r: Some(i.r),
            lx: Some(cx),
            ly: Some(cy + i.top),
            ..Default::default()
        });
        let len = i.list.len();
        for (j, &n) in i.list.iter().enumerate() {
            let a = angle(j, len);
            pos.insert(nodes[n].id.clone(), pt(cx + a.cos() * i.ring, cy + a.sin() * i.ring));
            labels.insert(nodes[n].id.clone(), i.ls[j].clone());
        }
        for (j, &h) in i.hubs.iter().enumerate() {
            pos.insert(nodes[h].id.clone(), pt(cx + i.at[j], cy));
            labels.insert(nodes[h].id.clone(), i.hls[j].clone());
        }
        x += w + 56.;
        row = row.max(h);
    }
    Laid { pos, labels, ground }
}

/// Radial: the one root that holds the rest in the middle, the roots it can't reach on a ring of their own outside; a lone hub in the
/// middle, several on the first ring; else the bases in the middle, named, and their roots on the first ring. What hangs from each
/// further out, within its share of the circle. Each label points away from the middle, and each ring sits as close in as its labels
/// allow, clear of each other and of all inside it.
fn radial(nodes: &[GNode], measure: Measure) -> Laid {
    let s = shape_of(nodes);
    let mut pos = HashMap::new();
    let mut labels = HashMap::new();
    let mut ground = vec![];
    let mut leaves: HashMap<usize, f64> = HashMap::new();
    fn count(n: usize, nodes: &[GNode], kids: &HashMap<String, Vec<usize>>, leaves: &mut HashMap<usize, f64>) -> f64 {
        if let Some(&c) = leaves.get(&n) {
            return c;
        }
        let sum: f64 = kids
            .get(&nodes[n].id)
            .map(|k| k.iter().map(|&c| count(c, nodes, kids, leaves)).sum())
            .unwrap_or(0.);
        let c = if sum == 0. { 1. } else { sum };
        leaves.insert(n, c);
        c
    }
    let mut rings: Vec<Option<Vec<(usize, f64)>>> = vec![];
    #[allow(clippy::too_many_arguments)]
    fn spread(
        list: &[usize],
        depth: usize,
        mut from: f64,
        span: f64,
        nodes: &[GNode],
        kids: &HashMap<String, Vec<usize>>,
        leaves: &mut HashMap<usize, f64>,
        rings: &mut Vec<Option<Vec<(usize, f64)>>>,
    ) {
        let total: f64 = list.iter().map(|&n| count(n, nodes, kids, leaves)).sum();
        for &n in list {
            let s = span * count(n, nodes, kids, leaves) / total;
            if rings.len() <= depth {
                rings.resize(depth + 1, None);
            }
            rings[depth].get_or_insert_with(Vec::new).push((n, from + s / 2. - PI / 2.));
            let k = kids.get(&nodes[n].id).cloned().unwrap_or_default();
            spread(&k, depth + 1, from, s, nodes, kids, leaves, rings);
            from += s;
        }
    }
    // What the first ring keeps clear of: the root in the middle, or the core
    let mut placed: Vec<BBox> = vec![];
    let roots = &s.roots;
    let hub = roots.first().copied();
    let rest: Vec<usize> = roots.iter().skip(1).copied().collect();
    let no_base = |n: &GNode| n.base.as_deref().is_none_or(str::is_empty);
    if let Some(h) = hub
        && no_base(&nodes[h])
        && (rest.is_empty() || (nodes[h].state != "hub" && s.kids.contains_key(&nodes[h].id)))
    {
        let e = reach(&nodes[h]);
        let l = label(&nodes[h], Align::Middle, 0., e + 15., e + 28., WIDE_RADIAL, measure);
        pos.insert(nodes[h].id.clone(), pt(0., 0.));
        placed.push(l.bx);
        labels.insert(nodes[h].id.clone(), l);
        let k = s.kids.get(&nodes[h].id).cloned().unwrap_or_default();
        spread(&k, 1, 0., 2. * PI, nodes, &s.kids, &mut leaves, &mut rings);
        if !rest.is_empty() {
            let d = if rings.is_empty() { 1 } else { rings.len() };
            spread(&rest, d, 0., 2. * PI, nodes, &s.kids, &mut leaves, &mut rings);
        }
    } else {
        // The hubs name their branches themselves: no core
        if !roots.iter().all(|&r| nodes[r].state == "hub") {
            let mut bases: Vec<&str> = vec![];
            for &r in roots {
                if let Some(b) = nodes[r].base.as_deref().filter(|b| !b.is_empty())
                    && !bases.contains(&b)
                {
                    bases.push(b);
                }
            }
            let bases = bases.join(" · ");
            let name = if bases.is_empty() {
                String::new()
            } else {
                fit(&bases, 180., Font::Label, measure)
            };
            let r = 26f64.max(if name.is_empty() { 0. } else { measure(&name, Font::Label) } / 2. + 12.);
            ground.push(Ground {
                kind: GroundKind::Ring,
                cx: Some(0.),
                cy: Some(0.),
                r: Some(r),
                label: (!name.is_empty()).then_some(name),
                ..Default::default()
            });
            placed.push(BBox {
                x0: -r - 4.,
                y0: -r - 4.,
                x1: r + 4.,
                y1: r + 4.,
            });
        }
        spread(roots, 1, 0., 2. * PI, nodes, &s.kids, &mut leaves, &mut rings);
    }
    let mut big_r = 0f64;
    for (d, ring) in rings.iter().enumerate() {
        let Some(ring) = ring else { continue };
        let ls: Vec<Label> = ring.iter().map(|&(n, a)| outward(&nodes[n], a, WIDE_RADIAL, measure)).collect();
        let boxes = |r: f64| -> Vec<BBox> {
            ring.iter()
                .zip(&ls)
                .map(|(&(_, a), l)| shift(&l.bx, a.cos() * r, a.sin() * r))
                .collect()
        };
        let most = ring.iter().map(|&(n, _)| reach(&nodes[n])).fold(f64::NEG_INFINITY, f64::max);
        big_r = (big_r + 2. * most + 60.).max(if d == 1 { 110. } else { 0. });
        let mut k = 0;
        while k < 500 && !clear(&boxes(big_r), &placed) {
            big_r += 6.;
            k += 1;
        }
        for (&(n, a), l) in ring.iter().zip(ls.iter()) {
            pos.insert(nodes[n].id.clone(), pt(a.cos() * big_r, a.sin() * big_r));
            labels.insert(nodes[n].id.clone(), l.clone());
        }
        placed.extend(boxes(big_r));
        ground.push(Ground {
            kind: GroundKind::Ring,
            cx: Some(0.),
            cy: Some(0.),
            r: Some(big_r),
            ..Default::default()
        });
    }
    Laid { pos, labels, ground }
}

/// A node of the force shape: where it is, how fast it moves, where it's held if it is, the box it keeps clear, and how hard it pushes.
#[derive(Clone, Debug, PartialEq)]
pub struct Body {
    pub x: f64,
    pub y: f64,
    pub vx: f64,
    pub vy: f64,
    pub fx: Option<f64>,
    pub fy: Option<f64>,
    pub bx: BBox,
    /// A hub pushes harder, so hubs part and each gathers its own PRs: 1 when not said.
    pub k: Option<f64>,
}

/// The force shape running: its bodies, its links (two bodies, a strength and a length), and its heat, cooling toward `target`; the
/// room boxes keep between them, a few px unless said.
#[derive(Clone, Debug)]
pub struct Sim {
    pub bodies: Vec<Body>,
    pub links: Vec<(usize, usize, f64, f64)>,
    pub alpha: f64,
    pub target: f64,
    pub gap: Option<f64>,
}

const F_LENGTH: f64 = 110.;
const F_CHARGE: f64 = 300.;
const F_CENTER: f64 = 0.1;
const F_FRICTION: f64 = 0.4;
const F_DECAY: f64 = 0.035;
const F_FLOOR: f64 = 0.005;
const F_GAP: f64 = 4.;

/// One tick of the force shape: links pull toward their length, every pair pushes apart and out of each other's boxes, the middle pulls.
pub fn step(s: &mut Sim) {
    let alpha = s.alpha;
    let gap = s.gap.unwrap_or(F_GAP);
    let b = &mut s.bodies;
    for &(i, j, k, length) in &s.links {
        let (p, q) = (&b[i], &b[j]);
        let dx = q.x + q.vx - p.x - p.vx;
        let dy = q.y + q.vy - p.y - p.vy;
        let d = {
            let h = dx.hypot(dy);
            if h == 0. { 1. } else { h }
        };
        let f = ((d - length) / d) * alpha * k * 0.5;
        b[j].vx -= dx * f;
        b[j].vy -= dy * f;
        b[i].vx += dx * f;
        b[i].vy += dy * f;
    }
    // Plain loops and sums: this runs for every pair, every frame
    let n = b.len();
    for i in 0..n {
        let (left, right) = b.split_at_mut(i + 1);
        let p = &mut left[i];
        for (jj, q) in right.iter_mut().enumerate() {
            let j = i + 1 + jj;
            let mut dx = q.x - p.x;
            let mut dy = q.y - p.y;
            // Two on one spot part along a direction of their own
            if dx == 0. && dy == 0. {
                let (a, b) = (((i * 7 + j * 13) % 11) as f64 - 5., ((i * 11 + j * 3) % 7) as f64 - 3.);
                dx = if a == 0. { 1. } else { a };
                dy = if b == 0. { 1. } else { b };
            }
            let w = (F_CHARGE * alpha * p.k.unwrap_or(1.) * q.k.unwrap_or(1.)) / (dx * dx + dy * dy).max(400.);
            p.vx -= dx * w;
            p.vy -= dy * w;
            q.vx += dx * w;
            q.vy += dy * w;
            // Boxes kept a few px apart, so two that rest against each other don't touch
            let ox = (p.x + p.bx.x1).min(q.x + q.bx.x1) - (p.x + p.bx.x0).max(q.x + q.bx.x0) + gap;
            if ox <= 0. {
                continue;
            }
            let oy = (p.y + p.bx.y1).min(q.y + q.bx.y1) - (p.y + p.bx.y0).max(q.y + q.bx.y0) + gap;
            if oy <= 0. {
                continue;
            }
            if ox < oy {
                let m = ox * 0.25 * if dx < 0. { -1. } else { 1. };
                p.vx -= m;
                q.vx += m;
            } else {
                let m = oy * 0.25 * if dy < 0. { -1. } else { 1. };
                p.vy -= m;
                q.vy += m;
            }
        }
    }
    for p in b.iter_mut() {
        if let Some(fx) = p.fx {
            p.x = fx;
            p.y = p.fy.unwrap_or(p.y);
            p.vx = 0.;
            p.vy = 0.;
            continue;
        }
        p.vx = (p.vx - p.x * F_CENTER * alpha) * (1. - F_FRICTION);
        p.vy = (p.vy - p.y * F_CENTER * alpha) * (1. - F_FRICTION);
        p.x += p.vx;
        p.y += p.vy;
    }
    s.alpha += (s.target - s.alpha) * F_DECAY;
}

/// Whether any two bodies' boxes meet.
fn tangled(b: &[Body]) -> bool {
    for i in 0..b.len() {
        for j in i + 1..b.len() {
            let (p, q) = (&b[i], &b[j]);
            if p.x + p.bx.x0 < q.x + q.bx.x1
                && q.x + q.bx.x0 < p.x + p.bx.x1
                && p.y + p.bx.y0 < q.y + q.bx.y1
                && q.y + q.bx.y0 < p.y + p.bx.y1
            {
                return true;
            }
        }
    }
    false
}

/// Whether the force shape has cooled, and nothing keeps it warm: it stops.
pub fn settled(s: &Sim) -> bool {
    s.alpha < F_FLOOR && s.target < F_FLOOR
}

/// The force shape over a graph's nodes where `at` has them, each keeping its label's box clear; a hub's links each pull less.
pub fn simulate(nodes: &[GNode], edges: &[GEdge], at: &HashMap<String, Pt>, labels: &HashMap<String, Label>, alpha: f64) -> Sim {
    let index: HashMap<&str, usize> = nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i)).collect();
    let mut seen: HashSet<(usize, usize)> = HashSet::new();
    let mut pairs: Vec<(usize, usize)> = vec![];
    let mut degree = vec![0usize; nodes.len()];
    for e in edges {
        let (Some(&a), Some(&b)) = (index.get(e.from.as_str()), index.get(e.to.as_str())) else {
            continue;
        };
        if a == b || !seen.insert((a.min(b), a.max(b))) {
            continue;
        }
        pairs.push((a, b));
        degree[a] += 1;
        degree[b] += 1;
    }
    Sim {
        bodies: nodes
            .iter()
            .map(|n| {
                let q = at.get(&n.id).copied().unwrap_or_default();
                Body {
                    x: q.x,
                    y: q.y,
                    vx: 0.,
                    vy: 0.,
                    fx: None,
                    fy: None,
                    bx: labels.get(&n.id).map(|l| l.bx).unwrap_or_default(),
                    k: (n.state == "hub").then_some(4.),
                }
            })
            .collect(),
        // Big markers, stars, keep their links longer, by how far each reaches past a dot
        links: pairs
            .into_iter()
            .map(|(a, b)| {
                (
                    a,
                    b,
                    1. / degree[a].min(degree[b]) as f64,
                    F_LENGTH + reach(&nodes[a]) + reach(&nodes[b]) - 18.,
                )
            })
            .collect(),
        alpha,
        target: 0.,
        gap: None,
    }
}

/// Force: from a sunflower, every node its own place, to where the links, the pushing and the pull to the middle settle; a node pinned
/// held at its pin the while, so the rest settle around it.
fn force(nodes: &[GNode], edges: &[GEdge], measure: Measure, pins: Option<&HashMap<String, Pt>>) -> Laid {
    let labels: HashMap<String, Label> = nodes
        .iter()
        .map(|n| {
            let e = reach(n);
            (n.id.clone(), label(n, Align::Middle, 0., e + 15., e + 28., WIDE_FORCE, measure))
        })
        .collect();
    let seed: HashMap<String, Pt> = nodes
        .iter()
        .enumerate()
        .map(|(i, n)| {
            let q = pins.and_then(|p| p.get(&n.id)).copied().unwrap_or_else(|| {
                let (r, a) = (30. * (i as f64 + 0.5).sqrt(), i as f64 * 2.39996);
                pt(r * a.cos(), r * a.sin())
            });
            (n.id.clone(), q)
        })
        .collect();
    let mut s = simulate(nodes, edges, &seed, &labels, 1.);
    for (i, n) in nodes.iter().enumerate() {
        if let Some(q) = pins.and_then(|p| p.get(&n.id)) {
            s.bodies[i].fx = Some(q.x);
            s.bodies[i].fy = Some(q.y);
        }
    }
    while !settled(&s) {
        step(&mut s);
    }
    // Cooled, a crowd round a busy hub can still hold names over each other: the boxes alone push on, every pull off, asking more room
    // than they keep, so the crowd spreads, until none meet
    s.alpha = 0.;
    s.gap = Some(12.);
    let mut k = 0;
    while k < 600 && tangled(&s.bodies) {
        for _ in 0..20 {
            step(&mut s);
        }
        k += 20;
    }
    Laid {
        pos: nodes.iter().zip(&s.bodies).map(|(n, b)| (n.id.clone(), pt(b.x, b.y))).collect(),
        labels,
        ground: vec![],
    }
}

/// Where a shape puts a graph's nodes and their labels, what it draws under them, and the box they fill. A node pinned, dropped there by
/// hand, stays at its pin; metro's lines are drawn through where their stations end up.
pub fn plan(shape: Shape, nodes: &[GNode], edges: &[GEdge], measure: Measure, pins: Option<&HashMap<String, Pt>>) -> Plan {
    let Laid {
        mut pos,
        labels,
        mut ground,
    } = match shape {
        Shape::Force => force(nodes, edges, measure, pins),
        Shape::Metro => metro(nodes, measure),
        Shape::Lanes => lanes(nodes, measure),
        Shape::Islands => islands(nodes, measure),
        Shape::Radial => radial(nodes, measure),
    };
    for (id, q) in pins.into_iter().flatten() {
        if let Some(p) = pos.get_mut(id) {
            *p = *q;
        }
    }
    for g in ground.iter_mut() {
        if matches!(g.kind, GroundKind::Line | GroundKind::Join) {
            g.d = track(g, &|id| pos.get(id).copied());
        }
    }
    let mut boxes: Vec<BBox> = pos
        .iter()
        .filter_map(|(id, q)| labels.get(id).map(|l| shift(&l.bx, q.x, q.y)))
        .collect();
    for g in &ground {
        if let (Some(cx), Some(cy), Some(r)) = (g.cx, g.cy, g.r) {
            boxes.push(BBox {
                x0: cx - r,
                y0: cy - r,
                x1: cx + r,
                y1: cy + r,
            });
        }
        if let (Some(x), Some(y), Some(w), Some(h)) = (g.x, g.y, g.w, g.h) {
            boxes.push(BBox {
                x0: x,
                y0: y,
                x1: x + w,
                y1: y + h,
            });
        }
        if let (Some(lx), Some(ly), Some(l)) = (g.lx, g.ly, g.label.as_deref().filter(|l| !l.is_empty())) {
            let w = measure(l, Font::Label);
            let x0 = if g.kind == GroundKind::Island { lx - w / 2. } else { lx };
            boxes.push(BBox {
                x0,
                y0: ly - 12.,
                x1: x0 + w,
                y1: ly + 4.,
            });
        }
    }
    let bx = if boxes.is_empty() {
        BBox {
            x0: -200.,
            y0: -200.,
            x1: 200.,
            y1: 200.,
        }
    } else {
        BBox {
            x0: boxes.iter().map(|b| b.x0).fold(f64::INFINITY, f64::min) - 40.,
            y0: boxes.iter().map(|b| b.y0).fold(f64::INFINITY, f64::min) - 40.,
            x1: boxes.iter().map(|b| b.x1).fold(f64::NEG_INFINITY, f64::max) + 40.,
            y1: boxes.iter().map(|b| b.y1).fold(f64::NEG_INFINITY, f64::max) + 40.,
        }
    };
    Plan {
        pos,
        labels,
        ground,
        bx,
        card: CARD,
    }
}

/// An ISO 8601 time in ms since the epoch, as Date.parse reads one; None when it isn't one.
pub fn iso_ms(s: &str) -> Option<f64> {
    let (date, time) = s.split_once('T').unwrap_or((s, "00:00:00Z"));
    let mut d = date.split('-');
    let (y, m, day): (i64, i64, i64) = (d.next()?.parse().ok()?, d.next()?.parse().ok()?, d.next()?.parse().ok()?);
    let hms = time.get(..8)?;
    let mut t = hms.split(':');
    let (h, mi, sec): (i64, i64, i64) = (t.next()?.parse().ok()?, t.next()?.parse().ok()?, t.next()?.parse().ok()?);
    let rest = &time[8..];
    let (frac, zone) = match rest.strip_prefix('.') {
        Some(r) => {
            let n = r.find(|c: char| !c.is_ascii_digit()).unwrap_or(r.len());
            (format!("0.{}", &r[..n]).parse::<f64>().unwrap_or(0.), &r[n..])
        }
        None => (0., rest),
    };
    let off = match zone.get(..1) {
        Some(sign @ ("+" | "-")) => {
            let hh: i64 = zone.get(1..3)?.parse().ok()?;
            let mm: i64 = zone.get(4..6).and_then(|x| x.parse().ok()).unwrap_or(0);
            (hh * 3600 + mm * 60) * if sign == "+" { 1 } else { -1 }
        }
        _ => 0,
    };
    let (y2, m2) = if m <= 2 { (y - 1, m + 12) } else { (y, m) };
    let days = 365 * y2 + y2.div_euclid(4) - y2.div_euclid(100) + y2.div_euclid(400) + (153 * (m2 - 3) + 2) / 5 + day - 719_469;
    Some(((days * 86_400 + h * 3600 + mi * 60 + sec - off) as f64 + frac) * 1000.)
}

/// A tree doc as the outline shows it: its depth under the root, and whether the root can't reach it.
#[derive(Clone, Debug, PartialEq)]
pub struct OutlineRow {
    pub path: String,
    pub title: String,
    pub depth: usize,
    pub loose: bool,
}

/// The tree docs as a graph: each hangs from its parent in the root tree, cross-links between them; lanes and islands by the area of the
/// root tree each is in, the root's child it hangs under. `lit` holds the docs on the way to a change, and their lines light up.
pub fn docs_graph(
    rows: &[OutlineRow],
    changed: &HashSet<String>,
    lit: &HashSet<String>,
    cross: &[(String, String)],
) -> (Vec<GNode>, Vec<GEdge>) {
    let mut up: Vec<String> = vec![];
    let titles: HashMap<&str, &str> = rows.iter().map(|r| (r.path.as_str(), r.title.as_str())).collect();
    let nodes: Vec<GNode> = rows
        .iter()
        .map(|r| {
            up.resize(r.depth + 1, String::new());
            up[r.depth] = r.path.clone();
            let area = up
                .get(r.depth.min(1))
                .and_then(|p| titles.get(p.as_str()))
                .map_or(r.title.clone(), |t| t.to_string());
            GNode {
                id: r.path.clone(),
                label: r.title.clone(),
                sub: Some(r.path.clone()),
                state: if r.depth == 0 && !r.loose {
                    "root"
                } else if r.loose {
                    "loose"
                } else if changed.contains(&r.path) {
                    "chg"
                } else if lit.contains(&r.path) {
                    "lit"
                } else {
                    "plain"
                }
                .into(),
                parent: (r.depth > 0).then(|| up[r.depth - 1].clone()).filter(|p| !p.is_empty()),
                lane: area.clone(),
                group: area,
                ..Default::default()
            }
        })
        .collect();
    let mut edges: Vec<GEdge> = nodes
        .iter()
        .filter_map(|n| {
            let p = n.parent.as_ref()?;
            Some(GEdge {
                lit: lit.contains(p) && lit.contains(&n.id),
                ..GEdge::new(p, &n.id, EdgeKind::Tree)
            })
        })
        .collect();
    edges.extend(cross.iter().map(|(a, b)| GEdge::new(a, b, EdgeKind::Cross)));
    (nodes, edges)
}

/// The PRs as a graph: each on the one it's stacked on, else on the branch it merges into, the PRs it names, the links you drew. Lanes:
/// a stack's own, else its base's; islands: the flow most of its files are in, so PRs on one flow sit together. Each its line's colour,
/// and its checks, a conflict and a parent that moved on, for its marker.
pub fn prs_graph(g: &PrGraph, links: &[PrLink], flow_of: &dyn Fn(&str) -> Option<String>) -> (Vec<GNode>, Vec<GEdge>) {
    let by_id: HashMap<&str, &crate::types::Pr> = g.prs.iter().map(|p| (p.id.as_str(), p)).collect();
    // The bottom of a stack; a stack that goes round ends where it would come back
    fn top<'a>(id: &'a str, by_id: &HashMap<&'a str, &'a crate::types::Pr>) -> &'a str {
        let mut at = id;
        let mut seen = HashSet::new();
        while let Some(up) = by_id.get(at).and_then(|p| p.parent.as_deref()).filter(|u| by_id.contains_key(u))
            && seen.insert(at)
        {
            at = up;
        }
        at
    }
    // On the PR it's stacked on while that one shows, else on the branch it merges into
    fn on<'a>(p: &'a crate::types::Pr, by_id: &HashMap<&str, &crate::types::Pr>) -> Option<&'a str> {
        p.parent.as_deref().filter(|u| by_id.contains_key(u))
    }
    let mut nodes: Vec<GNode> = g
        .prs
        .iter()
        .map(|p| {
            let stacked = on(p, &by_id).is_some() || g.prs.iter().any(|q| on(q, &by_id) == Some(p.id.as_str()));
            let mut tally: Vec<(String, usize)> = vec![];
            for f in &p.files {
                if let Some(flow) = flow_of(f) {
                    match tally.iter_mut().find(|t| t.0 == flow) {
                        Some(t) => t.1 += 1,
                        None => tally.push((flow, 1)),
                    }
                }
            }
            tally.sort_by(|a, b| b.1.cmp(&a.1));
            let main = tally.into_iter().next().map(|t| t.0);
            let label = match p.number {
                Some(n) => format!("#{n} {}", p.title),
                None => p.title.clone(),
            };
            let sub = [p.author.as_deref(), Some(p.head.as_str())]
                .into_iter()
                .flatten()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · ");
            GNode {
                id: p.id.clone(),
                label,
                sub: Some(sub),
                state: p.state.clone(),
                parent: on(p, &by_id).map(str::to_string),
                base: if on(p, &by_id).is_some() { None } else { Some(p.base.clone()) },
                time: Some(iso_ms(&p.created).unwrap_or(0.)),
                lane: if stacked {
                    format!("stack on {}", by_id.get(top(&p.id, &by_id)).map_or("", |x| x.head.as_str()))
                } else {
                    format!("into {}", p.base)
                },
                group: main.unwrap_or_else(|| "No flow".into()),
                marks: Some(Marks {
                    checks: p.checks.as_ref().and_then(|c| match c.state.as_str() {
                        "pass" => Some(Checks::Pass),
                        "fail" => Some(Checks::Fail),
                        "pending" => Some(Checks::Pending),
                        _ => None,
                    }),
                    clash: p.merge.as_deref() == Some("conflicts") || p.conflicts.as_ref().is_some_and(|c| !c.is_empty()),
                    restack: p.restack,
                }),
                ..Default::default()
            }
        })
        .collect();
    let hue = hues(&nodes);
    for n in nodes.iter_mut() {
        n.hue = hue.get(&n.id).copied();
    }
    let mut edges: Vec<GEdge> = g
        .prs
        .iter()
        .filter_map(|p| on(p, &by_id).map(|up| GEdge::new(up, &p.id, EdgeKind::Stack)))
        .collect();
    for p in &g.prs {
        for m in p.mentions.iter().filter(|m| by_id.contains_key(m.as_str())) {
            edges.push(GEdge::new(&p.id, m, EdgeKind::Mention));
        }
    }
    edges.extend(
        links
            .iter()
            .filter(|l| by_id.contains_key(l.from.as_str()) && by_id.contains_key(l.to.as_str()))
            .map(|l| GEdge::new(&l.from, &l.to, EdgeKind::Link)),
    );
    (nodes, edges)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(d: i64) -> f64 {
        iso_ms(&format!("2026-11-{d:02}T10:00:00Z")).unwrap()
    }
    const HOUR: f64 = 3_600_000.;
    const G: Measure = &guess;

    fn node(id: &str, label: &str, state: &str, base: Option<&str>, parent: Option<&str>, time: f64, lane: &str, group: &str) -> GNode {
        GNode {
            id: id.into(),
            label: label.into(),
            state: state.into(),
            base: base.map(Into::into),
            parent: parent.map(Into::into),
            time: Some(time),
            lane: lane.into(),
            group: group.into(),
            ..Default::default()
        }
    }

    // Two PRs on main, the second with a PR stacked on it, and one more on that; and a PR into another branch
    fn prs() -> Vec<GNode> {
        vec![
            node("a", "A", "merged", Some("main"), None, day(1), "main", "billing"),
            node("b", "B", "open", Some("main"), None, day(2), "b", "jobs"),
            node("c", "C", "draft", Some("b"), Some("b"), day(4), "b", "jobs"),
            node("d", "D", "open", Some("b"), Some("b"), day(5), "b", "jobs"),
            node("e", "E", "open", Some("dev"), None, day(6), "dev", "billing"),
        ]
    }
    fn edges() -> Vec<GEdge> {
        vec![
            GEdge::new("b", "c", EdgeKind::Stack),
            GEdge::new("b", "d", EdgeKind::Stack),
            GEdge::new("e", "a", EdgeKind::Mention),
        ]
    }
    fn at(p: &Plan, id: &str) -> Pt {
        p.pos[id]
    }

    const TITLES: [&str; 7] = [
        "Retry a declined card twice before the order waits",
        "Cart totals round half to even",
        "Sessions expire after a week of no use",
        "The nightly export writes one file a day",
        "Rate-limit the login form per address",
        "Refunds reverse the charge and email the buyer",
        "Search index rebuilds in the background",
    ];
    /// As `t.toLowerCase().replaceAll(/\W+/g, "-")`.
    fn slug(t: &str) -> String {
        let mut out = String::new();
        let mut dash = false;
        for c in t.to_lowercase().chars() {
            if c.is_ascii_alphanumeric() || c == '_' {
                out.push(c);
                dash = false;
            } else if !dash {
                out.push('-');
                dash = true;
            }
        }
        out
    }
    fn cut(s: &str, n: usize) -> String {
        s.chars().take(n).collect()
    }
    // Seven PRs into main within two days, with long names and branches, as the atlas drew them on top of each other
    fn seven() -> Vec<GNode> {
        TITLES
            .iter()
            .enumerate()
            .map(|(i, t)| GNode {
                id: format!("p{i}"),
                label: format!("#{} {t}", 11 + i),
                sub: Some(format!("someone · feat/{}", cut(&slug(t), 28))),
                state: if i == 1 || i == 6 {
                    "merged"
                } else if i == 4 {
                    "closed"
                } else {
                    "open"
                }
                .into(),
                base: Some("main".into()),
                time: Some(day(1) + i as f64 * 3. * HOUR),
                lane: "into main".into(),
                group: ["billing", "jobs", "auth"][i % 3].into(),
                ..Default::default()
            })
            .collect()
    }
    // The same, with a stack on the fourth: one PR going on along its line, one branching off; and a PR into a second base
    fn stacked() -> Vec<GNode> {
        let mut v = seven();
        let mk =
            |id: &str, label: &str, sub: &str, state: &str, base: &str, parent: Option<&str>, time: f64, lane: &str, group: &str| GNode {
                id: id.into(),
                label: label.into(),
                sub: Some(sub.into()),
                state: state.into(),
                base: Some(base.into()),
                parent: parent.map(Into::into),
                time: Some(time),
                lane: lane.into(),
                group: group.into(),
                ..Default::default()
            };
        v.push(mk(
            "s1",
            "#18 Export the cleanup report beside the orders",
            "someone · feat/export-cleanup-report",
            "open",
            "x",
            Some("p3"),
            day(2) + 2. * HOUR,
            "stack",
            "jobs",
        ));
        v.push(mk(
            "s2",
            "#20 Export the refunds report in the same run",
            "someone · feat/export-refunds-report",
            "draft",
            "x",
            Some("p3"),
            day(2) + 4. * HOUR,
            "stack",
            "jobs",
        ));
        v.push(mk(
            "v",
            "#19 Tax rules for the new region",
            "someone · feat/tax-rules-region",
            "open",
            "release/2.0",
            None,
            day(1) + 20. * HOUR,
            "into release",
            "billing",
        ));
        v
    }
    // A hundred PRs over two months, as a busy repo has them: a branch of its own first, a third of the PRs stacked on it and merging back
    // into it; the rest into dev in bursts days apart, most merged within hours, one with nine stacked on it and one on that; a few closed,
    // two drafts, one open
    fn hundred() -> Vec<GNode> {
        (1..=100)
            .map(|i: usize| {
                let t = TITLES[i % TITLES.len()];
                let on = if i > 40 && i < 50 {
                    Some("pr:40")
                } else if i == 50 {
                    Some("pr:41")
                } else if i > 1 && i % 3 == 0 {
                    Some("pr:1")
                } else {
                    None
                };
                GNode {
                    id: format!("pr:{i}"),
                    label: if i == 1 { "release".into() } else { format!("#{i} {t}") },
                    sub: Some(format!("someone · feat/{}", cut(&slug(t), 24))),
                    state: if i == 1 {
                        "local"
                    } else if i == 100 {
                        "open"
                    } else if i > 97 {
                        "draft"
                    } else if i % 13 == 0 {
                        "closed"
                    } else {
                        "merged"
                    }
                    .into(),
                    parent: on.map(Into::into),
                    base: if on.is_some() { None } else { Some("dev".into()) },
                    time: Some(day(1) + ((i / 6) as f64) * 4. * 24. * HOUR + (i % 6) as f64 * HOUR),
                    lane: "x".into(),
                    group: "x".into(),
                    marks: Some(Marks::default()),
                    ..Default::default()
                }
            })
            .collect()
    }

    /// A node's label and marker, where the plan puts them.
    fn box_of(p: &Plan, id: &str) -> BBox {
        shift(&p.labels[id].bx, p.pos[id].x, p.pos[id].y)
    }
    fn meets0(a: &BBox, b: &BBox) -> bool {
        a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
    }
    /// The pairs of nodes whose labels or markers overlap.
    fn clashes(p: &Plan) -> Vec<String> {
        let ids: Vec<&String> = p.pos.keys().collect();
        let mut out = vec![];
        for (i, a) in ids.iter().enumerate() {
            for b in &ids[i + 1..] {
                if meets0(&box_of(p, a), &box_of(p, b)) {
                    out.push(format!("{a}×{b}"));
                }
            }
        }
        out
    }

    /// Points along a path the shapes draw: M, H, C, and the closed line's h, m and v.
    fn points(d: &[Seg]) -> Vec<Pt> {
        let mut out = vec![];
        let (mut x, mut y) = (0., 0.);
        // In whole steps, so each piece's end is among its points
        let line = |out: &mut Vec<Pt>, x: &mut f64, y: &mut f64, nx: f64, ny: f64| {
            for i in 0..=50 {
                out.push(pt(*x + (nx - *x) * i as f64 / 50., *y + (ny - *y) * i as f64 / 50.));
            }
            (*x, *y) = (nx, ny);
        };
        for s in d {
            match *s {
                Seg::M(a, b) => {
                    (x, y) = (a, b);
                    out.push(pt(x, y));
                }
                Seg::H(a) => {
                    let ny = y;
                    line(&mut out, &mut x, &mut y, a, ny)
                }
                Seg::C(x1, y1, x2, y2, x3, y3) => {
                    for i in 0..=100 {
                        let t = i as f64 / 100.;
                        let u = 1. - t;
                        out.push(pt(
                            u * u * u * x + 3. * u * u * t * x1 + 3. * u * t * t * x2 + t * t * t * x3,
                            u * u * u * y + 3. * u * u * t * y1 + 3. * u * t * t * y2 + t * t * t * y3,
                        ));
                    }
                    (x, y) = (x3, y3);
                }
                Seg::Stop => {
                    let (nx, ny) = (x + 26., y);
                    line(&mut out, &mut x, &mut y, nx, ny);
                    y -= 7.;
                    let (nx, ny) = (x, y + 14.);
                    line(&mut out, &mut x, &mut y, nx, ny);
                }
            }
        }
        out
    }
    /// Whether a point lies on a path, within a px and a half of it.
    fn on_path(d: &[Seg], q: Pt) -> bool {
        let all = points(d);
        all.iter().enumerate().any(|(i, a)| {
            let b = all.get(i + 1).unwrap_or(a);
            let len = (b.x - a.x).hypot(b.y - a.y);
            let t = if len > 0. {
                (((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (len * len)).clamp(0., 1.)
            } else {
                0.
            };
            (a.x + (b.x - a.x) * t - q.x).hypot(a.y + (b.y - a.y) * t - q.y) < 1.5
        })
    }
    /// Each line or join drawn through a station's label or marker but its own: a line's own stations, a join's station.
    fn through(p: &Plan) -> Vec<String> {
        let mut out = vec![];
        for g in p.ground.iter().filter(|g| matches!(g.kind, GroundKind::Line | GroundKind::Join)) {
            for id in p.pos.keys() {
                if g.stops.as_ref().is_some_and(|s| s.contains(id)) || (g.kind == GroundKind::Join && g.at.as_ref() == Some(id)) {
                    continue;
                }
                let b = box_of(p, id);
                if points(g.d.as_ref().unwrap())
                    .iter()
                    .any(|q| q.x > b.x0 + 1. && q.x < b.x1 - 1. && q.y > b.y0 + 1. && q.y < b.y1 - 1.)
                {
                    out.push(format!("{:?} to {:?} through {id}", g.kind, g.at));
                }
            }
        }
        out
    }
    /// The metro line a station is on.
    fn line_of<'a>(p: &'a Plan, id: &str) -> &'a Ground {
        p.ground
            .iter()
            .find(|g| g.kind == GroundKind::Line && g.stops.as_ref().unwrap().iter().any(|s| s == id))
            .unwrap()
    }
    fn of_kind(p: &Plan, k: GroundKind) -> Vec<&Ground> {
        p.ground.iter().filter(|g| g.kind == k).collect()
    }

    // plan: where each shape puts a graph

    #[test]
    fn metro_each_base_a_trunk_each_pr_a_line_in_time_a_stack_going_on_a_second_branching_off() {
        let p = plan(Shape::Metro, &prs(), &edges(), G, None);
        assert_eq!(
            of_kind(&p, GroundKind::Trunk)
                .iter()
                .map(|x| x.label.clone().unwrap())
                .collect::<Vec<_>>(),
            ["main", "dev"]
        );
        assert!(at(&p, "a").x <= at(&p, "b").x);
        assert_ne!(at(&p, "a").y, at(&p, "b").y);
        // The first PR stacked on b goes on along b's line, later; the next one branches off it onto a line of its own
        assert_eq!(line_of(&p, "c").stops.as_ref().unwrap(), &["b", "c"]);
        assert!(at(&p, "c").x > at(&p, "b").x);
        assert_eq!(line_of(&p, "d").stops.as_ref().unwrap(), &["d"]);
        let j = p
            .ground
            .iter()
            .find(|g| g.kind == GroundKind::Join && g.at.as_deref() == Some("d"))
            .unwrap();
        assert!(
            line_of(&p, j.from.as_ref().unwrap())
                .stops
                .as_ref()
                .unwrap()
                .contains(&"b".to_string())
        );
        // main's first PR on the row below its trunk, the next on the row above; dev's trunk and its PR below everything on main's
        let t: Vec<f64> = of_kind(&p, GroundKind::Trunk).iter().map(|x| x.y.unwrap()).collect();
        assert_eq!([at(&p, "a").y - t[0], at(&p, "b").y - t[0]], [58., -58.]);
        for id in ["a", "b", "c", "d"] {
            assert!(t[1].min(at(&p, "e").y) > at(&p, id).y);
        }
    }

    #[test]
    fn lanes_a_row_of_cards_for_each_lane_in_time_none_overlapping() {
        let p = plan(Shape::Lanes, &prs(), &edges(), G, None);
        assert_eq!(
            of_kind(&p, GroundKind::Lane)
                .iter()
                .map(|x| x.label.clone().unwrap())
                .collect::<Vec<_>>(),
            ["main", "b", "dev"]
        );
        assert_eq!(at(&p, "c").y, at(&p, "b").y);
        assert_eq!(at(&p, "d").y, at(&p, "b").y);
        assert!(at(&p, "c").x - at(&p, "b").x >= p.card.0);
        assert!(at(&p, "d").x - at(&p, "c").x >= p.card.0);
    }

    #[test]
    fn islands_each_group_an_island_its_nodes_inside_it() {
        let p = plan(Shape::Islands, &prs(), &edges(), G, None);
        let isles = of_kind(&p, GroundKind::Island);
        assert_eq!(
            isles.iter().map(|x| x.label.clone().unwrap()).collect::<Vec<_>>(),
            ["billing", "jobs"]
        );
        for (id, i) in [("a", 0), ("e", 0), ("b", 1), ("c", 1), ("d", 1)] {
            let g = isles[i];
            assert!((at(&p, id).x - g.cx.unwrap()).hypot(at(&p, id).y - g.cy.unwrap()) < g.r.unwrap());
        }
    }

    #[test]
    fn radial_the_roots_on_the_first_ring_what_hangs_from_them_further_out() {
        let p = plan(Shape::Radial, &prs(), &edges(), G, None);
        let r = |id: &str| round(at(&p, id).x.hypot(at(&p, id).y));
        assert!(r("a") == r("b") && r("b") == r("e"));
        assert!(r("c") > r("b"));
        assert_eq!(r("d"), r("c"));
    }

    #[test]
    fn force_every_node_placed_the_same_graph_in_the_same_places_each_time() {
        let s = stacked();
        let p = plan(Shape::Force, &s, &edges(), G, None);
        let mut ids: Vec<&String> = p.pos.keys().collect();
        ids.sort();
        let mut want: Vec<&String> = s.iter().map(|n| &n.id).collect();
        want.sort();
        assert_eq!(ids, want);
        assert_eq!(plan(Shape::Force, &s, &edges(), G, None).pos, p.pos);
    }

    // labels: where names go, none over another

    #[test]
    fn fit_a_text_that_fits_stays_whole_a_longer_one_is_cut_to_the_width() {
        assert_eq!(fit("Billing", 200., Font::Name, G), "Billing");
        let c = fit(TITLES[0], 120., Font::Name, G);
        assert!(c.ends_with('…'));
        assert!(guess(&c, Font::Name) <= 120.);
        // As much of it as fits
        assert!(TITLES[0].starts_with(c.trim_end_matches('…')));
        assert!(guess(&c, Font::Name) > 120. - 14.);
    }

    #[test]
    fn radial_seven_prs_on_one_ring_no_overlap_none_over_the_core_each_anchored_away_from_the_middle() {
        let s = seven();
        let p = plan(Shape::Radial, &s, &[], G, None);
        assert_eq!(clashes(&p), Vec::<String>::new());
        let core = p.ground.iter().find(|g| g.kind == GroundKind::Ring && g.label.is_some()).unwrap();
        for n in &s {
            let b = box_of(&p, &n.id);
            let near = pt(b.x0.max(0f64.min(b.x1)), b.y0.max(0f64.min(b.y1)));
            assert!(near.x.hypot(near.y) > core.r.unwrap());
            let q = at(&p, &n.id);
            let l = &p.labels[&n.id];
            // Left of the middle a name ends at its node, right of it a name starts there; near the top and bottom it is centred
            let want = if q.x.abs() < q.x.hypot(q.y) * 0.34 {
                Align::Middle
            } else if q.x < 0. {
                Align::End
            } else {
                Align::Start
            };
            assert_eq!(l.anchor, want);
        }
    }

    #[test]
    fn radial_the_root_that_holds_the_rest_in_the_middle_a_doc_it_cant_reach_outside() {
        let d = |id: &str, label: &str, sub: &str, state: &str, parent: Option<&str>| GNode {
            id: id.into(),
            label: label.into(),
            sub: Some(sub.into()),
            state: state.into(),
            parent: parent.map(Into::into),
            lane: "x".into(),
            group: "x".into(),
            ..Default::default()
        };
        let docs = vec![
            d("root", "The shop", "docs/index.md", "root", None),
            d("a", "Billing", "docs/billing.md", "plain", Some("root")),
            d("b", "Jobs", "docs/jobs.md", "plain", Some("root")),
            d("a1", "Refunds", "docs/refunds.md", "plain", Some("a")),
            d("lost", "Old notes", "docs/old.md", "loose", None),
        ];
        let p = plan(Shape::Radial, &docs, &[], G, None);
        let r = |id: &str| round(at(&p, id).x.hypot(at(&p, id).y));
        assert_eq!(r("root"), 0.);
        assert_eq!(r("a"), r("b"));
        assert!(r("a1") > r("a"));
        assert!(r("lost") > r("a1"));
        assert_eq!(clashes(&p), Vec::<String>::new());
    }

    #[test]
    fn radial_the_core_grows_to_hold_its_bases_a_stack_further_out_clears_the_ring_inside() {
        let p = plan(Shape::Radial, &stacked(), &[], G, None);
        assert_eq!(clashes(&p), Vec::<String>::new());
        let core = p.ground.iter().find(|g| g.kind == GroundKind::Ring && g.label.is_some()).unwrap();
        assert_eq!(core.label.as_deref(), Some("main · release/2.0"));
        assert!(core.r.unwrap() * 2. > guess(core.label.as_ref().unwrap(), Font::Label) + 8.);
    }

    #[test]
    fn metro_stations_at_nearby_times_no_overlap_and_no_line_or_join_through_a_label() {
        let s = stacked();
        let p = plan(Shape::Metro, &s, &[], G, None);
        assert_eq!(clashes(&p), Vec::<String>::new());
        assert!(
            p.ground
                .iter()
                .filter(|g| matches!(g.kind, GroundKind::Line | GroundKind::Join))
                .count()
                > s.len()
        );
        // A line runs between the names and second lines of the stations on it, and a join ends at its station
        assert_eq!(through(&p), Vec::<String>::new());
    }

    #[test]
    fn lanes_a_cards_name_and_second_line_fit_inside_it() {
        let s = stacked();
        let p = plan(Shape::Lanes, &s, &[], G, None);
        for n in &s {
            let l = &p.labels[&n.id];
            assert_eq!(l.anchor, Align::Start);
            assert!(l.x + guess(&l.name, Font::Name) <= p.card.0 / 2. - 8.);
            assert!(l.x + guess(&l.sub, Font::Sub) <= p.card.0 / 2. - 8.);
        }
        assert!(p.labels["p0"].name.ends_with('…'));
        // A lane's name fits before its first card
        let first = s.iter().map(|n| at(&p, &n.id).x - p.card.0 / 2.).fold(f64::INFINITY, f64::min);
        for g in of_kind(&p, GroundKind::Lane) {
            assert!(g.lx.unwrap() + guess(g.label.as_ref().unwrap(), Font::Label) < first);
        }
    }

    #[test]
    fn islands_no_label_over_another_an_islands_name_above_its_nodes() {
        let s = stacked();
        let p = plan(Shape::Islands, &s, &[], G, None);
        assert_eq!(clashes(&p), Vec::<String>::new());
        for g in of_kind(&p, GroundKind::Island) {
            for n in s.iter().filter(|x| Some(&x.group) == g.label.as_ref()) {
                assert!(box_of(&p, &n.id).y0 > g.ly.unwrap());
            }
        }
    }

    #[test]
    fn force_settled_no_label_or_marker_over_another() {
        let e = vec![
            GEdge::new("p3", "s1", EdgeKind::Stack),
            GEdge::new("p3", "s2", EdgeKind::Stack),
            GEdge::new("p0", "p5", EdgeKind::Mention),
        ];
        assert_eq!(clashes(&plan(Shape::Force, &stacked(), &e, G, None)), Vec::<String>::new());
    }

    // hubs: each branch PRs merge into, a node they gather around

    fn kinds(e: &[GEdge], kind: EdgeKind) -> Vec<String> {
        let mut v: Vec<String> = e
            .iter()
            .filter(|x| x.kind == kind)
            .map(|x| format!("{}>{}", x.from, x.to))
            .collect();
        v.sort();
        v
    }

    #[test]
    fn radial_and_force_a_hub_for_each_base_metro_and_lanes_none() {
        for shape in [Shape::Radial, Shape::Force] {
            let (n, e) = hubbed(shape, &prs(), &edges());
            assert_eq!(
                n.iter()
                    .filter(|x| x.state == "hub")
                    .map(|x| (x.id.as_str(), x.label.as_str()))
                    .collect::<Vec<_>>(),
                [("hub:main", "main"), ("hub:dev", "dev")]
            );
            assert_eq!(kinds(&e, EdgeKind::Base), ["hub:dev>e", "hub:main>a", "hub:main>b"]);
            // The PRs' own lines as they were
            assert_eq!(e.iter().filter(|x| x.kind != EdgeKind::Base).cloned().collect::<Vec<_>>(), edges());
        }
        // In metro the trunks are the branches already; lanes have none
        for shape in [Shape::Metro, Shape::Lanes] {
            assert_eq!(hubbed(shape, &prs(), &edges()), (prs(), edges()));
        }
        // Docs merge into nothing
        let x = GNode {
            id: "x".into(),
            label: "X".into(),
            state: "root".into(),
            lane: "x".into(),
            group: "x".into(),
            ..Default::default()
        };
        assert_eq!(
            hubbed(Shape::Force, &[x], &[]).0.iter().map(|n| n.id.as_str()).collect::<Vec<_>>(),
            ["x"]
        );
    }

    #[test]
    fn a_pr_whose_parent_is_hidden_hangs_from_the_hub_of_the_branch_it_merges_into() {
        let shown: Vec<GNode> = prs().into_iter().filter(|n| n.id != "b").collect();
        let (_, e) = hubbed(Shape::Force, &shown, &[]);
        assert_eq!(kinds(&e, EdgeKind::Base), ["hub:b>c", "hub:b>d", "hub:dev>e", "hub:main>a"]);
        let lone = GNode {
            parent: None,
            ..prs()[2].clone()
        };
        assert_eq!(kinds(&hubbed(Shape::Force, &[lone], &[]).1, EdgeKind::Base), ["hub:b>c"]);
    }

    #[test]
    fn radial_one_base_its_hub_in_the_middle_two_the_hubs_on_the_first_ring() {
        let (n1, e1) = hubbed(Shape::Radial, &seven(), &[]);
        let p1 = plan(Shape::Radial, &n1, &e1, G, None);
        assert_eq!(at(&p1, "hub:main"), pt(0., 0.));
        assert_eq!(clashes(&p1), Vec::<String>::new());
        let (n2, e2) = hubbed(Shape::Radial, &stacked(), &[]);
        let p2 = plan(Shape::Radial, &n2, &e2, G, None);
        let r = |id: &str| at(&p2, id).x.hypot(at(&p2, id).y);
        assert_eq!(round(r("hub:main")), round(r("hub:release/2.0")));
        for n in stacked() {
            assert!(r(&n.id) > r("hub:main") + 20.);
        }
        assert_eq!(clashes(&p2), Vec::<String>::new());
    }

    #[test]
    fn force_each_pr_nearer_its_own_hub_than_anothers_no_name_over_another() {
        let (n, e) = hubbed(
            Shape::Force,
            &stacked(),
            &[GEdge::new("p3", "s1", EdgeKind::Stack), GEdge::new("p3", "s2", EdgeKind::Stack)],
        );
        let p = plan(Shape::Force, &n, &e, G, None);
        assert_eq!(clashes(&p), Vec::<String>::new());
        let d = |a: &str, b: &str| (at(&p, a).x - at(&p, b).x).hypot(at(&p, a).y - at(&p, b).y);
        for x in e.iter().filter(|x| x.kind == EdgeKind::Base) {
            for other in ["hub:main", "hub:release/2.0"] {
                if other != x.from {
                    assert!(d(&x.to, &x.from) < d(&x.to, other));
                }
            }
        }
    }

    #[test]
    fn force_a_hundred_prs_most_round_one_busy_hub_still_no_name_over_another() {
        let many: Vec<GNode> = (0..100usize)
            .map(|i| {
                let t = TITLES[i % TITLES.len()];
                GNode {
                    id: format!("pr:{}", i + 1),
                    label: format!("#{} {t}", i + 1),
                    sub: Some(format!("someone · feat/{}", cut(&slug(t), 24))),
                    state: if i % 9 != 0 { "merged" } else { "open" }.into(),
                    base: Some(if i % 7 != 0 { "dev" } else { "main" }.into()),
                    time: Some(day(1) + i as f64 * HOUR),
                    lane: "x".into(),
                    group: "x".into(),
                    marks: Some(Marks::default()),
                    ..Default::default()
                }
            })
            .collect();
        let (n, e) = hubbed(Shape::Force, &many, &[]);
        assert_eq!(clashes(&plan(Shape::Force, &n, &e, G, None)), Vec::<String>::new());
    }

    #[test]
    fn islands_each_island_its_own_hub_for_each_base_in_its_middle_inside_the_ring() {
        let (n, e) = hubbed(Shape::Islands, &stacked(), &[]);
        assert_eq!(
            n.iter().filter(|x| x.state == "hub").map(|x| x.id.as_str()).collect::<Vec<_>>(),
            ["hub:main@billing", "hub:main@jobs", "hub:main@auth", "hub:release/2.0@billing"]
        );
        assert!(kinds(&e, EdgeKind::Base).contains(&"hub:release/2.0@billing>v".to_string()));
        let p = plan(Shape::Islands, &n, &e, G, None);
        assert_eq!(clashes(&p), Vec::<String>::new());
        for isle in of_kind(&p, GroundKind::Island) {
            let on: Vec<&GNode> = n.iter().filter(|x| Some(&x.group) == isle.label.as_ref()).collect();
            let far = |x: &GNode| (at(&p, &x.id).x - isle.cx.unwrap()).hypot(at(&p, &x.id).y - isle.cy.unwrap());
            let nearest = on.iter().filter(|x| x.state != "hub").map(|x| far(x)).fold(f64::INFINITY, f64::min);
            for h in on.iter().filter(|x| x.state == "hub") {
                assert!(far(h) < nearest);
            }
        }
    }

    #[test]
    fn a_hubs_name_sits_in_its_pill_the_pill_its_box() {
        let (n, e) = hubbed(Shape::Force, &prs(), &[]);
        let l = &plan(Shape::Force, &n, &e, G, None).labels["hub:main"];
        assert_eq!((l.name.as_str(), l.anchor, l.x), ("main", Align::Middle, 0.));
        assert!((l.bx.x0 + l.bx.x1).abs() < 1e-9);
        assert!(l.bx.x1 * 2. > guess("main", Font::Hub));
    }

    // line colours: each line its own, the same for a branch whatever else shows

    #[test]
    fn what_goes_on_along_a_line_shares_its_colour_a_branch_off_it_has_its_own() {
        let h = hues(&prs());
        assert_eq!(h["c"], h["b"]);
        assert_eq!(h["b"], slot("b"));
        assert_eq!(h["d"], slot("d"));
        assert_eq!(h["e"], slot("e"));
        assert!(h.values().all(|v| *v < LINES));
    }

    #[test]
    fn the_same_whatever_else_is_shown_or_added_so_a_filter_never_repaints_a_line() {
        let all = hues(&prs());
        let fewer = hues(&prs().into_iter().filter(|n| n.id != "a" && n.id != "e").collect::<Vec<_>>());
        let mut more = prs();
        more.push(node("f", "F", "open", None, Some("b"), day(9), "b", "jobs"));
        let more = hues(&more);
        for id in ["b", "c", "d"] {
            assert_eq!((fewer[id], more[id]), (all[id], all[id]));
        }
    }

    #[test]
    fn prs_opened_one_after_another_take_colours_apart_a_branchs_is_its_names() {
        let set: HashSet<usize> = (11..=17).map(|n| slot(&format!("pr:{n}"))).collect();
        assert_eq!(set.len(), LINES);
        assert_eq!(slot("branch:feat/x"), slot("branch:feat/x"));
    }

    // pins: a node dropped stays where it was dropped

    #[test]
    fn every_shape_keeps_a_pinned_node_at_its_pin_the_rest_where_they_were() {
        let pin = pt(4321., -1234.);
        let s = stacked();
        for shape in [Shape::Metro, Shape::Lanes, Shape::Islands, Shape::Radial] {
            let free = plan(shape, &s, &[], G, None);
            let pins = HashMap::from([("p3".to_string(), pin)]);
            let p = plan(shape, &s, &[], G, Some(&pins));
            assert_eq!(at(&p, "p3"), pin);
            for n in s.iter().filter(|n| n.id != "p3") {
                assert_eq!(at(&p, &n.id), at(&free, &n.id));
            }
            assert!(p.bx.x1 > pin.x);
            assert!(p.bx.y0 < pin.y);
        }
    }

    #[test]
    fn force_a_pinned_node_held_at_its_pin_while_the_rest_settle_around_it() {
        let e = vec![GEdge::new("p3", "s1", EdgeKind::Stack), GEdge::new("p0", "p5", EdgeKind::Mention)];
        let pins = HashMap::from([("p0".to_string(), pt(600., 40.))]);
        let p = plan(Shape::Force, &stacked(), &e, G, Some(&pins));
        assert_eq!(at(&p, "p0"), pt(600., 40.));
        assert_eq!(plan(Shape::Force, &stacked(), &e, G, Some(&pins)).pos, p.pos);
        assert_eq!(clashes(&p), Vec::<String>::new());
    }

    // metro: its lines drawn from where the stations are

    #[test]
    fn as_planned_each_line_and_join_is_the_path_drawn_from_the_planned_places() {
        let p = plan(Shape::Metro, &prs(), &edges(), G, None);
        for g in p.ground.iter().filter(|x| matches!(x.kind, GroundKind::Line | GroundKind::Join)) {
            assert_eq!(track(g, &|id| p.pos.get(id).copied()), g.d);
        }
        assert_eq!(line_of(&p, "c").stops.as_ref().unwrap(), &["b", "c"]);
    }

    #[test]
    fn a_station_moved_takes_its_line_through_its_new_place_and_the_joins_at_it_with_it() {
        let p = plan(Shape::Metro, &prs(), &edges(), G, None);
        let line = line_of(&p, "c");
        let join = p
            .ground
            .iter()
            .find(|g| g.kind == GroundKind::Join && g.at.as_deref() == Some("d"))
            .unwrap();
        let mut moved = p.pos.clone();
        moved.insert("c".into(), pt(at(&p, "c").x + 100., at(&p, "c").y + 40.));
        moved.insert("b".into(), pt(at(&p, "b").x - 30., at(&p, "b").y - 20.));
        moved.insert("d".into(), pt(at(&p, "d").x + 60., at(&p, "d").y + 90.));
        let l = track(line, &|id| moved.get(id).copied()).unwrap();
        assert!(on_path(&l, moved["b"]));
        assert!(on_path(&l, moved["c"]));
        // The join leaves b's line level with its station there, as far before d as it did, and ends at d
        let (was, now) = (
            points(join.d.as_ref().unwrap()),
            points(&track(join, &|id| moved.get(id).copied()).unwrap()),
        );
        assert!(((now[0].x - moved["d"].x) - (was[0].x - at(&p, "d").x)).abs() < 0.005);
        assert!((now[0].y - moved[join.from.as_ref().unwrap()].y).abs() < 0.005);
        assert!(on_path(&l, now[0]));
        assert!(on_path(&track(join, &|id| moved.get(id).copied()).unwrap(), moved["d"]));
        // A station with no place yet draws nothing
        assert_eq!(track(line, &|id| if id == "c" { None } else { moved.get(id).copied() }), None);
    }

    #[test]
    fn a_station_moved_its_line_and_joins_follow_what_leaves_or_lands_stays_nothing_else_moves() {
        let h = hundred();
        let p = plan(Shape::Metro, &h, &[], G, None);
        let tracks: Vec<&Ground> = p
            .ground
            .iter()
            .filter(|g| matches!(g.kind, GroundKind::Line | GroundKind::Join))
            .collect();
        // Whether a path turns back on itself while it bends: a hook
        let hooks = |d: &[Seg]| {
            let all = points(d);
            all.iter()
                .enumerate()
                .any(|(i, q)| i > 0 && q.x < all[i - 1].x - 0.01 && (q.y - all[i - 1].y).abs() > 0.01)
        };
        // The branch a third of the PRs are on, the PR with nine on it, the one going on along its line, one on its own, a draft
        for id in ["pr:1", "pr:40", "pr:41", "pr:7", "pr:98"] {
            for (dx, dy) in [(-300., 250.), (60., -40.), (-60., 40.)] {
                let mut moved = p.pos.clone();
                moved.insert(id.into(), pt(at(&p, id).x + dx, at(&p, id).y + dy));
                let d: Vec<Vec<Seg>> = tracks.iter().map(|g| track(g, &|k| moved.get(k).copied()).unwrap()).collect();
                let d_of = |g: &Ground| -> &Vec<Seg> { &d[tracks.iter().position(|x| std::ptr::eq(*x, g)).unwrap()] };
                for (gi, g) in tracks.iter().enumerate() {
                    let ends = points(&d[gi]);
                    let mut touch: Vec<&str> = g.stops.iter().flatten().map(String::as_str).collect();
                    touch.extend([g.at.as_deref(), g.from.as_deref(), g.into.as_deref()].into_iter().flatten());
                    touch.extend(g.hold.iter().flatten().map(|h| h.1.as_str()));
                    if !touch.contains(&id) {
                        assert_eq!(&d[gi], g.d.as_ref().unwrap());
                    }
                    if g.stops.as_ref().is_some_and(|s| s.iter().any(|x| x == id)) {
                        assert!(on_path(&d[gi], moved[id]));
                    }
                    if g.kind == GroundKind::Join {
                        let e = ends.last().unwrap();
                        let a = moved[g.at.as_ref().unwrap()];
                        assert!((e.x - a.x).hypot(e.y - a.y) < 0.1);
                    }
                    if let Some(f) = &g.from {
                        assert!(on_path(d_of(line_of(&p, f)), ends[0]));
                    }
                    if let Some(i) = &g.into {
                        assert!(on_path(d_of(line_of(&p, i)), *ends.last().unwrap()));
                    }
                    // Moved a little, nothing hooks back
                    if dx.abs() < 100. && hooks(&d[gi]) {
                        panic!("{:?} to {:?} hooks as {id} moves {dx}, {dy}", g.kind, g.at);
                    }
                }
            }
        }
    }

    // metro: many PRs in little space

    #[test]
    fn a_hundred_prs_fit_in_about_3000_by_1300_px() {
        let p = plan(Shape::Metro, &hundred(), &[], G, None);
        assert!(p.bx.x1 - p.bx.x0 < 3000.);
        assert!(p.bx.y1 - p.bx.y0 < 1300.);
    }

    #[test]
    fn x_by_rank_stations_left_to_right_in_time_no_name_over_another_no_line_through_one() {
        let h = hundred();
        let p = plan(Shape::Metro, &h, &[], G, None);
        let mut by_time = h.clone();
        by_time.sort_by(|a, b| a.time.partial_cmp(&b.time).unwrap());
        for w in by_time.windows(2) {
            assert!(at(&p, &w[1].id).x >= at(&p, &w[0].id).x);
        }
        let two = |gap: f64| {
            let (a, b, mut e) = (prs()[0].clone(), prs()[1].clone(), prs()[4].clone());
            e.base = Some("main".into());
            e.time = Some(day(1) + gap);
            plan(Shape::Metro, &[a, b, e], &[], G, None)
        };
        let (near, far) = (two(24. * HOUR), two(365. * 24. * HOUR));
        assert_eq!(at(&far, "e").x - at(&far, "a").x, at(&near, "e").x - at(&near, "a").x);
        assert_eq!(clashes(&p), Vec::<String>::new());
        assert_eq!(through(&p), Vec::<String>::new());
    }

    fn rows_of(p: &Plan, h: &[GNode]) -> Vec<f64> {
        let mut rows: Vec<f64> = vec![];
        for n in h {
            let y = at(p, &n.id).y;
            if !rows.contains(&y) {
                rows.push(y);
            }
        }
        rows
    }
    /// A line's points along a row, left to right.
    fn along(g: &Ground, y: f64) -> Vec<f64> {
        points(g.d.as_ref().unwrap())
            .iter()
            .filter(|q| (q.y - y).abs() < 0.5)
            .map(|q| q.x)
            .collect()
    }

    #[test]
    fn rows_reused_a_line_that_ended_gives_its_row_to_a_later_one_an_open_line_keeps_its_own() {
        let h = hundred();
        let p = plan(Shape::Metro, &h, &[], G, None);
        let lines = of_kind(&p, GroundKind::Line);
        let trunk = of_kind(&p, GroundKind::Trunk)[0];
        let rows = rows_of(&p, &h);
        assert!((rows.len() as f64) < lines.len() as f64 / 3.);
        let ty = trunk.y.unwrap();
        for g in &lines {
            let s = at(&p, &g.stops.as_ref().unwrap()[0]);
            // Every row nearer the trunk, on either side, the one below first, is held where it starts
            let far = |y: f64| (y - ty).abs() * 2. - if y > ty { 1. } else { 0. };
            for &y in rows.iter().filter(|&&r| far(r) < far(s.y)) {
                assert!(
                    lines
                        .iter()
                        .any(|o| !std::ptr::eq(*o, *g) && along(o, y).iter().any(|&x| x <= s.x) && along(o, y).iter().any(|&x| x > s.x)),
                    "row {y} free where {:?} starts",
                    g.at
                );
            }
            // Past an open line's first station, nothing else on its row
            if g.now.is_some() {
                for n in &h {
                    if !g.stops.as_ref().unwrap().contains(&n.id) && at(&p, &n.id).y == s.y {
                        assert!(at(&p, &n.id).x < s.x);
                    }
                }
            }
        }
    }

    #[test]
    fn rows_on_both_sides_of_the_trunk_the_first_below_the_next_above() {
        let h = hundred();
        let p = plan(Shape::Metro, &h, &[], G, None);
        let lines = of_kind(&p, GroundKind::Line);
        let ty = of_kind(&p, GroundKind::Trunk)[0].y.unwrap();
        let rows = rows_of(&p, &h);
        let (above, below) = (rows.iter().filter(|&&y| y < ty).count(), rows.iter().filter(|&&y| y > ty).count());
        assert!([0, 1].contains(&(below as i64 - above as i64)));
        // Above it too, lines leave it and land on it, and stacked lines leave theirs and land back on them
        let up = |id: &str| at(&p, id).y < ty;
        assert!(lines.iter().any(|g| up(&g.stops.as_ref().unwrap()[0]) && g.ty.is_some()));
        assert!(
            p.ground
                .iter()
                .any(|g| g.kind == GroundKind::Join && g.from.as_deref().is_some_and(up))
        );
        assert!(lines.iter().any(|g| g.into.as_deref().is_some_and(up)));
    }

    #[test]
    fn two_trunks_each_in_the_middle_of_its_own_prs_bands_apart_no_line_through_a_trunks_name() {
        // A quarter of the PRs on dev into release/2.0 instead
        let two: Vec<GNode> = hundred()
            .into_iter()
            .map(|n| {
                if n.base.is_some() && n.id[3..].parse::<usize>().unwrap() % 4 == 0 {
                    GNode {
                        base: Some("release/2.0".into()),
                        ..n
                    }
                } else {
                    n
                }
            })
            .collect();
        let q = plan(Shape::Metro, &two, &[], G, None);
        let trunks = of_kind(&q, GroundKind::Trunk);
        assert_eq!(
            trunks.iter().map(|g| g.label.clone().unwrap()).collect::<Vec<_>>(),
            ["dev", "release/2.0"]
        );
        fn root<'a>(n: &'a GNode, all: &'a [GNode]) -> &'a GNode {
            match &n.parent {
                Some(p) => root(all.iter().find(|m| &m.id == p).unwrap(), all),
                None => n,
            }
        }
        let bands: Vec<(f64, f64)> = trunks
            .iter()
            .map(|t| {
                let on: Vec<&GNode> = two.iter().filter(|n| root(n, &two).base == t.label).collect();
                assert!(on.iter().any(|n| at(&q, &n.id).y < t.y.unwrap()) && on.iter().any(|n| at(&q, &n.id).y > t.y.unwrap()));
                (
                    on.iter().map(|n| box_of(&q, &n.id).y0).fold(f64::INFINITY, f64::min),
                    on.iter().map(|n| box_of(&q, &n.id).y1).fold(f64::NEG_INFINITY, f64::max),
                )
            })
            .collect();
        assert!(bands[0].1 < bands[1].0);
        assert_eq!(clashes(&q), Vec::<String>::new());
        assert_eq!(through(&q), Vec::<String>::new());
        for t in &trunks {
            let b = BBox {
                x0: t.lx.unwrap(),
                y0: t.ly.unwrap() - 12.,
                x1: t.lx.unwrap() + guess(t.label.as_ref().unwrap(), Font::Label),
                y1: t.ly.unwrap() + 4.,
            };
            for g in q.ground.iter().filter(|x| matches!(x.kind, GroundKind::Line | GroundKind::Join)) {
                assert!(
                    !points(g.d.as_ref().unwrap())
                        .iter()
                        .any(|r| r.x > b.x0 && r.x < b.x1 && r.y > b.y0 && r.y < b.y1),
                    "{:?} to {:?} through {:?}",
                    g.kind,
                    g.at,
                    t.label
                );
            }
        }
    }

    #[test]
    fn merged_lines_end_soon_closed_ones_stop_only_open_ones_run_on() {
        let h = hundred();
        let p = plan(Shape::Metro, &h, &[], G, None);
        let lines = of_kind(&p, GroundKind::Line);
        let ty = of_kind(&p, GroundKind::Trunk)[0].y.unwrap();
        let mut cols: Vec<f64> = vec![];
        for n in &h {
            let x = at(&p, &n.id).x;
            if !cols.contains(&x) {
                cols.push(x);
            }
        }
        for g in &lines {
            let stops = g.stops.as_ref().unwrap();
            let on: Vec<&GNode> = stops.iter().map(|id| h.iter().find(|n| &n.id == id).unwrap()).collect();
            let pts = points(g.d.as_ref().unwrap());
            let open = on.iter().any(|n| n.state != "merged" && n.state != "closed");
            assert_eq!(g.now.is_some(), open);
            if open {
                continue;
            }
            // Where the last thing on it happens: its last station, a line leaving it, a line landing on it
            let mut last = at(&p, stops.last().unwrap()).x;
            for o in p
                .ground
                .iter()
                .filter(|o| o.kind == GroundKind::Join && o.from.as_ref().is_some_and(|f| stops.contains(f)))
            {
                last = last.max(points(o.d.as_ref().unwrap())[0].x);
            }
            for o in lines.iter().filter(|o| o.into.as_ref().is_some_and(|i| stops.contains(i))) {
                last = last.max(points(o.d.as_ref().unwrap()).last().unwrap().x);
            }
            // It ends before the second column of stations after it
            let end = pts.iter().map(|q| q.x).fold(f64::NEG_INFINITY, f64::max);
            assert!(cols.iter().filter(|&&x| x > last && x < end).count() <= 1);
            if on.last().unwrap().state == "closed" {
                assert!(g.stop);
            } else if let Some(par) = &on[0].parent {
                assert!(on_path(line_of(&p, par).d.as_ref().unwrap(), *pts.last().unwrap()));
            } else {
                assert_eq!(pts.last().unwrap().y, ty);
            }
        }
    }

    // step: the force shape, a tick at a time

    const BX: BBox = BBox {
        x0: -9.,
        y0: -9.,
        x1: 9.,
        y1: 9.,
    };
    fn body(x: f64, y: f64) -> Body {
        Body {
            x,
            y,
            vx: 0.,
            vy: 0.,
            fx: None,
            fy: None,
            bx: BX,
            k: None,
        }
    }
    fn sim(bodies: Vec<Body>, links: &[(usize, usize)]) -> Sim {
        Sim {
            bodies,
            links: links.iter().map(|&(a, b)| (a, b, 1., 110.)).collect(),
            alpha: 1.,
            target: 0.,
            gap: None,
        }
    }

    #[test]
    fn a_link_pulls_its_ends_toward_its_length_nodes_with_none_push_apart() {
        let mut far = sim(vec![body(0., 0.), body(600., 0.)], &[(0, 1)]);
        step(&mut far);
        assert!(far.bodies[1].x - far.bodies[0].x < 600.);
        let mut near = sim(vec![body(0., 0.), body(30., 0.)], &[]);
        step(&mut near);
        assert!(near.bodies[1].x - near.bodies[0].x > 30.);
    }

    #[test]
    fn a_held_node_stays_where_it_is_held_and_what_it_links_to_follows_it() {
        let mut s = sim(
            vec![
                Body {
                    fx: Some(400.),
                    fy: Some(300.),
                    ..body(0., 0.)
                },
                body(20., 0.),
            ],
            &[(0, 1)],
        );
        s.target = 0.3;
        for _ in 0..200 {
            step(&mut s);
        }
        assert_eq!((s.bodies[0].x, s.bodies[0].y), (400., 300.));
        assert!((s.bodies[1].x - 400.).hypot(s.bodies[1].y - 300.) < 250.);
    }

    #[test]
    fn it_settles_in_a_few_hundred_steps_markers_apart_around_the_middle() {
        let links: Vec<(usize, usize)> = (0..30).map(|i| (i, (i * 7 + 3) % 40)).collect();
        let mut s = sim((0..40).map(|i| body((i % 7) as f64 * 3., (i / 7) as f64 * 3.)).collect(), &links);
        let mut n = 0;
        while !settled(&s) && n < 1000 {
            step(&mut s);
            n += 1;
        }
        assert!(n < 400);
        let b = &s.bodies;
        for i in 0..b.len() {
            for j in i + 1..b.len() {
                assert!((b[i].x - b[j].x).hypot(b[i].y - b[j].y) > 18.);
            }
        }
        assert!((b.iter().map(|q| q.x).sum::<f64>() / b.len() as f64).abs() < 40.);
        assert!((b.iter().map(|q| q.y).sum::<f64>() / b.len() as f64).abs() < 40.);
    }

    // The two graphs the atlases draw, and the reads they rest on

    #[test]
    fn reads_iso_times_as_date_parse_does() {
        assert_eq!(iso_ms("1970-01-01T00:00:00Z"), Some(0.));
        assert_eq!(iso_ms("2026-11-20T10:00:00.250Z"), Some(1_795_168_800_250.));
        assert_eq!(iso_ms("2026-11-20T11:00:00+01:00"), iso_ms("2026-11-20T10:00:00Z"));
        assert_eq!(iso_ms("soon"), None);
    }

    #[test]
    fn the_pr_graph_stacks_on_a_shown_parent_else_on_its_base_and_names_lanes_islands_and_marks() {
        let pr = |id: &str, parent: Option<&str>, files: &[&str]| crate::types::Pr {
            id: id.into(),
            number: id.strip_prefix("pr:").and_then(|n| n.parse().ok()),
            title: id.into(),
            state: "open".into(),
            base: "main".into(),
            head: format!("h-{id}"),
            parent: parent.map(Into::into),
            author: Some("ann".into()),
            created: "2026-11-20T10:00:00Z".into(),
            closed: None,
            url: None,
            additions: 0,
            deletions: 0,
            files: files.iter().map(|f| f.to_string()).collect(),
            mentions: vec![],
            entry: None,
            tip: None,
            sha: None,
            updated: None,
            checks: None,
            review: None,
            merge: Some("conflicts".into()),
            conflicts: None,
            auto: None,
            worktree: None,
            restack: false,
        };
        let mut b = pr("pr:2", Some("pr:1"), &[]);
        b.mentions = vec!["pr:1".into(), "pr:9".into()];
        let g = PrGraph {
            base: "main".into(),
            source: "github".into(),
            prs: vec![pr("pr:1", None, &["a.ts", "a.ts", "b.ts"]), b, pr("pr:3", Some("pr:404"), &[])],
            method: None,
        };
        let links = vec![PrLink {
            from: "pr:3".into(),
            to: "pr:1".into(),
            note: None,
        }];
        let (n, e) = prs_graph(&g, &links, &|f| (f == "a.ts").then(|| "Billing".to_string()));
        assert_eq!(n[0].label, "#1 pr:1");
        assert_eq!(n[0].sub.as_deref(), Some("ann · h-pr:1"));
        assert_eq!((n[1].parent.as_deref(), n[1].base.as_deref()), (Some("pr:1"), None));
        assert_eq!((n[2].parent.as_deref(), n[2].base.as_deref()), (None, Some("main")));
        assert_eq!(
            [n[0].lane.as_str(), n[1].lane.as_str(), n[2].lane.as_str()],
            ["stack on h-pr:1", "stack on h-pr:1", "into main"]
        );
        assert_eq!([n[0].group.as_str(), n[2].group.as_str()], ["Billing", "No flow"]);
        assert!(n[0].marks.as_ref().unwrap().clash);
        assert_eq!(n[0].hue, n[1].hue);
        assert_eq!(
            e.iter().map(|x| (x.from.as_str(), x.to.as_str(), x.kind)).collect::<Vec<_>>(),
            [
                ("pr:1", "pr:2", EdgeKind::Stack),
                ("pr:2", "pr:1", EdgeKind::Mention),
                ("pr:3", "pr:1", EdgeKind::Link)
            ]
        );
    }

    #[test]
    fn the_docs_graph_hangs_each_doc_from_its_parent_in_the_root_tree_lit_along_the_way_to_a_change() {
        let row = |path: &str, title: &str, depth: usize, loose: bool| OutlineRow {
            path: path.into(),
            title: title.into(),
            depth,
            loose,
        };
        let rows = vec![
            row("index.md", "Shop", 0, false),
            row("a.md", "Billing", 1, false),
            row("a1.md", "Refunds", 2, false),
            row("b.md", "Jobs", 1, false),
            row("old.md", "Old", 0, true),
        ];
        let changed = HashSet::from(["a1.md".to_string()]);
        let lit = HashSet::from(["index.md".to_string(), "a.md".to_string(), "a1.md".to_string()]);
        let (n, e) = docs_graph(&rows, &changed, &lit, &[("b.md".into(), "a1.md".into())]);
        assert_eq!(
            n.iter().map(|x| x.state.as_str()).collect::<Vec<_>>(),
            ["root", "lit", "chg", "plain", "loose"]
        );
        assert_eq!(n[2].parent.as_deref(), Some("a.md"));
        assert_eq!(n[2].group, "Billing");
        assert_eq!(n[3].group, "Jobs");
        assert_eq!(n[0].group, "Shop");
        assert_eq!(
            e.iter()
                .map(|x| (x.from.as_str(), x.to.as_str(), x.kind, x.lit))
                .collect::<Vec<_>>(),
            [
                ("index.md", "a.md", EdgeKind::Tree, true),
                ("a.md", "a1.md", EdgeKind::Tree, true),
                ("index.md", "b.md", EdgeKind::Tree, false),
                ("b.md", "a1.md", EdgeKind::Cross, false)
            ]
        );
    }
}

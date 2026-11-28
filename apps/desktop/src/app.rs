//! The window: one review's flows, its changes as a diff, its files, the box of its flags and marks, and the atlas.

use crate::atlas::Atlas;
use crate::highlight::{self, FileHl};
use crate::review::{Filter, Model, Row};
use crate::theme::{self, BASE, CODE, LG, MD, MONO, ROW, SANS, SM, SNAP, SPRING, Theme, XS};
use gpui::{
    AnimationExt, AnyElement, AppContext, ClickEvent, Context, ElementId, FocusHandle, FontWeight, HighlightStyle, InteractiveElement,
    IntoElement, MouseButton, MouseMoveEvent, ParentElement, Render, SharedString, SpringAnimation, StatefulInteractiveElement, Styled,
    StyledText, Subscription, Task, UniformListScrollHandle, Window, WindowAppearance, actions, canvas, div, point, prelude::FluentBuilder,
    px, relative, uniform_list,
};
use std::collections::HashSet;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

actions!(treefy, [ToggleBox, Dismiss]);

#[derive(Clone, Copy, PartialEq)]
enum Tab {
    Review,
    Atlas,
}

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    System,
    Light,
    Dark,
}

/// What a bench run does after the review is painted (TREEFY_BENCH, a comma list of scroll, moves, atlas).
struct Bench {
    on: bool,
    steps: Vec<String>,
    scroll: Option<(f32, Instant, Vec<f32>)>,
}

pub struct TreefyApp {
    model: Option<Rc<Model>>,
    error: Option<SharedString>,
    hl: Vec<Option<Arc<FileHl>>>,
    tab: Tab,
    doc: usize,
    filter: Filter,
    picked: Option<(usize, usize)>,
    folded_nodes: HashSet<(usize, usize)>,
    folded: HashSet<(usize, usize)>,
    marks: HashSet<(usize, usize)>,
    rows: Rc<Vec<Row>>,
    tree: Rc<Vec<usize>>,
    list: UniformListScrollHandle,
    mode: Mode,
    box_open: bool,
    hovered: Option<SharedString>,
    pressed: Option<SharedString>,
    atlas: Option<Atlas>,
    focus: FocusHandle,
    t0: Option<SystemTime>,
    painted: bool,
    moved: Option<(&'static str, Instant)>,
    bench: Bench,
    _tasks: Vec<Task<()>>,
    _subs: Vec<Subscription>,
}

impl TreefyApp {
    pub fn new(loaded: Task<Result<Model, String>>, t0: Option<SystemTime>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let focus = cx.focus_handle();
        window.focus(&focus, cx);
        let load = cx.spawn(async move |this, cx| {
            let result = loaded.await;
            this.update(cx, |this, cx| match result {
                Ok(m) => this.set_model(m, cx),
                Err(e) => {
                    this.error = Some(e.into());
                    cx.notify()
                }
            })
            .ok();
        });
        let subs = vec![cx.observe_window_appearance(window, |_, _, cx| cx.notify())];
        let steps: Vec<String> = std::env::var("TREEFY_BENCH")
            .map(|s| s.split(',').map(str::to_string).collect())
            .unwrap_or_default();
        TreefyApp {
            model: None,
            error: None,
            hl: vec![],
            tab: Tab::Review,
            doc: 0,
            filter: Filter::All,
            picked: None,
            folded_nodes: HashSet::new(),
            folded: HashSet::new(),
            marks: HashSet::new(),
            rows: Rc::default(),
            tree: Rc::default(),
            list: UniformListScrollHandle::new(),
            // TREEFY_THEME=light or dark starts there; the button turns it
            mode: match std::env::var("TREEFY_THEME").as_deref() {
                Ok("light") => Mode::Light,
                Ok("dark") => Mode::Dark,
                _ => Mode::System,
            },
            box_open: false,
            hovered: None,
            pressed: None,
            atlas: None,
            focus,
            t0,
            painted: false,
            moved: None,
            bench: Bench {
                on: !steps.is_empty(),
                steps,
                scroll: None,
            },
            _tasks: vec![load],
            _subs: subs,
        }
    }

    fn set_model(&mut self, m: Model, cx: &mut Context<Self>) {
        self.set_rc(Rc::new(m), cx)
    }

    fn set_rc(&mut self, m: Rc<Model>, cx: &mut Context<Self>) {
        self.hl = vec![None; m.files.len()];
        self.model = Some(m.clone());
        self.refresh_rows();
        self.refresh_tree();
        cx.notify();
        // Colours: eight workers, each a stripe of the files, so the first files come back first
        let files: Arc<Vec<_>> = Arc::new(m.files.iter().map(|f| Arc::new(clone_file(f))).collect());
        for w in 0..8 {
            let files = files.clone();
            let job = cx.background_spawn(async move {
                (w..files.len())
                    .step_by(8)
                    .filter_map(|i| highlight::file(&files[i]).map(|h| (i, Arc::new(h))))
                    .collect::<Vec<_>>()
            });
            self._tasks.push(cx.spawn(async move |this, cx| {
                let done = job.await;
                this.update(cx, |this, cx| {
                    for (i, h) in done {
                        this.hl[i] = Some(h);
                    }
                    cx.notify()
                })
                .ok();
            }));
        }
    }

    fn refresh_rows(&mut self) {
        let Some(m) = &self.model else { return };
        let hunks = m.hunks_of(self.filter);
        self.rows = Rc::new(m.rows(&hunks, |f, h| self.folded.contains(&(f, h))));
    }

    fn refresh_tree(&mut self) {
        let Some(m) = &self.model else { return };
        let Some(d) = m.docs.get(self.doc) else { return };
        let mut out = vec![];
        let mut hide_below: Option<usize> = None;
        for (i, n) in d.nodes.iter().enumerate() {
            if let Some(depth) = hide_below {
                if n.depth > depth {
                    continue;
                }
                hide_below = None;
            }
            out.push(i);
            if self.folded_nodes.contains(&(self.doc, i)) {
                hide_below = Some(n.depth);
            }
        }
        self.tree = Rc::new(out);
    }

    // The moves, each as a click makes it

    fn show(&mut self, filter: Filter, cx: &mut Context<Self>) {
        self.filter = filter;
        self.refresh_rows();
        self.list.scroll_to_item(0, gpui::ScrollStrategy::Top);
        cx.notify();
    }

    fn open_file(&mut self, f: usize, cx: &mut Context<Self>) {
        self.picked = None;
        self.show(Filter::File(f), cx);
    }

    fn open_doc(&mut self, d: usize, cx: &mut Context<Self>) {
        self.doc = d;
        self.picked = None;
        self.refresh_tree();
        self.show(Filter::All, cx);
    }

    fn pick_node(&mut self, d: usize, n: usize, cx: &mut Context<Self>) {
        self.picked = Some((d, n));
        self.show(Filter::Node(d, n), cx);
    }

    fn fold_node(&mut self, d: usize, n: usize, cx: &mut Context<Self>) {
        if !self.folded_nodes.remove(&(d, n)) {
            self.folded_nodes.insert((d, n));
        }
        self.refresh_tree();
        cx.notify();
    }

    fn fold_hunk(&mut self, f: usize, h: usize, cx: &mut Context<Self>) {
        if !self.folded.remove(&(f, h)) {
            self.folded.insert((f, h));
        }
        self.refresh_rows();
        cx.notify();
    }

    fn mark(&mut self, f: usize, h: usize, cx: &mut Context<Self>) {
        if self.marks.remove(&(f, h)) {
            self.folded.remove(&(f, h));
        } else {
            self.marks.insert((f, h));
            // A reviewed change folds shut
            self.folded.insert((f, h));
        }
        self.refresh_rows();
        cx.notify();
    }

    fn open_tab(&mut self, tab: Tab, cx: &mut Context<Self>) {
        self.tab = tab;
        if tab == Tab::Atlas
            && self.atlas.is_none()
            && let Some(m) = &self.model
        {
            self.atlas = Some(Atlas::new(m, cx));
        }
        cx.notify();
    }

    fn flip_box(&mut self, cx: &mut Context<Self>) {
        self.box_open = !self.box_open;
        cx.notify();
    }

    fn toggle_box(&mut self, _: &ToggleBox, _: &mut Window, cx: &mut Context<Self>) {
        self.flip_box(cx)
    }

    fn dismiss(&mut self, _: &Dismiss, _: &mut Window, cx: &mut Context<Self>) {
        if self.box_open {
            self.box_open = false;
            cx.notify();
        } else if self.filter != Filter::All {
            self.picked = None;
            self.show(Filter::All, cx);
        }
    }

    fn theme(&self, window: &Window) -> Theme {
        match self.mode {
            Mode::Light => theme::light(),
            Mode::Dark => theme::dark(),
            Mode::System => match window.appearance() {
                WindowAppearance::Dark | WindowAppearance::VibrantDark => theme::dark(),
                _ => theme::light(),
            },
        }
    }

    /// A control: it tracks hover and press for its motion, and acts on a click.
    fn control(
        &self,
        id: impl Into<SharedString>,
        cx: &mut Context<Self>,
        click: impl Fn(&mut Self, &mut Context<Self>) + 'static,
    ) -> gpui::Stateful<gpui::Div> {
        let id: SharedString = id.into();
        div()
            .id(ElementId::Name(id.clone()))
            .cursor_pointer()
            .rounded(px(6.))
            .on_hover(cx.listener({
                let id = id.clone();
                move |this, h: &bool, _, cx| {
                    if *h {
                        this.hovered = Some(id.clone());
                    } else if this.hovered.as_ref() == Some(&id) {
                        this.hovered = None;
                    }
                    cx.notify()
                }
            }))
            .on_mouse_down(
                MouseButton::Left,
                cx.listener({
                    let id = id.clone();
                    move |this, _, _, cx| {
                        this.pressed = Some(id.clone());
                        cx.notify()
                    }
                }),
            )
            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| click(this, cx)))
    }

    /// The control's motion: its fill eases between rest, hover and press, and its body dips a pixel while pressed.
    fn motion(&self, id: &str, el: gpui::Stateful<gpui::Div>, on: bool, t: &Theme) -> AnyElement {
        let hovered = self.hovered.as_deref() == Some(id);
        let pressed = self.pressed.as_deref() == Some(id);
        let target = if pressed {
            2.
        } else if hovered || on {
            1.
        } else {
            0.
        };
        let (rest, over, down) = (theme::fade(t.hover, 0.), if on { t.active } else { t.hover }, t.active);
        el.relative()
            .with_spring(
                ElementId::Name(format!("{id}·motion").into()),
                SpringAnimation::new(SNAP).to(gpui::AnimationPhase(target)),
                move |el, p| {
                    let bg = if p.0 <= 1. {
                        p.interpolate_clamped(rest, over)
                    } else {
                        p.interpolate_between_clamped(1.0..=2.0, over, down)
                    };
                    el.bg(bg).top(px(p.interpolate_between_clamped(1.0..=2.0, 0., 1.)))
                },
            )
            .into_any_element()
    }

    fn button(
        &self,
        id: &'static str,
        label: impl IntoElement,
        on: bool,
        t: &Theme,
        cx: &mut Context<Self>,
        click: impl Fn(&mut Self, &mut Context<Self>) + 'static,
    ) -> AnyElement {
        let el = self
            .control(id, cx, click)
            .h(px(32.))
            .px(px(12.))
            .flex()
            .items_center()
            .gap(px(8.))
            .text_size(px(BASE))
            .text_color(if on { t.fg } else { t.fg2 })
            .child(label);
        self.motion(id, el, on, t)
    }

    // The views

    fn top(&self, m: &Model, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let tab_w = 88.;
        let at = if self.tab == Tab::Review { 0. } else { tab_w };
        div()
            .h(px(56.))
            .flex_none()
            .flex()
            .items_center()
            .gap(px(8.))
            .px(px(16.))
            .border_b_1()
            .border_color(t.border)
            .child(div().font_weight(FontWeight::SEMIBOLD).text_size(px(LG)).child("treefy"))
            .child(div().text_color(t.border2).text_size(px(20.)).child("/"))
            .child(div().font_weight(FontWeight::MEDIUM).child(m.label.clone()))
            .child(badge(format!("{} files", m.files.len()), t.fg2, t.hover))
            .child(badge(format!("+{} −{}", m.adds, m.dels), t.fg2, t.hover))
            .child(badge(format!("{} flags", m.flags.len()), t.amber, t.amber_soft))
            .child(
                div()
                    .relative()
                    .ml(px(16.))
                    .h(px(56.))
                    .flex()
                    .items_center()
                    .child(self.tab_button("tab-review", "Review", Tab::Review, tab_w, t, cx))
                    .child(self.tab_button("tab-atlas", "Atlas", Tab::Atlas, tab_w, t, cx))
                    // The pill under the open tab slides to the one picked
                    .child(
                        div()
                            .absolute()
                            .bottom(px(0.))
                            .h(px(2.))
                            .w(px(tab_w - 24.))
                            .rounded(px(2.))
                            .bg(t.fg)
                            .with_spring("tab-pill", SpringAnimation::new(SPRING).to(px(at)), |el, x| el.left(x + px(12.))),
                    ),
            )
            .child(div().flex_1())
            .child(
                self.button(
                    "box",
                    div()
                        .child("Flags and marks")
                        .child(kbd("Ctrl K", t))
                        .flex()
                        .gap(px(8.))
                        .items_center(),
                    self.box_open,
                    t,
                    cx,
                    |this, cx| {
                        this.box_open = !this.box_open;
                        cx.notify()
                    },
                ),
            )
            .child(self.button(
                "theme",
                match self.mode {
                    Mode::System => "System",
                    Mode::Light => "Light",
                    Mode::Dark => "Dark",
                },
                false,
                t,
                cx,
                |this, cx| {
                    this.mode = match this.mode {
                        Mode::System => Mode::Light,
                        Mode::Light => Mode::Dark,
                        Mode::Dark => Mode::System,
                    };
                    cx.notify()
                },
            ))
    }

    fn tab_button(&self, id: &'static str, label: &'static str, tab: Tab, w: f32, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        let on = self.tab == tab;
        let el = self
            .control(id, cx, move |this, cx| this.open_tab(tab, cx))
            .w(px(w))
            .h(px(32.))
            .flex()
            .justify_center()
            .items_center()
            .text_color(if on { t.fg } else { t.fg2 })
            .child(label);
        self.motion(id, el, false, t)
    }

    fn review(&self, m: &Rc<Model>, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex_1()
            .min_h_0()
            .flex()
            .child(self.flows(m, t, cx))
            .child(self.flow(m, t, cx))
            .child(self.changes(m, t, cx))
    }

    fn row_item(
        &self,
        id: impl Into<SharedString>,
        on: bool,
        t: &Theme,
        cx: &mut Context<Self>,
        click: impl Fn(&mut Self, &mut Context<Self>) + 'static,
    ) -> gpui::Stateful<gpui::Div> {
        self.control(id, cx, click)
            .h(px(28.))
            .px(px(8.))
            .mx(px(8.))
            .flex()
            .items_center()
            .gap(px(8.))
            .when(on, |el| el.bg(t.accent_soft).text_color(t.accent))
            .when(!on, |el| el.hover(|s| s.bg(t.hover)))
            .active(|s| s.bg(t.active))
    }

    fn flows(&self, m: &Rc<Model>, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let mut list = div().flex().flex_col().gap(px(2.)).py(px(8.));
        list = list.child(section("Flows", t));
        list = list.child(
            self.row_item("flow-all", self.filter == Filter::All, t, cx, |this, cx| {
                this.picked = None;
                this.show(Filter::All, cx)
            })
            .child(div().flex_1().child("All changes"))
            .child(count(m.hunks, t)),
        );
        for (d, doc) in m.docs.iter().enumerate() {
            let on = self.doc == d;
            list = list.child(
                self.row_item(SharedString::from(format!("flow-{d}")), on, t, cx, move |this, cx| {
                    this.open_doc(d, cx)
                })
                .child(dot(if doc.status.as_ref() == "unchanged" { t.border2 } else { t.amber }))
                .child(div().flex_1().truncate().child(doc.title.clone()))
                .child(count(doc.explains, t)),
            );
        }
        list = list.child(
            self.row_item("flow-loose", self.filter == Filter::Loose, t, cx, |this, cx| {
                this.picked = None;
                this.show(Filter::Loose, cx)
            })
            .child(div().flex_1().truncate().text_color(t.fg2).child("Code no node explains"))
            .child(count(m.loose.len(), t)),
        );
        let files = m.files.len();
        let filter = self.filter;
        div()
            .w(px(280.))
            .flex_none()
            .h_full()
            .flex()
            .flex_col()
            .border_r_1()
            .border_color(t.border)
            .bg(t.bg2)
            .child(list)
            .child(div().pt(px(8.)).child(section(&format!("Files · {files}"), t)))
            .child(
                div().flex_1().min_h_0().child(
                    uniform_list(
                        "files",
                        files,
                        cx.processor(move |this, range: std::ops::Range<usize>, window, cx| {
                            let t = this.theme(window);
                            let m = this.model.clone().unwrap();
                            range
                                .map(|f| {
                                    let fm = &m.files[f];
                                    let (dir, name) = fm.path.rsplit_once('/').unwrap_or(("", &fm.path));
                                    this.row_item(
                                        SharedString::from(format!("file-{f}")),
                                        filter == Filter::File(f),
                                        &t,
                                        cx,
                                        move |this, cx| this.open_file(f, cx),
                                    )
                                    .text_size(px(MD))
                                    .child(div().flex_none().child(name.to_string()))
                                    .child(
                                        div()
                                            .flex_1()
                                            .min_w_0()
                                            .truncate()
                                            .text_color(t.fg3)
                                            .text_size(px(SM))
                                            .child(dir.to_string()),
                                    )
                                    .child(div().text_size(px(SM)).text_color(t.green).child(format!("+{}", fm.adds)))
                                    .child(div().text_size(px(SM)).text_color(t.red).child(format!("−{}", fm.dels)))
                                })
                                .collect()
                        }),
                    )
                    .size_full(),
                ),
            )
    }

    fn flow(&self, m: &Rc<Model>, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(doc) = m.docs.get(self.doc) else {
            return div().w(px(360.)).into_any_element();
        };
        let d = self.doc;
        let tree = self.tree.clone();
        div()
            .w(px(360.))
            .flex_none()
            .h_full()
            .flex()
            .flex_col()
            .border_r_1()
            .border_color(t.border)
            .child(
                div()
                    .px(px(16.))
                    .py(px(12.))
                    .flex()
                    .flex_col()
                    .gap(px(4.))
                    .border_b_1()
                    .border_color(t.border)
                    .child(div().text_size(px(LG)).font_weight(FontWeight::SEMIBOLD).child(doc.title.clone()))
                    .child(div().text_size(px(SM)).text_color(t.fg3).font_family(MONO).child(doc.path.clone())),
            )
            .child(
                div().flex_1().min_h_0().py(px(8.)).child(
                    uniform_list(
                        "tree",
                        tree.len(),
                        cx.processor(move |this, range: std::ops::Range<usize>, window, cx| {
                            let t = this.theme(window);
                            let m = this.model.clone().unwrap();
                            range
                                .map(|r| {
                                    let n = tree[r];
                                    let node = &m.docs[d].nodes[n];
                                    let on = this.picked == Some((d, n));
                                    let folded = this.folded_nodes.contains(&(d, n));
                                    let (bar, text) = match node.diff {
                                        b'+' => (t.green, t.fg),
                                        b'-' => (t.red, t.fg3),
                                        _ => (theme::fade(t.bg, 0.), t.fg),
                                    };
                                    this.row_item(SharedString::from(format!("node-{d}-{n}")), on, &t, cx, move |this, cx| {
                                        this.pick_node(d, n, cx)
                                    })
                                    .pl(px(8. + node.depth as f32 * 16.))
                                    .child(div().w(px(3.)).h(px(16.)).rounded(px(2.)).bg(bar))
                                    .child(
                                        div()
                                            .id(SharedString::from(format!("fold-{d}-{n}")))
                                            .w(px(16.))
                                            .flex_none()
                                            .text_color(t.fg3)
                                            .when(node.kids, |el| {
                                                el.child(if folded { "▸" } else { "▾" }).on_click(cx.listener(
                                                    move |this, _: &ClickEvent, _, cx| {
                                                        cx.stop_propagation();
                                                        this.fold_node(d, n, cx)
                                                    },
                                                ))
                                            }),
                                    )
                                    .child(
                                        div()
                                            .flex_1()
                                            .min_w_0()
                                            .flex()
                                            .items_baseline()
                                            .gap(px(6.))
                                            .overflow_hidden()
                                            .child(
                                                div()
                                                    .flex_none()
                                                    .text_color(if on { t.accent } else { text })
                                                    .child(node.name.clone()),
                                            )
                                            .child(
                                                div()
                                                    .flex_1()
                                                    .min_w_0()
                                                    .truncate()
                                                    .text_color(t.fg3)
                                                    .text_size(px(MD))
                                                    .child(node.rest.clone()),
                                            ),
                                    )
                                    .when(!node.hunks.is_empty(), |el| el.child(count(node.hunks.len(), &t)))
                                })
                                .collect()
                        }),
                    )
                    .size_full(),
                ),
            )
            .into_any_element()
    }

    fn changes(&self, m: &Rc<Model>, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let rows = self.rows.clone();
        let title: SharedString = match self.filter {
            Filter::All => "All changes".into(),
            Filter::File(f) => m.files[f].path.clone(),
            Filter::Node(d, n) => m.docs[d].nodes[n].name.clone(),
            Filter::Loose => "Code no node explains".into(),
        };
        let shown = rows.iter().filter(|r| matches!(r, Row::Head(..))).count();
        div()
            .flex_1()
            .min_w_0()
            .h_full()
            .flex()
            .flex_col()
            .child(
                div()
                    .h(px(48.))
                    .flex_none()
                    .px(px(16.))
                    .flex()
                    .items_center()
                    .gap(px(12.))
                    .child(div().font_weight(FontWeight::SEMIBOLD).truncate().child(title))
                    .child(
                        div()
                            .text_color(t.fg3)
                            .text_size(px(MD))
                            .child(format!("{} changes, {} rows", fmt(shown), fmt(rows.len()))),
                    )
                    .child(div().flex_1())
                    .child(div().text_color(t.fg2).text_size(px(MD)).child(format!(
                        "{} of {} reviewed",
                        fmt(self.marks.len()),
                        fmt(m.hunks)
                    ))),
            )
            .child(
                div().flex_1().min_h_0().font_family(MONO).text_size(px(CODE)).child(
                    uniform_list(
                        "changes",
                        rows.len(),
                        cx.processor(move |this, range: std::ops::Range<usize>, window, cx| {
                            let t = this.theme(window);
                            let m = this.model.clone().unwrap();
                            range
                                .map(|i| div().w_full().px(px(16.)).child(this.change_row(&m, rows[i], i, &t, cx)))
                                .collect()
                        }),
                    )
                    .track_scroll(&self.list)
                    .size_full(),
                ),
            )
    }

    fn change_row(&self, m: &Model, row: Row, i: usize, t: &Theme, cx: &mut Context<Self>) -> AnyElement {
        match row {
            Row::Gap => div().h(px(ROW)).into_any_element(),
            Row::Head(f, h) => {
                let (f, h) = (f as usize, h as usize);
                let hunk = &m.files[f].hunks[h];
                let folded = self.folded.contains(&(f, h));
                let marked = self.marks.contains(&(f, h));
                let check: SharedString = format!("check-{f}-{h}").into();
                let mut el = div()
                    .id(("head", i))
                    .h(px(ROW))
                    .w_full()
                    .px(px(8.))
                    .flex()
                    .items_center()
                    .gap(px(8.))
                    .border_1()
                    .when(!folded, |el| el.border_b_0())
                    .border_color(t.border)
                    .rounded_t(px(8.))
                    .when(folded, |el| el.rounded_b(px(8.)))
                    .bg(if marked { theme::fade(t.green_soft, 0.7) } else { t.bg2 })
                    .font_family(SANS)
                    .text_size(px(SM))
                    .cursor_pointer()
                    .hover(|s| s.bg(t.hover))
                    .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.fold_hunk(f, h, cx)))
                    .child(div().w(px(12.)).text_color(t.fg3).child(if folded { "▸" } else { "▾" }))
                    .child(
                        div()
                            .font_family(MONO)
                            .text_color(if marked { t.fg2 } else { t.fg })
                            .child(m.files[f].path.clone()),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .font_family(MONO)
                            .text_color(t.fg3)
                            .child(hunk.head.clone()),
                    );
                for name in hunk.nodes.iter().take(2) {
                    el = el.child(
                        div()
                            .px(px(6.))
                            .rounded(px(4.))
                            .bg(t.accent_soft)
                            .text_color(t.accent)
                            .text_size(px(XS))
                            .child(name.clone()),
                    );
                }
                el.child(
                    self.control(check.clone(), cx, move |this, cx| this.mark(f, h, cx))
                        .size(px(16.))
                        .rounded(px(8.))
                        .border_1()
                        .flex()
                        .items_center()
                        .justify_center()
                        .text_size(px(XS))
                        .text_color(gpui::white())
                        .child("✓")
                        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                        .with_spring(
                            ElementId::Name(format!("{check}·mark").into()),
                            SpringAnimation::new(SPRING).to(marked),
                            {
                                let (off_bg, on_bg, off_edge, on_edge) = (t.surface, t.green_fill, t.border2, t.green_fill);
                                move |el, p| {
                                    el.bg(p.interpolate_clamped(off_bg, on_bg))
                                        .border_color(p.interpolate_clamped(off_edge, on_edge))
                                        .opacity(0.6 + 0.4 * p.0.clamp(0., 1.))
                                }
                            },
                        ),
                )
                .into_any_element()
            }
            Row::Line(f, h, l) => {
                let (f, h, l) = (f as usize, h as usize, l as usize);
                let hunk = &m.files[f].hunks[h];
                let line = &hunk.lines[l];
                let last = l + 1 == hunk.lines.len();
                let (bg, num_bg, mark, mark_color) = match line.kind {
                    b'+' => (t.add_bg, t.add_strong, "+", t.green),
                    b'-' => (t.del_bg, t.del_strong, "−", t.red),
                    _ => (t.surface, t.surface, "", t.fg3),
                };
                let num_color = if line.kind == b' ' { t.fg3 } else { t.fg2 };
                let spans = self
                    .hl
                    .get(f)
                    .and_then(|x| x.as_ref())
                    .and_then(|x| x.get(h))
                    .and_then(|x| x.get(l));
                let mut code = StyledText::new(line.text.clone());
                if let Some(spans) = spans {
                    let syntax = t.syntax;
                    code = code.with_highlights(spans.iter().map(|&(s, e, c)| {
                        (
                            s as usize..e as usize,
                            HighlightStyle {
                                color: Some(syntax[c as usize]),
                                ..Default::default()
                            },
                        )
                    }));
                }
                div()
                    .h(px(ROW))
                    .w_full()
                    .flex()
                    .border_l_1()
                    .border_r_1()
                    .border_color(t.border)
                    .when(last, |el| el.border_b_1().rounded_b(px(8.)))
                    .overflow_hidden()
                    .bg(bg)
                    .child(num(if line.kind == b'+' { None } else { Some(line.old) }, num_bg, num_color))
                    .child(num(if line.kind == b'-' { None } else { Some(line.new) }, num_bg, num_color))
                    .child(
                        div()
                            .w(px(22.))
                            .flex_none()
                            .flex()
                            .justify_center()
                            .text_color(mark_color)
                            .child(mark),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .whitespace_nowrap()
                            .overflow_hidden()
                            .text_color(t.fg)
                            .child(code),
                    )
                    .into_any_element()
            }
        }
    }

    fn the_box(&self, m: &Rc<Model>, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let total = m.hunks.max(1);
        let done = self.marks.len();
        let mut kinds: Vec<(SharedString, usize)> = vec![];
        for f in &m.flags {
            match kinds.iter_mut().find(|(k, _)| *k == f.kind) {
                Some((_, n)) => *n += 1,
                None => kinds.push((f.kind.clone(), 1)),
            }
        }
        let mut by_flow = div().flex().flex_col().gap(px(4.));
        for doc in m.docs.iter().filter(|d| d.explains > 0) {
            let mine: HashSet<(usize, usize)> = doc.nodes.iter().flat_map(|n| n.hunks.iter().copied()).collect();
            let r = mine.iter().filter(|x| self.marks.contains(x)).count();
            by_flow = by_flow.child(
                div()
                    .flex()
                    .gap(px(8.))
                    .text_size(px(MD))
                    .child(div().flex_1().truncate().child(doc.title.clone()))
                    .child(div().text_color(t.fg3).child(format!("{r} / {}", mine.len()))),
            );
        }
        let flags = m.flags.len();
        let (bg, border, shadow) = (t.surface, t.border, t.shadow);
        div()
            .absolute()
            .right(px(16.))
            .w(px(400.))
            .max_h(relative(0.8))
            .flex()
            .flex_col()
            .gap(px(16.))
            .p(px(20.))
            .bg(bg)
            .border_1()
            .border_color(border)
            .rounded(px(12.))
            .shadow(vec![gpui::BoxShadow {
                color: shadow,
                offset: point(px(0.), px(24.)),
                blur_radius: px(60.),
                spread_radius: px(0.),
                inset: false,
            }])
            .child(div().text_size(px(LG)).font_weight(FontWeight::SEMIBOLD).child("Flags and marks"))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(8.))
                    .child(
                        div()
                            .text_color(t.fg2)
                            .text_size(px(MD))
                            .child(format!("{} of {} changes reviewed", fmt(done), fmt(m.hunks))),
                    )
                    .child(
                        div()
                            .h(px(6.))
                            .rounded(px(3.))
                            .bg(t.hover)
                            .child(div().h_full().rounded(px(3.)).bg(t.green_fill).with_spring(
                                "box-progress",
                                SpringAnimation::new(SPRING).to(done as f32 / total as f32),
                                |el, p| el.w(relative(p.clamp(0., 1.))),
                            )),
                    )
                    .child(by_flow),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(px(8.))
                    .children(kinds.into_iter().map(|(k, n)| badge(format!("{n} {k}"), t.amber, t.amber_soft))),
            )
            .child(
                div().h(px(260.)).child(
                    uniform_list(
                        "flags",
                        flags,
                        cx.processor(|this, range: std::ops::Range<usize>, window, cx| {
                            let t = this.theme(window);
                            let m = this.model.clone().unwrap();
                            range
                                .map(|i| {
                                    let flag = &m.flags[i];
                                    let file = flag.file;
                                    this.row_item(SharedString::from(format!("flag-{i}")), false, &t, cx, move |this, cx| {
                                        if let Some(f) = file {
                                            this.box_open = false;
                                            this.open_file(f, cx)
                                        }
                                    })
                                    .mx(px(0.))
                                    .text_size(px(MD))
                                    .child(dot(t.amber))
                                    .child(div().flex_1().min_w_0().truncate().child(flag.text.clone()))
                                })
                                .collect()
                        }),
                    )
                    .size_full(),
                ),
            )
            // It opens from where it stands: in from above, a little, and fading up
            .with_spring("box-open", SpringAnimation::new(SPRING).to(true).from(false), |el, p| {
                el.top(px(56. + 8. * p.0)).opacity(p.0.clamp(0., 1.))
            })
    }

    fn atlas_view(&mut self, t: &Theme, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let reduce = cx.reduce_motion();
        let Some(atlas) = self.atlas.as_mut() else {
            return div().into_any_element();
        };
        if !atlas.ready(reduce) {
            window.request_animation_frame();
            return div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .text_color(t.fg3)
                .child("Laying out the atlas…")
                .into_any_element();
        }
        let mut just_settled = false;
        if !atlas.settled {
            if atlas.advance(reduce) {
                window.request_animation_frame();
            } else if self.bench.on {
                eprintln!(
                    "bench atlas settled {} nodes in {:.0} ms over {} frames",
                    atlas.len(),
                    atlas.settle_time().as_secs_f64() * 1e3,
                    atlas.frames
                );
                just_settled = true;
            }
        }
        let (frame, nodes, settled) = (atlas.frame(t), atlas.len(), atlas.settled);
        if just_settled {
            self.next_bench(cx);
        }
        div()
            .id("atlas")
            .flex_1()
            .min_h_0()
            .relative()
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| {
                if let Some(a) = this.atlas.as_mut() {
                    let at = a.node_at(e.position);
                    if at != a.hovered {
                        a.hovered = at;
                        cx.notify()
                    }
                }
            }))
            .on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                if let Some(a) = this.atlas.as_mut() {
                    a.picked = a.hovered;
                    cx.notify()
                }
            }))
            .child(canvas(|_, _, _| (), move |bounds, _, window, cx| frame(bounds, window, cx)).size_full())
            .child(
                div()
                    .absolute()
                    .left(px(16.))
                    .top(px(16.))
                    .text_size(px(SM))
                    .text_color(t.fg3)
                    .child(format!("{nodes} nodes · {}", if settled { "settled" } else { "settling" })),
            )
            .into_any_element()
    }

    // Launch and bench timing

    fn on_painted(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.painted = true;
        let t0 = self.t0;
        let entity = cx.entity();
        window.on_next_frame(move |_, cx| {
            if let Some(t0) = t0 {
                let ms = SystemTime::now().duration_since(t0).map(|d| d.as_secs_f64() * 1e3).unwrap_or(-1.);
                eprintln!("painted {ms:.1} ms");
            }
            if std::env::var("TREEFY_EXIT").is_ok_and(|v| v == "1") {
                cx.quit();
                return;
            }
            entity.update(cx, |this, cx| this.next_bench(cx));
        });
    }

    fn next_bench(&mut self, cx: &mut Context<Self>) {
        if self.bench.steps.is_empty() {
            return;
        }
        let step = self.bench.steps.remove(0);
        match step.as_str() {
            "scroll" => {
                eprintln!("bench scroll start");
                self.bench.scroll = Some((0., Instant::now(), vec![]));
                cx.notify();
            }
            "moves" => {
                let task = cx.spawn(async move |this, cx| {
                    let moves: [(&'static str, fn(&mut TreefyApp, &mut Context<TreefyApp>)); 12] = [
                        ("open a file", |a, cx| a.open_file(150, cx)),
                        ("open another file", |a, cx| a.open_file(7, cx)),
                        ("all changes", |a, cx| a.show(Filter::All, cx)),
                        ("fold a change", |a, cx| a.fold_hunk(0, 0, cx)),
                        ("unfold it", |a, cx| a.fold_hunk(0, 0, cx)),
                        ("mark a change", |a, cx| a.mark(0, 1, cx)),
                        ("open a flow", |a, cx| a.open_doc(2, cx)),
                        ("jump to a node", |a, cx| a.pick_node(2, 5, cx)),
                        ("fold a node", |a, cx| a.fold_node(2, 0, cx)),
                        ("unfold it", |a, cx| a.fold_node(2, 0, cx)),
                        ("open the box", |a, cx| a.flip_box(cx)),
                        ("close the box", |a, cx| a.flip_box(cx)),
                    ];
                    for (name, f) in moves {
                        cx.background_executor().timer(Duration::from_millis(300)).await;
                        this.update(cx, |this, cx| {
                            this.moved = Some((name, Instant::now()));
                            f(this, cx);
                            cx.notify()
                        })
                        .ok();
                    }
                    cx.background_executor().timer(Duration::from_millis(300)).await;
                    this.update(cx, |this, cx| this.next_bench(cx)).ok();
                });
                self._tasks.push(task);
            }
            "atlas" => {
                self.moved = Some(("open the atlas", Instant::now()));
                self.open_tab(Tab::Atlas, cx);
            }
            // A second window in the running app: what a launch costs once the GPU is up
            "window" => {
                let m = self.model.clone().unwrap();
                let at = SystemTime::now();
                let bounds = gpui::Bounds::centered(None, gpui::size(px(1440.), px(900.)), cx);
                let options = gpui::WindowOptions {
                    window_bounds: Some(gpui::WindowBounds::Windowed(bounds)),
                    ..Default::default()
                };
                cx.open_window(options, |window, cx| {
                    cx.new(|cx| {
                        let mut a = TreefyApp::new(Task::ready(Err(String::new())), Some(at), window, cx);
                        a.bench.steps.clear();
                        a.set_rc(m, cx);
                        a
                    })
                })
                .ok();
                self.next_bench(cx);
            }
            "box" => {
                self.flip_box(cx);
                self.next_bench(cx)
            }
            "quit" => cx.quit(),
            _ => self.next_bench(cx),
        }
    }

    fn scroll_tick(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some((y, last, gaps)) = self.bench.scroll.as_mut() else {
            return;
        };
        let now = Instant::now();
        if *y > 0. {
            gaps.push((now - *last).as_secs_f32() * 1e3);
        }
        *last = now;
        let handle = self.list.0.borrow().base_handle.clone();
        let max = f32::from(handle.max_offset().y);
        if *y > 0. && *y >= max {
            gaps.sort_by(f32::total_cmp);
            let n = gaps.len();
            let over = gaps.iter().filter(|g| **g > 16.).count();
            eprintln!(
                "bench scroll done {} px in {} frames: frame gap p50 {:.2} p99 {:.2} max {:.2} ms, {} over 16 ms",
                max as u32,
                n,
                gaps[n / 2],
                gaps[n * 99 / 100],
                gaps[n - 1],
                over
            );
            self.bench.scroll = None;
            self.next_bench(cx);
            return;
        }
        *y = (*y + 200.).min(max.max(1.));
        handle.set_offset(point(px(0.), px(-*y)));
        window.request_animation_frame();
    }
}

impl Render for TreefyApp {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = self.theme(window);
        if let Some((name, at)) = self.moved.take() {
            window.on_next_frame(move |_, _| eprintln!("move {name} {:.1} ms", at.elapsed().as_secs_f64() * 1e3));
        }
        self.scroll_tick(window, cx);
        let root = div()
            .id("root")
            .key_context("Treefy")
            .track_focus(&self.focus)
            .on_action(cx.listener(Self::toggle_box))
            .on_action(cx.listener(Self::dismiss))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _, _, cx| {
                    if this.pressed.take().is_some() {
                        cx.notify()
                    }
                }),
            )
            .size_full()
            .relative()
            .flex()
            .flex_col()
            .bg(t.bg)
            .text_color(t.fg)
            .font_family(SANS)
            .text_size(px(BASE));
        let Some(m) = self.model.clone() else {
            let text = self.error.clone().unwrap_or_else(|| "Reading the review…".into());
            return root.child(div().m_auto().text_color(t.fg3).child(text)).into_any_element();
        };
        if !self.painted {
            log::info!("first render of the review");
            self.on_painted(window, cx);
        }
        let body = match self.tab {
            Tab::Review => self.review(&m, &t, cx).into_any_element(),
            Tab::Atlas => self.atlas_view(&t, window, cx),
        };
        root.child(self.top(&m, &t, cx))
            .child(body)
            .when(self.box_open, |r| r.child(self.the_box(&m, &t, cx)))
            .into_any_element()
    }
}

fn clone_file(f: &crate::review::FileM) -> crate::review::FileM {
    crate::review::FileM {
        path: f.path.clone(),
        adds: f.adds,
        dels: f.dels,
        hunks: f
            .hunks
            .iter()
            .map(|h| crate::review::HunkM {
                head: h.head.clone(),
                nodes: vec![],
                lines: h
                    .lines
                    .iter()
                    .map(|l| crate::review::Line {
                        kind: l.kind,
                        old: l.old,
                        new: l.new,
                        text: l.text.clone(),
                    })
                    .collect(),
            })
            .collect(),
    }
}

fn num(n: Option<u32>, bg: gpui::Hsla, color: gpui::Hsla) -> impl IntoElement {
    div()
        .w(px(46.))
        .flex_none()
        .pr(px(12.))
        .flex()
        .justify_end()
        .bg(bg)
        .text_color(color)
        .children(n.map(|n| n.to_string()))
}

fn badge(text: impl Into<SharedString>, fg: gpui::Hsla, bg: gpui::Hsla) -> impl IntoElement {
    div()
        .h(px(22.))
        .px(px(8.))
        .flex()
        .items_center()
        .rounded(px(11.))
        .bg(bg)
        .text_color(fg)
        .text_size(px(SM))
        .font_weight(FontWeight::MEDIUM)
        .child(text.into())
}

fn count(n: usize, t: &Theme) -> impl IntoElement {
    div()
        .min_w(px(20.))
        .px(px(4.))
        .rounded(px(10.))
        .bg(t.hover)
        .text_color(t.fg2)
        .text_size(px(XS))
        .flex()
        .justify_center()
        .child(fmt(n))
}

fn dot(color: gpui::Hsla) -> impl IntoElement {
    div().size(px(8.)).flex_none().rounded(px(4.)).bg(color)
}

fn kbd(text: &'static str, t: &Theme) -> impl IntoElement {
    div()
        .h(px(20.))
        .px(px(4.))
        .flex()
        .items_center()
        .rounded(px(4.))
        .border_1()
        .border_color(t.border)
        .bg(t.bg2)
        .text_color(t.fg2)
        .text_size(px(XS))
        .child(text)
}

fn section(text: &str, t: &Theme) -> impl IntoElement {
    div()
        .px(px(16.))
        .pb(px(4.))
        .text_size(px(SM))
        .font_weight(FontWeight::SEMIBOLD)
        .text_color(t.fg3)
        .child(text.to_string())
}

fn fmt(n: usize) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

//! Text a person can pick and copy, as a browser's: a drag or a shift-click picks words, a double-click a word, a triple-click a line,
//! Ctrl or ⌘+C copies them and Ctrl or ⌘+A picks the whole block; the words picked in the theme's selection colour (styles.css's
//! ::selection). A block is a group of rows (a file's lines, a card's, a section's paragraphs), so a pick runs across them; words picked
//! somewhere with a place (code, a tree, a doc) offer to go into the review session, as a quote from there (Mention.tsx). Written
//! for the app on GPUI's own text element; nothing here comes from Zed's editor.

use crate::theme::{self, MD, RADIUS, Theme, u};
use crate::types::Anchor;
use gpui::{
    App, Bounds, ClipboardItem, CursorStyle, DispatchPhase, Element, ElementId, GlobalElementId, Hitbox, HitboxBehavior,
    InspectorElementId, InteractiveElement, IntoElement, LayoutId, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent,
    ParentElement, Pixels, Point, SharedString, StatefulInteractiveElement, Styled, StyledText, Window, div, point, px,
};
use std::collections::{BTreeMap, HashMap};
use std::ops::Range;
use std::rc::Rc;

/// Where a pick is: a row of its block and a byte in it.
pub type At = (usize, usize);

/// The words picked now, the rows each block showed (so a pick can be read back), and where the pointer let go of one.
#[derive(Default)]
pub struct Selection {
    pub group: Option<SharedString>,
    pub a: At,
    pub b: At,
    dragging: bool,
    /// The row the press was on, which alone answers its release
    down: Option<(SharedString, usize)>,
    rows: HashMap<SharedString, BTreeMap<usize, (SharedString, Option<Anchor>)>>,
    /// Where the pop offering the words to the session shows, and its box once drawn
    pub pop: Option<Point<Pixels>>,
    pub pop_box: Option<Bounds<Pixels>>,
}

impl gpui::Global for Selection {}

impl Selection {
    /// The pick's ends in order.
    pub fn span(&self) -> (At, At) {
        if self.a <= self.b { (self.a, self.b) } else { (self.b, self.a) }
    }

    pub fn is_empty(&self) -> bool {
        self.group.is_none() || self.a == self.b
    }

    pub fn clear(&mut self) {
        self.group = None;
        self.dragging = false;
        self.pop = None;
    }

    /// The words picked, the rows joined by new lines.
    pub fn text(&self) -> Option<String> {
        if self.is_empty() {
            return None;
        }
        let rows = self.rows.get(self.group.as_ref()?)?;
        let ((r0, i0), (r1, i1)) = self.span();
        let mut out = vec![];
        for (r, (text, _)) in rows.range(r0..=r1) {
            let s = if *r == r0 { i0.min(text.len()) } else { 0 };
            let e = if *r == r1 { i1.min(text.len()) } else { text.len() };
            out.push(text.get(s..e.max(s)).unwrap_or("").to_string());
        }
        Some(out.join("\n"))
    }

    /// Where the words picked are: the first row's place, and in code the lines the pick covers; a pick ending at a line's very start
    /// doesn't take that line (Mention.tsx#placeOf). None for the app's own words.
    pub fn place(&self) -> Option<Anchor> {
        if self.is_empty() {
            return None;
        }
        let rows = self.rows.get(self.group.as_ref()?)?;
        let ((r0, _), (r1, i1)) = self.span();
        let last = if i1 == 0 && r1 > r0 { r1 - 1 } else { r1 };
        let ats: Vec<&Anchor> = rows.range(r0..=last).filter_map(|(_, (_, at))| at.as_ref()).collect();
        let mut at = (*ats.first()?).clone();
        let lines: Vec<u32> = ats.iter().filter_map(|a| a.lines).flat_map(|(x, y)| [x, y]).collect();
        if at.file.is_some()
            && let (Some(lo), Some(hi)) = (lines.iter().min(), lines.iter().max())
        {
            at.lines = Some((*lo, *hi));
        }
        Some(at)
    }

    /// Every row of the block picked: Ctrl or ⌘+A.
    pub fn select_all(&mut self) {
        let Some(rows) = self.group.as_ref().and_then(|g| self.rows.get(g)) else { return };
        if let (Some((r0, _)), Some((r1, (text, _)))) = (rows.first_key_value(), rows.last_key_value()) {
            self.a = (*r0, 0);
            self.b = (*r1, text.len());
            self.pop = None;
        }
    }
}

/// Copies the words picked to the clipboard; false when none are.
pub fn copy(cx: &mut App) -> bool {
    match cx.try_global::<Selection>().and_then(Selection::text) {
        Some(t) => {
            cx.write_to_clipboard(ClipboardItem::new_string(t));
            true
        }
        None => false,
    }
}

/// Picks the whole block the words picked are in; false when none are.
pub fn select_all(cx: &mut App) -> bool {
    let sel = cx.default_global::<Selection>();
    if sel.group.is_none() {
        return false;
    }
    sel.select_all();
    true
}

/// A press anywhere lets go of the words picked, unless it picks again or presses the pop: registered once a frame by the window's
/// root, before any text answers its press.
pub fn clear_on_press(window: &mut Window) {
    window.on_mouse_event(|e: &MouseDownEvent, phase, window, cx| {
        if phase == DispatchPhase::Capture && e.button == MouseButton::Left {
            let sel = cx.default_global::<Selection>();
            if sel.pop_box.is_some_and(|b| b.contains(&e.position)) {
                return;
            }
            if !e.modifiers.shift && (sel.group.is_some() || sel.pop.is_some()) {
                sel.clear();
                window.refresh();
            }
        }
    });
}

/// The word around a byte: letters, digits and `_`, else the one character there.
fn word_at(text: &str, ix: usize) -> Range<usize> {
    let ix = ix.min(text.len());
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let before = text[..ix].char_indices().rev().take_while(|(_, c)| is_word(*c)).last().map_or(ix, |(i, _)| i);
    let after = text[ix..].char_indices().find(|(_, c)| !is_word(*c)).map_or(text.len(), |(i, _)| ix + i);
    if before == after {
        let n = text[ix..].chars().next().map_or(0, char::len_utf8);
        ix..ix + n
    } else {
        before..after
    }
}

type OnLink = Rc<dyn Fn(usize, &mut Window, &mut App)>;
type OnHover = Rc<dyn Fn(Option<usize>, &mut Window, &mut App)>;

/// A row of text a person can pick from: a block's `group`, its place in it, what it says, where it is, and any words that act when
/// pressed (links) or tell when the pointer rests on them.
pub struct Selectable {
    group: SharedString,
    row: usize,
    text: StyledText,
    plain: SharedString,
    at: Option<Anchor>,
    links: Vec<Range<usize>>,
    on_link: Option<OnLink>,
    on_hover: Option<OnHover>,
    /// Its links act only with Ctrl or ⌘ held
    on_modifier: bool,
}

/// A row of a block: `plain` the text `text` styles.
pub fn selectable(group: impl Into<SharedString>, row: usize, plain: impl Into<SharedString>, text: StyledText) -> Selectable {
    Selectable {
        group: group.into(),
        row,
        text,
        plain: plain.into(),
        at: None,
        links: vec![],
        on_link: None,
        on_hover: None,
        on_modifier: false,
    }
}

impl Selectable {
    /// Where its words are, for the session: a doc and node, or a file and line.
    pub fn at(mut self, at: Option<Anchor>) -> Self {
        self.at = at;
        self
    }

    /// Words that act when pressed without a drag, each range by its index.
    pub fn links(mut self, ranges: Vec<Range<usize>>, f: impl Fn(usize, &mut Window, &mut App) + 'static) -> Self {
        self.links = ranges;
        self.on_link = Some(Rc::new(f));
        self
    }

    /// Words that act when pressed with Ctrl or ⌘ held, a pointing hand over them only then (a file's words, peeked at).
    pub fn links_with_modifier(mut self, ranges: Vec<Range<usize>>, f: impl Fn(usize, &mut Window, &mut App) + 'static) -> Self {
        self.links = ranges;
        self.on_link = Some(Rc::new(f));
        self.on_modifier = true;
        self
    }

    /// The byte under the pointer as it moves over the row.
    pub fn on_hover(mut self, f: impl Fn(Option<usize>, &mut Window, &mut App) + 'static) -> Self {
        self.on_hover = Some(Rc::new(f));
        self
    }
}

impl Element for Selectable {
    type RequestLayoutState = ();
    type PrepaintState = Hitbox;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        inspector_id: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, ()) {
        self.text.request_layout(None, inspector_id, window, cx)
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        state: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) -> Hitbox {
        self.text.prepaint(None, inspector_id, bounds, state, window, cx);
        window.insert_hitbox(bounds, HitboxBehavior::Normal)
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        state: &mut (),
        hitbox: &mut Hitbox,
        window: &mut Window,
        cx: &mut App,
    ) {
        let layout = self.text.layout().clone();
        let (group, row, len) = (self.group.clone(), self.row, self.plain.len());
        // Known to its block, so a pick can be read back and widened to all of it
        let picked = {
            let sel = cx.default_global::<Selection>();
            let rows = sel.rows.entry(group.clone()).or_default();
            if rows.get(&row).is_none_or(|x| x.0 != self.plain || x.1 != self.at) {
                rows.insert(row, (self.plain.clone(), self.at.clone()));
            }
            if sel.rows.len() > 4096 {
                let keep = sel.group.clone();
                sel.rows.retain(|g, _| Some(g) == keep.as_ref() || *g == group);
            }
            let ((r0, i0), (r1, i1)) = sel.span();
            (sel.group.as_ref() == Some(&group) && r0 <= row && row <= r1).then(|| {
                let s = if row == r0 { i0.min(len) } else { 0 };
                let e = if row == r1 { i1.min(len) } else { len };
                s..e
            })
        };
        // The words picked, under the text: a band each line they run over
        if let Some(r) = picked.filter(|r| r.start < r.end) {
            let t = theme::current(window, cx);
            let lh = layout.line_height();
            if let (Some(p0), Some(p1)) = (layout.position_for_index(r.start), layout.position_for_index(r.end)) {
                let band = |x0: Pixels, x1: Pixels, y: Pixels, window: &mut Window| {
                    if x1 > x0 {
                        window.paint_quad(gpui::fill(Bounds::from_corners(point(x0, y), point(x1, y + lh)), t.accent_soft2));
                    }
                };
                if p0.y == p1.y {
                    band(p0.x, p1.x, p0.y, window);
                } else {
                    band(p0.x, bounds.right(), p0.y, window);
                    let mut y = p0.y + lh;
                    while y < p1.y {
                        band(bounds.left(), bounds.right(), y, window);
                        y += lh;
                    }
                    band(bounds.left(), p1.x, p1.y, window);
                }
            }
        }
        self.text.paint(None, inspector_id, bounds, state, &mut (), window, cx);

        let on_link = self.on_link.clone();
        let links = Rc::new(std::mem::take(&mut self.links));
        let over_link = {
            let links = links.clone();
            move |ix: usize| links.iter().position(|r| r.contains(&ix))
        };
        if hitbox.is_hovered(window) {
            let pointer = window.mouse_position();
            let held = !self.on_modifier || window.modifiers().control || window.modifiers().platform;
            let style = match layout.index_for_position(pointer) {
                Ok(ix) if held && on_link.is_some() && over_link(ix).is_some() => CursorStyle::PointingHand,
                _ => CursorStyle::IBeam,
            };
            window.set_cursor_style(style, hitbox);
        }
        let index = {
            let layout = layout.clone();
            move |p: Point<Pixels>| match layout.index_for_position(p) {
                Ok(i) | Err(i) => i.min(len),
            }
        };
        // A press picks from here: a word on a double press, the row on a triple one, up to here with shift
        {
            let (hitbox, group, index, plain) = (hitbox.clone(), group.clone(), index.clone(), self.plain.clone());
            window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
                if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !hitbox.is_hovered(window) {
                    return;
                }
                let ix = index(e.position);
                let sel = cx.default_global::<Selection>();
                sel.pop = None;
                if e.modifiers.shift && sel.group.as_ref() == Some(&group) {
                    sel.b = (row, ix);
                } else {
                    sel.group = Some(group.clone());
                    (sel.a, sel.b) = match e.click_count {
                        2 => {
                            let w = word_at(&plain, ix);
                            ((row, w.start), (row, w.end))
                        }
                        n if n >= 3 => ((row, 0), (row, plain.len())),
                        _ => ((row, ix), (row, ix)),
                    };
                }
                sel.dragging = true;
                sel.down = Some((group.clone(), row));
                window.refresh();
            });
        }
        // A drag widens it to the row under the pointer
        {
            let (group, index, on_hover, hitbox, layout) =
                (group.clone(), index.clone(), self.on_hover.clone(), hitbox.clone(), layout.clone());
            window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| {
                if phase != DispatchPhase::Bubble {
                    return;
                }
                if let Some(f) = &on_hover
                    && hitbox.is_hovered(window)
                {
                    f(layout.index_for_position(e.position).ok(), window, cx);
                }
                let sel = cx.default_global::<Selection>();
                if !sel.dragging || sel.group.as_ref() != Some(&group) || !e.dragging() {
                    return;
                }
                if bounds.top() <= e.position.y && e.position.y < bounds.bottom() {
                    let at = (row, index(e.position));
                    if sel.b != at {
                        sel.b = at;
                        window.refresh();
                    }
                }
            });
        }
        // Let go: a press that picked nothing acts on its link; words picked offer to go into the session
        {
            let group = group.clone();
            window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| {
                if phase != DispatchPhase::Bubble || e.button != MouseButton::Left {
                    return;
                }
                let sel = cx.default_global::<Selection>();
                if sel.down.as_ref() != Some(&(group.clone(), row)) {
                    return;
                }
                sel.down = None;
                sel.dragging = false;
                if sel.a == sel.b {
                    sel.group = None;
                    let ix = index(e.position);
                    if let (Some(f), Some(i)) = (&on_link, over_link(ix)) {
                        f(i, window, cx);
                    }
                } else {
                    sel.pop = sel.place().map(|_| e.position);
                }
                window.refresh();
            });
        }
    }
}

/// The pop that offers the words picked to the session, beside where the pointer let go (Mention.tsx's .mpop).
pub fn pop(t: &Theme, window: &Window, cx: &mut App, add: impl Fn(Anchor, &mut Window, &mut App) + 'static) -> Option<impl IntoElement> {
    let sel = cx.try_global::<Selection>()?;
    let p = sel.pop?;
    let mut at = sel.place()?;
    at.quote = sel.text().map(|q| q.trim().chars().take(20_000).collect());
    let vw = window.viewport_size();
    let (x, y) = (p.x.min(vw.width - u(170.)), if p.y + u(40.) > vw.height { p.y - u(40.) } else { p.y + u(6.) });
    let t = *t;
    Some(
        div()
            .absolute()
            .left(x)
            .top(y)
            .child(
                div()
                    .id("mention-pop")
                    .flex()
                    .items_center()
                    .gap(u(6.))
                    .px(u(10.))
                    .h(u(30.))
                    .rounded(u(RADIUS))
                    .border_1()
                    .border_color(t.border)
                    .bg(t.surface)
                    .shadow(vec![gpui::BoxShadow {
                        color: t.shadow2,
                        offset: point(px(0.), u(4.)),
                        blur_radius: u(12.),
                        spread_radius: px(0.),
                        inset: false,
                    }])
                    .text_size(u(MD))
                    .text_color(t.fg)
                    .cursor_pointer()
                    .hover(move |s| s.bg(t.hover))
                    .child(crate::ui::icon("sparkles", 14., t.purple))
                    .child("Add to session")
                    .on_click(move |_, window, cx| {
                        add(at.clone(), window, cx);
                        cx.default_global::<Selection>().clear();
                        window.refresh();
                    }),
            )
            .on_children_prepainted(|b, _, cx| {
                cx.default_global::<Selection>().pop_box = b.first().copied();
            }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(rows: &[(&str, Option<u32>)]) -> Selection {
        let mut sel = Selection::default();
        let g: SharedString = "file:src/a.ts".into();
        for (i, (text, line)) in rows.iter().enumerate() {
            let at = line.map(|l| Anchor {
                file: Some("src/a.ts".into()),
                lines: Some((l, l)),
                ..Default::default()
            });
            sel.rows.entry(g.clone()).or_default().insert(i, ((*text).into(), at));
        }
        sel.group = Some(g);
        sel
    }

    #[test]
    fn reads_the_words_picked_across_rows_in_order() {
        let mut sel = block(&[("let a = 1;", Some(1)), ("let b = 2;", Some(2)), ("let c = 3;", Some(3))]);
        // Picked backwards, from the third row's "c" to the first row's "a"
        (sel.a, sel.b) = ((2, 5), (0, 4));
        assert_eq!(sel.text().as_deref(), Some("a = 1;\nlet b = 2;\nlet c"));
        assert_eq!(
            sel.place(),
            Some(Anchor {
                file: Some("src/a.ts".into()),
                lines: Some((1, 3)),
                ..Default::default()
            })
        );
    }

    #[test]
    fn a_pick_ending_at_a_lines_start_doesnt_take_it_and_nothing_picked_is_no_place() {
        let mut sel = block(&[("one", Some(10)), ("two", Some(11))]);
        (sel.a, sel.b) = ((0, 0), (1, 0));
        assert_eq!(sel.place().and_then(|a| a.lines), Some((10, 10)));
        (sel.a, sel.b) = ((1, 2), (1, 2));
        assert!(sel.is_empty() && sel.text().is_none() && sel.place().is_none());
        // The app's own words have no place, so no pop
        let mut words = block(&[("Settings", None)]);
        (words.a, words.b) = ((0, 0), (0, 8));
        assert_eq!(words.text().as_deref(), Some("Settings"));
        assert!(words.place().is_none());
    }

    #[test]
    fn a_double_press_picks_a_word_and_ctrl_a_the_whole_block() {
        assert_eq!(word_at("fn send_all(x)", 5), 3..11);
        assert_eq!(word_at("a + b", 2), 2..3);
        assert_eq!(word_at("héllo wörld", 8), 7..13);
        let mut sel = block(&[("one", None), ("two", None), ("three", None)]);
        sel.select_all();
        assert_eq!(sel.text().as_deref(), Some("one\ntwo\nthree"));
    }

    /// Rows of a file's lines, as Files draws them, and the press handler the window's root registers.
    struct Rows;

    impl gpui::Render for Rows {
        fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
            let line = |i: usize, s: &'static str| {
                let at = Anchor {
                    file: Some("src/a.ts".into()),
                    lines: Some((i as u32 + 1, i as u32 + 1)),
                    ..Default::default()
                };
                div().h(px(20.)).child(selectable("file:src/a.ts", i, s, StyledText::new(s)).at(Some(at)))
            };
            div()
                .size_full()
                .flex()
                .flex_col()
                .child(line(0, "let first = 1;"))
                .child(line(1, "let second = 2;"))
                .child(line(2, "let third = 3;"))
                .child(gpui::canvas(|_, _, _| (), |_, _, window, _| clear_on_press(window)).absolute().size_0())
        }
    }

    #[test]
    fn a_drag_picks_words_across_rows_and_a_press_elsewhere_lets_go() {
        use gpui::{Modifiers, MouseButton};
        let mut app = crate::harness::app();
        let (_, cx) = app.add_window_view(|_, _| Rows);
        cx.run_until_parked();
        // From the first row's start to the middle of the second
        cx.simulate_mouse_down(point(px(1.), px(10.)), MouseButton::Left, Modifiers::none());
        cx.simulate_mouse_move(point(px(40.), px(30.)), MouseButton::Left, Modifiers::none());
        cx.simulate_mouse_up(point(px(40.), px(30.)), MouseButton::Left, Modifiers::none());
        let (text, place, pop) = cx.update(|_, cx| {
            let s = cx.global::<Selection>();
            (s.text(), s.place(), s.pop)
        });
        let text = text.expect("words picked");
        assert!(text.starts_with("let first = 1;\nlet"), "{text:?}");
        assert_eq!(place.and_then(|a| a.lines), Some((1, 2)));
        // Words with a place offer to go into the session
        assert!(pop.is_some());
        // Ctrl or ⌘+C copies them
        cx.update(|_, cx| assert!(copy(cx)));
        assert_eq!(cx.read_from_clipboard().and_then(|c| c.text()), Some(text));
        // Shift and a press on the third row widens the pick to there; Ctrl or ⌘+A picks the whole block
        cx.simulate_mouse_down(point(px(1.), px(50.)), MouseButton::Left, Modifiers::shift());
        cx.simulate_mouse_up(point(px(1.), px(50.)), MouseButton::Left, Modifiers::shift());
        cx.update(|_, cx| {
            assert!(select_all(cx));
            assert_eq!(cx.global::<Selection>().text().as_deref(), Some("let first = 1;\nlet second = 2;\nlet third = 3;"));
        });
        // A press anywhere else lets go
        cx.simulate_mouse_down(point(px(600.), px(400.)), MouseButton::Left, Modifiers::none());
        cx.simulate_mouse_up(point(px(600.), px(400.)), MouseButton::Left, Modifiers::none());
        cx.update(|_, cx| assert!(cx.global::<Selection>().is_empty()));
    }
}

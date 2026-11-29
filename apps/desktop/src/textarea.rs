//! A multi-line text field, the one-line field's sibling (input.rs, after GPUI's input example, Apache-2.0): its lines wrap to its
//! width and it grows with them; the platform's input method, selection by mouse and keys, the clipboard, ↑ and ↓ between its rows. It
//! takes the one-line field's keys (its context is `TextInput` too, so the app's letters stay quiet while you write), and tells what's
//! typed (`Changed`), Escape (`Cancel`) and, when it submits, Enter (`Submit`), Shift+Enter breaking the line; else Enter breaks it.

use crate::input::{
    Backspace, Copy, Cut, Delete, Down, End, Enter, Escape, Home, Left, Paste, Right, SelectAll, SelectLeft, SelectRight,
    ShowCharacterPalette, Up,
};
use crate::theme;
use gpui::{
    App, Bounds, ClipboardItem, Context, CursorStyle, ElementId, ElementInputHandler, Entity, EntityInputHandler, EventEmitter,
    FocusHandle, Focusable, Font, GlobalElementId, Hsla, KeyBinding, LayoutId, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent,
    PaintQuad, Pixels, Point, SharedString, Style, TextRun, UTF16Selection, Window, WrappedLine, actions, div, fill, point, prelude::*, px,
    relative, size,
};
use std::ops::Range;
use unicode_segmentation::*;

#[derive(Clone, Debug, PartialEq)]
pub enum AreaEvent {
    Changed,
    Submit,
    Cancel,
}

impl EventEmitter<AreaEvent> for TextArea {}

actions!(text_area, [Newline]);

pub fn bind_keys(cx: &mut App) {
    cx.bind_keys([KeyBinding::new("shift-enter", Newline, Some("TextArea"))]);
}

pub struct TextArea {
    focus_handle: FocusHandle,
    content: SharedString,
    placeholder: SharedString,
    selected_range: Range<usize>,
    selection_reversed: bool,
    marked_range: Option<Range<usize>>,
    /// Enter submits, Shift+Enter breaks the line; else Enter breaks it
    submit: bool,
    mono: bool,
    /// Its lines as painted last: each logical line's start and its wrapped layout, and where they were drawn
    shaped: Vec<(usize, WrappedLine)>,
    line_height: Pixels,
    last_bounds: Option<Bounds<Pixels>>,
    is_selecting: bool,
}

impl TextArea {
    pub fn new(placeholder: impl Into<SharedString>, submit: bool, cx: &mut Context<Self>) -> Self {
        TextArea {
            focus_handle: cx.focus_handle(),
            content: "".into(),
            placeholder: placeholder.into(),
            selected_range: 0..0,
            selection_reversed: false,
            marked_range: None,
            submit,
            mono: false,
            shaped: vec![],
            line_height: px(20.),
            last_bounds: None,
            is_selecting: false,
        }
    }

    pub fn mono(mut self) -> Self {
        self.mono = true;
        self
    }

    pub fn text(&self) -> &str {
        &self.content
    }

    pub fn set_text(&mut self, text: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.content = text.into();
        self.selected_range = self.content.len()..self.content.len();
        self.marked_range = None;
        cx.emit(AreaEvent::Changed);
        cx.notify();
    }

    pub fn set_placeholder(&mut self, p: impl Into<SharedString>) {
        self.placeholder = p.into();
    }

    pub fn is_focused(&self, window: &Window) -> bool {
        self.focus_handle.is_focused(window)
    }

    fn newline(&mut self, _: &Newline, window: &mut Window, cx: &mut Context<Self>) {
        self.replace_text_in_range(None, "\n", window, cx);
    }

    fn enter(&mut self, _: &Enter, window: &mut Window, cx: &mut Context<Self>) {
        if self.submit {
            cx.emit(AreaEvent::Submit);
        } else {
            self.replace_text_in_range(None, "\n", window, cx);
        }
    }

    fn escape(&mut self, _: &Escape, _: &mut Window, cx: &mut Context<Self>) {
        cx.emit(AreaEvent::Cancel);
    }

    fn left(&mut self, _: &Left, window: &mut Window, cx: &mut Context<Self>) {
        if self.selected_range.is_empty() {
            self.move_to(self.previous_boundary(self.cursor_offset()), window, cx);
        } else {
            self.move_to(self.selected_range.start, window, cx)
        }
    }

    fn right(&mut self, _: &Right, window: &mut Window, cx: &mut Context<Self>) {
        if self.selected_range.is_empty() {
            self.move_to(self.next_boundary(self.selected_range.end), window, cx);
        } else {
            self.move_to(self.selected_range.end, window, cx)
        }
    }

    fn up(&mut self, _: &Up, window: &mut Window, cx: &mut Context<Self>) {
        let to = self.vertical(self.cursor_offset(), -1);
        self.move_to(to, window, cx);
    }

    fn down(&mut self, _: &Down, window: &mut Window, cx: &mut Context<Self>) {
        let to = self.vertical(self.cursor_offset(), 1);
        self.move_to(to, window, cx);
    }

    fn select_left(&mut self, _: &SelectLeft, window: &mut Window, cx: &mut Context<Self>) {
        self.select_to(self.previous_boundary(self.cursor_offset()), window, cx);
    }

    fn select_right(&mut self, _: &SelectRight, window: &mut Window, cx: &mut Context<Self>) {
        self.select_to(self.next_boundary(self.cursor_offset()), window, cx);
    }

    fn select_all(&mut self, _: &SelectAll, window: &mut Window, cx: &mut Context<Self>) {
        self.move_to(0, window, cx);
        self.select_to(self.content.len(), window, cx)
    }

    /// Home and End go to the start and the end of the line the caret is on.
    fn home(&mut self, _: &Home, window: &mut Window, cx: &mut Context<Self>) {
        let at = self.cursor_offset();
        let start = self.content[..at].rfind('\n').map_or(0, |i| i + 1);
        self.move_to(start, window, cx);
    }

    fn end(&mut self, _: &End, window: &mut Window, cx: &mut Context<Self>) {
        let at = self.cursor_offset();
        let end = self.content[at..].find('\n').map_or(self.content.len(), |i| at + i);
        self.move_to(end, window, cx);
    }

    fn backspace(&mut self, _: &Backspace, window: &mut Window, cx: &mut Context<Self>) {
        if self.selected_range.is_empty() {
            let prev = self.previous_boundary(self.cursor_offset());
            if self.cursor_offset() == prev {
                return;
            }
            self.select_to(prev, window, cx)
        }
        self.replace_text_in_range(None, "", window, cx)
    }

    fn delete(&mut self, _: &Delete, window: &mut Window, cx: &mut Context<Self>) {
        if self.selected_range.is_empty() {
            let next = self.next_boundary(self.cursor_offset());
            if self.cursor_offset() == next {
                return;
            }
            self.select_to(next, window, cx)
        }
        self.replace_text_in_range(None, "", window, cx)
    }

    fn on_mouse_down(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        self.is_selecting = true;
        window.focus(&self.focus_handle, cx);
        let at = self.index_for_point(event.position);
        if event.modifiers.shift {
            self.select_to(at, window, cx);
        } else {
            self.move_to(at, window, cx)
        }
    }

    fn on_mouse_up(&mut self, _: &MouseUpEvent, _: &mut Window, _: &mut Context<Self>) {
        self.is_selecting = false;
    }

    fn on_mouse_move(&mut self, event: &MouseMoveEvent, window: &mut Window, cx: &mut Context<Self>) {
        if self.is_selecting {
            self.select_to(self.index_for_point(event.position), window, cx);
        }
    }

    fn show_character_palette(&mut self, _: &ShowCharacterPalette, window: &mut Window, _: &mut Context<Self>) {
        window.show_character_palette();
    }

    fn paste(&mut self, _: &Paste, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) {
            self.replace_text_in_range(None, &text.replace("\r\n", "\n"), window, cx);
        }
    }

    fn copy(&mut self, _: &Copy, _: &mut Window, cx: &mut Context<Self>) {
        if !self.selected_range.is_empty() {
            cx.write_to_clipboard(ClipboardItem::new_string(self.content[self.selected_range.clone()].to_string()));
        }
    }

    fn cut(&mut self, _: &Cut, window: &mut Window, cx: &mut Context<Self>) {
        if !self.selected_range.is_empty() {
            cx.write_to_clipboard(ClipboardItem::new_string(self.content[self.selected_range.clone()].to_string()));
            self.replace_text_in_range(None, "", window, cx)
        }
    }

    fn move_to(&mut self, offset: usize, window: &Window, cx: &mut Context<Self>) {
        self.selected_range = offset..offset;
        self.selection_reversed = false;
        window.notify_text_selection_changed(&self.focus_handle);
        cx.notify()
    }

    fn cursor_offset(&self) -> usize {
        if self.selection_reversed {
            self.selected_range.start
        } else {
            self.selected_range.end
        }
    }

    fn select_to(&mut self, offset: usize, window: &Window, cx: &mut Context<Self>) {
        if self.selection_reversed {
            self.selected_range.start = offset
        } else {
            self.selected_range.end = offset
        };
        if self.selected_range.end < self.selected_range.start {
            self.selection_reversed = !self.selection_reversed;
            self.selected_range = self.selected_range.end..self.selected_range.start;
        }
        window.notify_text_selection_changed(&self.focus_handle);
        cx.notify()
    }

    fn position_of(&self, index: usize) -> Point<Pixels> {
        position_in(&self.shaped, self.line_height, index)
    }

    fn index_at(&self, p: Point<Pixels>) -> usize {
        index_in(&self.shaped, self.line_height, p, self.content.len())
    }

    fn index_for_point(&self, position: Point<Pixels>) -> usize {
        match self.last_bounds {
            Some(b) => self.index_at(position - b.origin),
            None => self.content.len(),
        }
    }

    /// The index a row up or down, at the same x.
    fn vertical(&self, index: usize, by: i32) -> usize {
        if self.shaped.is_empty() {
            return index;
        }
        let p = self.position_of(index);
        let y = p.y + self.line_height * (by as f32) + self.line_height / 2.;
        if y < px(0.) {
            return 0;
        }
        let total: f32 = self.shaped.iter().map(|(_, l)| (l.wrap_boundaries().len() + 1) as f32).sum();
        if y >= self.line_height * total {
            return self.content.len();
        }
        self.index_at(point(p.x, y))
    }

    fn offset_from_utf16(&self, offset: usize) -> usize {
        let (mut utf8, mut utf16) = (0, 0);
        for ch in self.content.chars() {
            if utf16 >= offset {
                break;
            }
            utf16 += ch.len_utf16();
            utf8 += ch.len_utf8();
        }
        utf8
    }

    fn offset_to_utf16(&self, offset: usize) -> usize {
        let (mut utf16, mut utf8) = (0, 0);
        for ch in self.content.chars() {
            if utf8 >= offset {
                break;
            }
            utf8 += ch.len_utf8();
            utf16 += ch.len_utf16();
        }
        utf16
    }

    fn range_to_utf16(&self, range: &Range<usize>) -> Range<usize> {
        self.offset_to_utf16(range.start)..self.offset_to_utf16(range.end)
    }

    fn range_from_utf16(&self, range_utf16: &Range<usize>) -> Range<usize> {
        self.offset_from_utf16(range_utf16.start)..self.offset_from_utf16(range_utf16.end)
    }

    fn previous_boundary(&self, offset: usize) -> usize {
        self.content
            .grapheme_indices(true)
            .rev()
            .find_map(|(idx, _)| (idx < offset).then_some(idx))
            .unwrap_or(0)
    }

    fn next_boundary(&self, offset: usize) -> usize {
        self.content
            .grapheme_indices(true)
            .find_map(|(idx, _)| (idx > offset).then_some(idx))
            .unwrap_or(self.content.len())
    }
}

/// Where an index is drawn among shaped lines, from their top left: its row's top.
fn position_in(shaped: &[(usize, WrappedLine)], lh: Pixels, index: usize) -> Point<Pixels> {
    let mut y = px(0.);
    for (start, line) in shaped {
        let end = start + line.len();
        if index >= *start && index <= end {
            let p = line.position_for_index(index - start, lh).unwrap_or_default();
            return point(p.x, y + p.y);
        }
        y += lh * (line.wrap_boundaries().len() + 1) as f32;
    }
    point(px(0.), y)
}

/// The index nearest a point among shaped lines, from their top left.
fn index_in(shaped: &[(usize, WrappedLine)], lh: Pixels, p: Point<Pixels>, len: usize) -> usize {
    let mut y = px(0.);
    for (i, (start, line)) in shaped.iter().enumerate() {
        let h = lh * (line.wrap_boundaries().len() + 1) as f32;
        if p.y < y + h || i == shaped.len() - 1 {
            let local = point(p.x.max(px(0.)), (p.y - y).clamp(px(0.), h - px(1.)));
            let ix = match line.closest_index_for_position(local, lh) {
                Ok(ix) | Err(ix) => ix,
            };
            return (start + ix.min(line.len())).min(len);
        }
        y += h;
    }
    len
}

impl EntityInputHandler for TextArea {
    fn text_for_range(
        &mut self,
        range_utf16: Range<usize>,
        actual_range: &mut Option<Range<usize>>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<String> {
        let range = self.range_from_utf16(&range_utf16);
        actual_range.replace(self.range_to_utf16(&range));
        Some(self.content[range].to_string())
    }

    fn selected_text_range(&mut self, _: bool, _: &mut Window, _: &mut Context<Self>) -> Option<UTF16Selection> {
        Some(UTF16Selection {
            range: self.range_to_utf16(&self.selected_range),
            reversed: self.selection_reversed,
        })
    }

    fn set_selected_text_range(&mut self, range_utf16: Range<usize>, window: &mut Window, cx: &mut Context<Self>) {
        self.selected_range = self.range_from_utf16(&range_utf16);
        self.selection_reversed = false;
        window.notify_text_selection_changed(&self.focus_handle);
        cx.notify();
    }

    fn text_length_utf16(&mut self, _: &mut Window, _: &mut Context<Self>) -> Option<usize> {
        Some(self.content.encode_utf16().count())
    }

    fn marked_text_range(&self, _: &mut Window, _: &mut Context<Self>) -> Option<Range<usize>> {
        self.marked_range.as_ref().map(|range| self.range_to_utf16(range))
    }

    fn unmark_text(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.marked_range = None;
        window.notify_text_input_changed(&self.focus_handle);
        cx.notify();
    }

    fn replace_text_in_range(&mut self, range_utf16: Option<Range<usize>>, new_text: &str, window: &mut Window, cx: &mut Context<Self>) {
        let range = range_utf16
            .as_ref()
            .map(|r| self.range_from_utf16(r))
            .or(self.marked_range.clone())
            .unwrap_or(self.selected_range.clone());
        self.content = (self.content[0..range.start].to_owned() + new_text + &self.content[range.end..]).into();
        self.selected_range = range.start + new_text.len()..range.start + new_text.len();
        self.selection_reversed = false;
        self.marked_range.take();
        window.notify_text_input_changed(&self.focus_handle);
        cx.emit(AreaEvent::Changed);
        cx.notify();
    }

    fn replace_and_mark_text_in_range(
        &mut self,
        range_utf16: Option<Range<usize>>,
        new_text: &str,
        new_selected_range_utf16: Option<Range<usize>>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let range = range_utf16
            .as_ref()
            .map(|r| self.range_from_utf16(r))
            .or(self.marked_range.clone())
            .unwrap_or(self.selected_range.clone());
        self.content = (self.content[0..range.start].to_owned() + new_text + &self.content[range.end..]).into();
        self.marked_range = (!new_text.is_empty()).then(|| range.start..range.start + new_text.len());
        let start16 = self.offset_to_utf16(range.start);
        let len16 = new_text.encode_utf16().count();
        self.selected_range = new_selected_range_utf16
            .map(|s| self.range_from_utf16(&(start16 + s.start.min(len16)..start16 + s.end.min(len16))))
            .unwrap_or_else(|| range.start + new_text.len()..range.start + new_text.len());
        self.selection_reversed = false;
        window.notify_text_input_changed(&self.focus_handle);
        cx.notify();
    }

    fn bounds_for_range(
        &mut self,
        range_utf16: Range<usize>,
        bounds: Bounds<Pixels>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<Bounds<Pixels>> {
        let range = self.range_from_utf16(&range_utf16);
        let (a, b) = (self.position_of(range.start), self.position_of(range.end));
        Some(Bounds::from_corners(
            bounds.origin + a,
            bounds.origin + point(b.x.max(a.x), b.y + self.line_height),
        ))
    }

    fn character_index_for_point(&mut self, p: Point<Pixels>, _: &mut Window, _: &mut Context<Self>) -> Option<usize> {
        let b = self.last_bounds?;
        Some(self.offset_to_utf16(self.index_at(p - b.origin)))
    }
}

/// The field's text, drawn wrapped to its width.
struct AreaElement {
    area: Entity<TextArea>,
}

struct Prepainted {
    lines: Vec<(usize, WrappedLine)>,
    cursor: Option<PaintQuad>,
    selection: Vec<PaintQuad>,
}

/// Each logical line shaped at a width, with its runs: the placeholder in the quiet colour when it's empty.
fn shape(window: &mut Window, text: &str, font: &Font, font_size: Pixels, color: Hsla, width: Option<Pixels>) -> Vec<(usize, WrappedLine)> {
    let mut out = vec![];
    let mut start = 0;
    for line in text.split('\n') {
        let run = TextRun {
            len: line.len(),
            font: font.clone(),
            color,
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let shaped = window
            .text_system()
            .shape_text(SharedString::from(line.to_string()), font_size, &[run], width, None)
            .ok()
            .and_then(|mut v| (!v.is_empty()).then(|| v.remove(0)))
            .unwrap_or_default();
        out.push((start, shaped));
        start += line.len() + 1;
    }
    out
}

impl Element for AreaElement {
    type RequestLayoutState = ();
    type PrepaintState = Prepainted;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&gpui::InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let a = self.area.read(cx);
        let text = if a.content.is_empty() {
            a.placeholder.to_string()
        } else {
            a.content.to_string()
        };
        let style = window.text_style();
        let (font, font_size, lh) = (style.font(), style.font_size.to_pixels(window.rem_size()), window.line_height());
        let color = style.color;
        let mut s = Style::default();
        s.size.width = relative(1.).into();
        let id = window.request_measured_layout(s, move |known, available, window, _| {
            let width = known.width.or(match available.width {
                gpui::AvailableSpace::Definite(w) => Some(w),
                _ => None,
            });
            let lines = shape(window, &text, &font, font_size, color, width);
            let rows: usize = lines.iter().map(|(_, l)| l.wrap_boundaries().len() + 1).sum();
            size(width.unwrap_or(px(0.)), lh * rows.max(1) as f32)
        });
        (id, ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&gpui::InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Self::PrepaintState {
        let t = theme::current(window, cx);
        let style = window.text_style();
        let (font, font_size, lh) = (style.font(), style.font_size.to_pixels(window.rem_size()), window.line_height());
        let a = self.area.read(cx);
        let empty = a.content.is_empty();
        let text = if empty { a.placeholder.to_string() } else { a.content.to_string() };
        let lines = shape(
            window,
            &text,
            &font,
            font_size,
            if empty { t.fg3 } else { style.color },
            Some(bounds.size.width),
        );
        // The caret and the selection, from the lines just shaped
        let at = |i: usize| if empty { point(px(0.), px(0.)) } else { position_in(&lines, lh, i) };
        let range = a.selected_range.clone();
        let (mut cursor, mut selection) = (None, vec![]);
        if range.is_empty() {
            let p = at(a.cursor_offset());
            cursor = Some(fill(Bounds::new(bounds.origin + p, size(px(2.), lh)), t.accent_fill));
        } else {
            let (s, e) = (at(range.start), at(range.end));
            let right = bounds.size.width;
            if s.y == e.y {
                selection.push(fill(
                    Bounds::from_corners(bounds.origin + s, bounds.origin + point(e.x, e.y + lh)),
                    t.accent_soft2,
                ));
            } else {
                selection.push(fill(
                    Bounds::from_corners(bounds.origin + s, bounds.origin + point(right, s.y + lh)),
                    t.accent_soft2,
                ));
                if e.y > s.y + lh {
                    selection.push(fill(
                        Bounds::from_corners(bounds.origin + point(px(0.), s.y + lh), bounds.origin + point(right, e.y)),
                        t.accent_soft2,
                    ));
                }
                selection.push(fill(
                    Bounds::from_corners(bounds.origin + point(px(0.), e.y), bounds.origin + point(e.x, e.y + lh)),
                    t.accent_soft2,
                ));
            }
        }
        Prepainted { lines, cursor, selection }
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&gpui::InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut Self::RequestLayoutState,
        pre: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        let focus = self.area.read(cx).focus_handle.clone();
        window.handle_input(&focus, ElementInputHandler::new(bounds, self.area.clone()), cx);
        for q in pre.selection.drain(..) {
            window.paint_quad(q);
        }
        let lh = window.line_height();
        let mut y = bounds.origin.y;
        for (_, line) in &pre.lines {
            let _ = line.paint(point(bounds.origin.x, y), lh, gpui::TextAlign::Left, Some(bounds), window, cx);
            y += lh * (line.wrap_boundaries().len() + 1) as f32;
        }
        if focus.is_focused(window)
            && let Some(c) = pre.cursor.take()
        {
            window.paint_quad(c);
        }
        let lines = std::mem::take(&mut pre.lines);
        let empty = self.area.read(cx).content.is_empty();
        self.area.update(cx, |a, _| {
            a.shaped = if empty { vec![(0, WrappedLine::default())] } else { lines };
            a.line_height = lh;
            a.last_bounds = Some(bounds);
        });
    }
}

impl Render for TextArea {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_1()
            .min_w_0()
            .key_context("TextInput TextArea")
            .track_focus(&self.focus_handle(cx))
            .cursor(CursorStyle::IBeam)
            .on_action(cx.listener(Self::backspace))
            .on_action(cx.listener(Self::delete))
            .on_action(cx.listener(Self::left))
            .on_action(cx.listener(Self::right))
            .on_action(cx.listener(Self::up))
            .on_action(cx.listener(Self::down))
            .on_action(cx.listener(Self::select_left))
            .on_action(cx.listener(Self::select_right))
            .on_action(cx.listener(Self::select_all))
            .on_action(cx.listener(Self::home))
            .on_action(cx.listener(Self::end))
            .on_action(cx.listener(Self::show_character_palette))
            .on_action(cx.listener(Self::paste))
            .on_action(cx.listener(Self::cut))
            .on_action(cx.listener(Self::copy))
            .on_action(cx.listener(Self::enter))
            .on_action(cx.listener(Self::newline))
            .on_action(cx.listener(Self::escape))
            .on_mouse_down(MouseButton::Left, cx.listener(Self::on_mouse_down))
            .on_mouse_up(MouseButton::Left, cx.listener(Self::on_mouse_up))
            .on_mouse_up_out(MouseButton::Left, cx.listener(Self::on_mouse_up))
            .on_mouse_move(cx.listener(Self::on_mouse_move))
            .when(self.mono, |d| d.font_family(theme::MONO))
            .child(div().w_full().child(AreaElement { area: cx.entity() }))
    }
}

impl Focusable for TextArea {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus_handle.clone()
    }
}

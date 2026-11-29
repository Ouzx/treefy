//! The app's controls, in the web app's look and motion (styles.css's .btn, .iconbtn, .badge, kbd, .seg, .ck, menus, dialogs, toasts):
//! each control eases its fill on hover and gives a pixel under a press, springing back, on GPUI's springs, which hold still when the
//! system asks for less motion. Every size goes through `theme::u`, so the app's size setting scales it.

use crate::assets;
use crate::theme::{self, BASE, GLIDE, MD, RADIUS_L, RADIUS_S, RADIUS_XS, SM, SNAP, SPRING, Theme, XS, u};
use gpui::{
    AnimationExt, AnimationPhase, AnyElement, AnyView, App, BoxShadow, ClickEvent, Div, ElementId, FontWeight, Hsla, InteractiveElement,
    IntoElement, MouseButton, ParentElement, Render, RenderOnce, SharedString, SpringAnimation, Stateful, StatefulInteractiveElement,
    Styled, Window, div, img, point, prelude::FluentBuilder, px, relative, svg,
};
use std::rc::Rc;

type OnClick = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// A UI icon (apps/local/app/ui/icons.tsx), in one colour.
pub fn icon(name: &str, size: f32, color: Hsla) -> impl IntoElement {
    svg().path(assets::icon(name)).size(u(size)).flex_none().text_color(color)
}

/// A path's file or folder icon from Charmed Icons, in the theme's palette.
pub fn file_icon(path: &str, folder: bool, open: bool, size: f32, t: &Theme) -> impl IntoElement {
    img(assets::file_icon(path, folder, open, t.dark)).size(u(size)).flex_none()
}

/// The hover and press a control remembers between frames.
#[derive(Default)]
struct Touch {
    hover: bool,
    press: bool,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    /// A bordered button on the surface (.btn)
    Plain,
    /// Ink on the page's colour (.btn.primary)
    Primary,
    /// No border until hovered (.btn.ghost)
    Ghost,
    /// A square with an icon (.iconbtn)
    Icon,
    /// A row of a list or menu: darkens on hover and press, no dip
    Row,
    /// Danger, in the red fill
    Danger,
}

/// A control: a button, an icon button, a menu row. It eases its fill between rest, hover and press, dips a pixel while pressed, and
/// acts on a click; `on` keeps it lit (a picked row, an open menu's trigger).
#[derive(IntoElement)]
pub struct Btn {
    id: ElementId,
    kind: Kind,
    small: bool,
    on: bool,
    disabled: bool,
    tip: Option<SharedString>,
    click: Option<OnClick>,
    children: Vec<AnyElement>,
    style: Option<Box<dyn FnOnce(Stateful<Div>) -> Stateful<Div>>>,
}

pub fn btn(id: impl Into<ElementId>, kind: Kind) -> Btn {
    Btn {
        id: id.into(),
        kind,
        small: false,
        on: false,
        disabled: false,
        tip: None,
        click: None,
        children: vec![],
        style: None,
    }
}

impl Btn {
    pub fn small(mut self) -> Self {
        self.small = true;
        self
    }
    pub fn on(mut self, on: bool) -> Self {
        self.on = on;
        self
    }
    pub fn disabled(mut self, d: bool) -> Self {
        self.disabled = d;
        self
    }
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self {
        self.tip = Some(t.into());
        self
    }
    pub fn click(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.click = Some(Rc::new(f));
        self
    }
    pub fn child(mut self, c: impl IntoElement) -> Self {
        self.children.push(c.into_any_element());
        self
    }
    /// Styles the control's box further (width, padding, gap, text colour).
    pub fn with(mut self, f: impl FnOnce(Stateful<Div>) -> Stateful<Div> + 'static) -> Self {
        self.style = Some(Box::new(f));
        self
    }
}

impl RenderOnce for Btn {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = theme::current(window, cx);
        let touch = window.use_keyed_state(self.id.clone(), cx, |_, _| Touch::default());
        let (hover, press) = {
            let s = touch.read(cx);
            (s.hover && !self.disabled, s.press && !self.disabled)
        };
        let target = if press {
            2.
        } else if hover || self.on {
            1.
        } else {
            0.
        };
        let (rest, over, down) = match self.kind {
            Kind::Primary => (t.fg, theme::mix(t.fg, t.bg, 0.88), theme::mix(t.fg, t.bg, 0.8)),
            Kind::Danger => (t.red_fill, theme::mix(t.red_fill, t.bg, 0.88), theme::mix(t.red_fill, t.bg, 0.8)),
            Kind::Plain => (t.surface, t.hover, t.active),
            Kind::Ghost | Kind::Icon | Kind::Row => (theme::fade(t.hover, 0.), if self.on { t.active } else { t.hover }, t.active),
        };
        let fg = match self.kind {
            Kind::Primary => t.bg,
            Kind::Danger => gpui::white(),
            Kind::Plain => t.fg,
            _ if self.on || hover => t.fg,
            _ => t.fg2,
        };
        let (h, pad) = match (self.kind, self.small) {
            (Kind::Icon, _) => (32., 0.),
            (Kind::Row, _) => (32., 8.),
            (_, true) => (28., 12.),
            _ => (32., 12.),
        };
        let dips = !matches!(self.kind, Kind::Row);
        let mut el = div()
            .id(self.id.clone())
            .relative()
            .flex()
            .items_center()
            .gap(u(8.))
            .h(u(h))
            .when(self.kind == Kind::Icon, |e| e.w(u(32.)).justify_center())
            .when(self.kind != Kind::Icon, |e| e.px(u(pad)))
            .rounded(u(RADIUS_S))
            .text_size(u(if self.small { MD } else { BASE }))
            .text_color(fg)
            .when(matches!(self.kind, Kind::Plain), |e| {
                e.border_1().border_color(if hover { t.border2 } else { t.border })
            })
            .when(matches!(self.kind, Kind::Plain | Kind::Primary | Kind::Danger), |e| {
                e.font_weight(FontWeight::MEDIUM).justify_center()
            })
            .when(self.disabled, |e| e.opacity(0.45))
            .when(!self.disabled, |e| e.cursor_pointer())
            .children(self.children);
        if let Some(f) = self.style {
            el = f(el);
        }
        let h1 = touch.clone();
        let h2 = touch.clone();
        let h3 = touch.clone();
        let el = el
            .on_hover(move |on, _, cx| {
                h1.update(cx, |s, cx| {
                    s.hover = *on;
                    if !on {
                        s.press = false;
                    }
                    cx.notify();
                })
            })
            .on_mouse_down(MouseButton::Left, move |_, _, cx| {
                h2.update(cx, |s, cx| {
                    s.press = true;
                    cx.notify();
                })
            })
            .on_mouse_up(MouseButton::Left, move |_, _, cx| {
                h3.update(cx, |s, cx| {
                    s.press = false;
                    cx.notify();
                })
            })
            .when_some(self.click.filter(|_| !self.disabled), |e, f| {
                e.on_click(move |ev, w, cx| f(ev, w, cx))
            })
            .when_some(self.tip, |e, tip| e.tooltip(move |_, cx| tooltip(tip.clone(), cx)));
        let id = ElementId::Name(format!("{:?}·motion", self.id).into());
        el.with_spring(id, SpringAnimation::new(SNAP).to(AnimationPhase(target)), move |el, p| {
            let bg = if p.0 <= 1. {
                p.interpolate_clamped(rest, over)
            } else {
                p.interpolate_between_clamped(1.0..=2.0, over, down)
            };
            el.bg(bg)
                .when(dips, |e| e.top(px(p.interpolate_between_clamped(1.0..=2.0, 0., 1.))))
        })
    }
}

/// A tooltip: a dark chip of words, as the web app's titles show.
pub struct Tip(SharedString);

impl Render for Tip {
    fn render(&mut self, window: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        div()
            .px(u(8.))
            .py(u(4.))
            .rounded(u(RADIUS_S))
            .bg(if t.dark { t.active } else { t.fg })
            .text_color(if t.dark { t.fg } else { t.bg })
            .text_size(u(SM))
            .font_family(theme::SANS)
            .max_w(u(360.))
            .child(self.0.clone())
    }
}

pub fn tooltip(text: SharedString, cx: &mut App) -> AnyView {
    gpui::AppContext::new(cx, |_| Tip(text)).into()
}

/// A pill of words in a colour (.badge): counts, states, tags.
pub fn badge(text: impl Into<SharedString>, fg: Hsla, bg: Hsla) -> Div {
    div()
        .h(u(22.))
        .px(u(8.))
        .flex()
        .items_center()
        .gap(u(4.))
        .rounded(u(11.))
        .bg(bg)
        .text_color(fg)
        .text_size(u(SM))
        .font_weight(FontWeight::MEDIUM)
        .child(text.into())
}

/// A count beside a tab or a row (.count).
pub fn count(n: usize, t: &Theme) -> Div {
    div()
        .min_w(u(20.))
        .h(u(20.))
        .px(u(4.))
        .flex()
        .items_center()
        .justify_center()
        .rounded(u(10.))
        .bg(t.hover)
        .text_color(t.fg2)
        .text_size(u(XS))
        .font_weight(FontWeight::MEDIUM)
        .child(fmt(n))
}

pub fn dot(color: Hsla) -> Div {
    div().size(u(8.)).flex_none().rounded(u(4.)).bg(color)
}

/// A key as the web app's kbd draws it.
pub fn kbd(text: impl Into<SharedString>, t: &Theme) -> Div {
    div()
        .min_w(u(20.))
        .h(u(20.))
        .px(u(4.))
        .flex()
        .items_center()
        .justify_center()
        .rounded(u(RADIUS_XS))
        .border_1()
        .border_color(t.border)
        .border_b(px(1.))
        .bg(t.bg2)
        .text_color(t.fg2)
        .text_size(u(XS))
        .child(text.into())
}

/// An author's initial on their colour (.avatar).
pub fn avatar(name: &str, size: f32) -> Div {
    let initial: String = name.chars().next().map(|c| c.to_uppercase().collect()).unwrap_or_default();
    div()
        .size(u(size))
        .flex_none()
        .rounded_full()
        .bg(theme::hue(name))
        .flex()
        .items_center()
        .justify_center()
        .text_color(gpui::white())
        .text_size(u(XS))
        .font_weight(FontWeight::SEMIBOLD)
        .child(initial)
}

/// A segmented control: options of one width, a pill that slides to the one picked (useSlide).
pub fn segmented(
    id: &str,
    options: &[&str],
    picked: usize,
    width: f32,
    t: &Theme,
    pick: impl Fn(usize, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let pick = Rc::new(pick);
    let (on_bg, on_edge) = (t.surface, t.border);
    let shadow = t.shadow1;
    div()
        .relative()
        .flex()
        .p(u(2.))
        .rounded(u(RADIUS_S + 2.))
        .bg(t.hover)
        .child(
            div()
                .absolute()
                .top(u(2.))
                .h(u(28.))
                .w(u(width))
                .rounded(u(RADIUS_S))
                .bg(on_bg)
                .border_1()
                .border_color(on_edge)
                .shadow(vec![BoxShadow {
                    color: shadow,
                    offset: point(px(0.), px(1.)),
                    blur_radius: px(2.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .with_spring(
                    ElementId::Name(format!("{id}·pill").into()),
                    SpringAnimation::new(GLIDE).to(u(2. + width * picked as f32)),
                    |el, x| el.left(x),
                ),
        )
        .children(options.iter().enumerate().map(|(i, label)| {
            let pick = pick.clone();
            div()
                .id(ElementId::NamedInteger(format!("{id}·opt").into(), i as u64))
                .relative()
                .w(u(width))
                .h(u(28.))
                .flex()
                .items_center()
                .justify_center()
                .text_size(u(MD))
                .text_color(if i == picked { t.fg } else { t.fg2 })
                .font_weight(if i == picked { FontWeight::MEDIUM } else { FontWeight::NORMAL })
                .cursor_pointer()
                .hover(|s| s.text_color(t.fg))
                .on_click(move |_, w, cx| pick(i, w, cx))
                .child(label.to_string())
        }))
}

/// A review check (.ck): empty, a pie as far as its part is reviewed, or done, its mark drawn in on a spring.
pub fn check(
    id: impl Into<ElementId>,
    share: f32,
    t: &Theme,
    click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let id: ElementId = id.into();
    let done = share >= 1.;
    let (edge, fill, green) = (t.border2, t.green_fill, t.green);
    let base = div()
        .id(id.clone())
        .size(u(18.))
        .flex_none()
        .rounded_full()
        .border_1()
        .flex()
        .items_center()
        .justify_center()
        .cursor_pointer()
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .on_click(move |e, w, cx| {
            cx.stop_propagation();
            click(e, w, cx)
        })
        // A part done shows as a pie's share: a dot growing in the middle
        .when(!done && share > 0., |e| {
            e.child(div().size(u(4. + 8. * share)).rounded_full().bg(green))
        })
        .when(done, |e| e.child(icon("check", 12., gpui::white())));
    base.with_spring(
        ElementId::Name(format!("{id:?}·done").into()),
        SpringAnimation::new(SPRING).to(done),
        move |el, p| {
            el.bg(p.interpolate_clamped(theme::fade(fill, 0.), fill))
                .border_color(p.interpolate_clamped(edge, fill))
        },
    )
}

/// A floating panel: a menu, a popover, the box (.menu): the surface, its edge, an overlay's shadow.
pub fn panel(t: &Theme) -> Div {
    div()
        .bg(t.surface)
        .border_1()
        .border_color(t.border)
        .rounded(u(RADIUS_L))
        .shadow(vec![
            BoxShadow {
                color: t.shadow3,
                offset: point(px(0.), u(24.)),
                blur_radius: u(60.),
                spread_radius: px(0.),
                inset: false,
            },
            BoxShadow {
                color: t.shadow2,
                offset: point(px(0.), u(6.)),
                blur_radius: u(18.),
                spread_radius: px(0.),
                inset: false,
            },
        ])
        .font_family(theme::SANS)
        .text_color(t.fg)
        .text_size(u(BASE))
}

/// A surface opening from its anchor: it rises a little and fades up on the spring; with less motion, it's there at once.
pub fn opening<E: IntoElement + Styled + 'static>(id: impl Into<ElementId>, el: E) -> impl IntoElement {
    el.with_spring(id, SpringAnimation::new(SPRING).to(true).from(false), |el, p| {
        el.opacity(p.0.clamp(0., 1.)).mt(u(6. * (1. - p.0)))
    })
}

/// A modal dialog over a scrim: a title, a body and actions; `close` runs on Escape or a press on the scrim.
pub fn dialog(
    id: &str,
    title: impl Into<SharedString>,
    body: impl IntoElement,
    actions: impl IntoElement,
    t: &Theme,
    close: impl Fn(&mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let close = Rc::new(close);
    let c2 = close.clone();
    gpui::deferred(
        div()
            .id(ElementId::Name(format!("{id}·scrim").into()))
            .absolute()
            .inset_0()
            .bg(t.scrim)
            .flex()
            .items_center()
            .justify_center()
            .occlude()
            .on_click(move |_, w, cx| close(w, cx))
            .child(opening(
                ElementId::Name(format!("{id}·open").into()),
                panel(t)
                    .id(ElementId::Name(format!("{id}·box").into()))
                    .on_click(|_, _, cx| cx.stop_propagation())
                    .w(u(480.))
                    .max_w(relative(0.9))
                    .p(u(20.))
                    .flex()
                    .flex_col()
                    .gap(u(16.))
                    .child(div().text_size(u(theme::LG)).font_weight(FontWeight::SEMIBOLD).child(title.into()))
                    .child(body)
                    .child(div().flex().justify_end().gap(u(8.)).child(actions)),
            ))
            .on_key_down(move |e, w, cx| {
                if e.keystroke.key == "escape" {
                    c2(w, cx)
                }
            }),
    )
    .with_priority(2)
}

/// Whether a grapheme draws as an emoji: one with Emoji_Presentation (most pictographs, flags, keycaps), or any picked as emoji by
/// U+FE0F.
pub fn is_emoji(g: &str) -> bool {
    let Some(c) = g.chars().next() else { return false };
    if g.contains('\u{fe0f}') || g.contains('\u{20e3}') {
        return true;
    }
    let c = c as u32;
    matches!(c,
        0x1F004 | 0x1F0CF | 0x1F18E | 0x1F191..=0x1F19A | 0x1F1E6..=0x1F1FF | 0x1F201 | 0x1F21A | 0x1F22F | 0x1F232..=0x1F236
        | 0x1F238..=0x1F23A | 0x1F250..=0x1F251 | 0x1F300..=0x1F320 | 0x1F32D..=0x1F335 | 0x1F337..=0x1F37C | 0x1F37E..=0x1F393
        | 0x1F3A0..=0x1F3CA | 0x1F3CF..=0x1F3D3 | 0x1F3E0..=0x1F3F0 | 0x1F3F4 | 0x1F3F8..=0x1F43E | 0x1F440 | 0x1F442..=0x1F4FC
        | 0x1F4FF..=0x1F53D | 0x1F54B..=0x1F54E | 0x1F550..=0x1F567 | 0x1F57A | 0x1F595..=0x1F596 | 0x1F5A4 | 0x1F5FB..=0x1F64F
        | 0x1F680..=0x1F6C5 | 0x1F6CC | 0x1F6D0..=0x1F6D2 | 0x1F6D5..=0x1F6D7 | 0x1F6DC..=0x1F6DF | 0x1F6EB..=0x1F6EC
        | 0x1F6F4..=0x1F6FC | 0x1F7E0..=0x1F7EB | 0x1F7F0 | 0x1F90C..=0x1F93A | 0x1F93C..=0x1F945 | 0x1F947..=0x1F9FF
        | 0x1FA70..=0x1FAFF | 0x231A..=0x231B | 0x23E9..=0x23EC | 0x23F0 | 0x23F3 | 0x25FD..=0x25FE | 0x2614..=0x2615
        | 0x2648..=0x2653 | 0x267F | 0x2693 | 0x26A1 | 0x26AA..=0x26AB | 0x26BD..=0x26BE | 0x26C4..=0x26C5 | 0x26CE | 0x26D4
        | 0x26EA | 0x26F2..=0x26F3 | 0x26F5 | 0x26FA | 0x26FD | 0x2705 | 0x270A..=0x270B | 0x2728 | 0x274C | 0x274E
        | 0x2753..=0x2755 | 0x2757 | 0x2795..=0x2797 | 0x27B0 | 0x27BF | 0x2B1B..=0x2B1C | 0x2B50 | 0x2B55)
}

thread_local! {
    static EMOJI: std::cell::RefCell<std::collections::HashMap<String, std::sync::Arc<gpui::Image>>> = Default::default();
}

/// An emoji as a picture in colour: GPUI's text draws a COLRv1 emoji font (Fedora's Noto Color Emoji) blank, while its SVG
/// renderer draws any emoji font the system has, so each emoji is an SVG of its one character, made once.
pub fn emoji(g: &str, size: f32) -> impl IntoElement {
    let image = EMOJI.with(|m| {
        m.borrow_mut()
            .entry(g.to_string())
            .or_insert_with(|| {
                let svg = format!(
                    r#"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><text x="32" y="53" font-size="54" text-anchor="middle">{}</text></svg>"#,
                    g.replace('&', "&amp;").replace('<', "&lt;")
                );
                std::sync::Arc::new(gpui::Image::from_bytes(gpui::ImageFormat::Svg, svg.into_bytes()))
            })
            .clone()
    });
    img(image).size(u(size)).flex_none()
}

/// Text that may hold emoji, as commit subjects and PR titles do (the server writes their :shortcodes: as emoji): plain text when it
/// holds none, else its runs of text with each emoji drawn in colour beside them, at the text's size, cut at the end when too long.
pub fn emoji_text(text: impl Into<SharedString>, size: f32) -> AnyElement {
    use unicode_segmentation::UnicodeSegmentation;
    let text: SharedString = text.into();
    if !text.graphemes(true).any(is_emoji) {
        return text.into_any_element();
    }
    let mut parts: Vec<AnyElement> = vec![];
    let mut run = String::new();
    for g in text.graphemes(true) {
        if is_emoji(g) {
            if !run.is_empty() {
                parts.push(
                    div()
                        .flex_shrink_0()
                        .whitespace_nowrap()
                        .child(std::mem::take(&mut run))
                        .into_any_element(),
                );
            }
            parts.push(emoji(g, size * 1.15).into_any_element());
        } else {
            run.push_str(g);
        }
    }
    if !run.is_empty() {
        parts.push(div().min_w_0().truncate().child(run).into_any_element());
    }
    div()
        .flex()
        .items_center()
        .min_w_0()
        .overflow_hidden()
        .children(parts)
        .into_any_element()
}

/// A number with thousands set apart: 1,700.
pub fn fmt(n: usize) -> String {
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

/// "1 file", "2 files".
pub fn plural(n: usize, word: &str) -> String {
    format!("{} {word}{}", fmt(n), if n == 1 { "" } else { "s" })
}

/// How long ago an ISO 8601 time was, as the web app says it: just now, 5m, 3h, 2d, 4w, then the date.
pub fn ago(iso: &str) -> String {
    let parse = |s: &str| -> Option<i64> {
        let (date, time) = s.split_once('T')?;
        let mut d = date.split('-').map(|x| x.parse::<i64>().ok());
        let (y, m, day) = (d.next()??, d.next()??, d.next()??);
        let hms: Vec<i64> = time.get(..8)?.split(':').filter_map(|x| x.parse().ok()).collect();
        let (y2, m2) = if m <= 2 { (y - 1, m + 12) } else { (y, m) };
        let days = 365 * y2 + y2 / 4 - y2 / 100 + y2 / 400 + (153 * (m2 - 3) + 2) / 5 + day - 719_469;
        // A zone after the time: Z, or ±hh:mm
        let zone = time
            .get(8..)
            .map(|z| z.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit()))
            .unwrap_or("");
        let off = match zone.get(..1) {
            Some(sign @ ("+" | "-")) => {
                let h: i64 = zone.get(1..3).and_then(|x| x.parse().ok()).unwrap_or(0);
                let mi: i64 = zone.get(4..6).and_then(|x| x.parse().ok()).unwrap_or(0);
                (h * 3600 + mi * 60) * if sign == "+" { 1 } else { -1 }
            }
            _ => 0,
        };
        Some(days * 86_400 + hms.first()? * 3600 + hms.get(1)? * 60 + hms.get(2)? - off)
    };
    let Some(then) = parse(iso) else { return iso.to_string() };
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let s = (now - then).max(0);
    match s {
        0..60 => "just now".into(),
        60..3600 => format!("{}m", s / 60),
        3600..86_400 => format!("{}h", s / 3600),
        86_400..604_800 => format!("{}d", s / 86_400),
        604_800..2_592_000 => format!("{}w", s / 604_800),
        _ => iso.get(..10).unwrap_or(iso).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_numbers_and_times_as_the_web_app_does() {
        assert_eq!(fmt(1700), "1,700");
        assert_eq!(fmt(12), "12");
        assert_eq!(plural(1, "file"), "1 file");
        assert_eq!(plural(301, "file"), "301 files");
        assert_eq!(ago(&crate::store::now_iso()), "just now");
        assert_eq!(ago("2001-02-03T04:05:06Z"), "2001-02-03");
        assert_eq!(ago("not a time"), "not a time");
    }

    #[test]
    fn tells_emoji_from_text() {
        use unicode_segmentation::UnicodeSegmentation;
        let found: Vec<&str> = "feat: ship it 🚀 ✨ ✅ done ©️ 1️⃣ 🇹🇷 → ok ©"
            .graphemes(true)
            .filter(|g| is_emoji(g))
            .collect();
        assert_eq!(found, ["🚀", "✨", "✅", "©️", "1️⃣", "🇹🇷"]);
    }
}

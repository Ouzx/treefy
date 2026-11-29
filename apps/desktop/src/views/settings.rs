//! Settings (`,`), as the web app's (apps/local/app/ui/Settings.tsx): how the app looks (the theme, the trees' style and detail, the
//! code's size, the app's size 90–140%, the space between lines, how far a tree's level steps in, centered ⇧L, wrap), how a review
//! behaves (the chime and its volume, going on after a check, folding what's reviewed, changed sections open, the files panel), the
//! desktop app's own GPU (applied at the next launch), and starting over. Each takes effect at once through `theme::set`, kept in
//! desktop.json. Also the app's modal (a scrim, a panel from the top) that the keys' help uses too, and the chime a check rings.

use crate::settings::Settings;
use crate::store::Workspace;
use crate::theme::{self, BASE, LG, MD, SM, SPRING, Theme, u};
use crate::types::ReviewChange;
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AnimationExt, AnyElement, App, AppContext, BoxShadow, Context, DragMoveEvent, ElementId, Entity, FontWeight, InteractiveElement,
    IntoElement, MouseButton, ParentElement, Pixels, Render, SpringAnimation, StatefulInteractiveElement, Styled, Window, canvas, div,
    point, prelude::FluentBuilder, px,
};
use std::cell::Cell;
use std::rc::Rc;

/// The app's modal, as the web app's `.modal` over its `.scrim`: a panel from the top of the window, its title, an icon and `esc`, and
/// a body that scrolls inside; a press on the scrim closes it.
pub fn modal(
    id: &str,
    glyph: &str,
    title: &str,
    width: f32,
    body: AnyElement,
    t: &Theme,
    window: &Window,
    close: impl Fn(&mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let vh = window.viewport_size().height;
    let w = (window.viewport_size().width - u(32.)).min(u(width));
    let scrim = t.scrim;
    div()
        .id(ElementId::Name(format!("{id}·scrim").into()))
        .absolute()
        .inset_0()
        .occlude()
        .flex()
        .flex_col()
        .items_center()
        .pt(vh * 0.12)
        .px(u(16.))
        .on_mouse_down(MouseButton::Left, move |_, window, cx| close(window, cx))
        .with_spring(
            ElementId::Name(format!("{id}·fade").into()),
            SpringAnimation::new(theme::SNAP).to(true).from(false),
            move |el, p| el.bg(theme::fade(scrim, p.0.clamp(0., 1.))),
        )
        .child(
            ui::panel(t)
                .id(ElementId::Name(format!("{id}·box").into()))
                .w(w)
                .max_h(vh * 0.88 - u(16.))
                .flex()
                .flex_col()
                .overflow_hidden()
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .gap(u(12.))
                        .px(u(20.))
                        .py(u(16.))
                        .border_b_1()
                        .border_color(t.border)
                        .child(icon(glyph, 18., t.fg2))
                        .child(div().text_size(u(LG)).font_weight(FontWeight::SEMIBOLD).child(title.to_string()))
                        .child(div().flex_1())
                        .child(ui::kbd("esc", t)),
                )
                .child(body)
                .with_spring(
                    ElementId::Name(format!("{id}·in").into()),
                    SpringAnimation::new(SPRING).to(true).from(false),
                    |el, p| el.opacity(p.0.clamp(0., 1.)).mt(u(-6. * (1. - p.0))),
                ),
        )
}

/// A switch, on or off: its knob slides on the spring and widens under a press.
pub fn toggle(id: &'static str, on: bool, t: &Theme, flip: impl Fn(bool, &mut App) + 'static) -> impl IntoElement {
    let (fill, off) = (t.accent_fill, t.border2);
    div()
        .id(id)
        .relative()
        .w(u(40.))
        .h(u(24.))
        .flex_none()
        .rounded_full()
        .cursor_pointer()
        .on_click(move |_, _, cx| flip(!on, cx))
        .child(
            div()
                .absolute()
                .top(u(2.))
                .size(u(20.))
                .rounded_full()
                .bg(gpui::white())
                .shadow(vec![BoxShadow {
                    color: gpui::hsla(0., 0., 0., 0.25),
                    offset: point(px(0.), px(1.)),
                    blur_radius: px(2.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .with_spring(
                    ElementId::Name(format!("{id}·knob").into()),
                    SpringAnimation::new(SPRING).to(on),
                    |el, p| el.left(u(2. + 16. * p.0)),
                ),
        )
        .with_spring(
            ElementId::Name(format!("{id}·fill").into()),
            SpringAnimation::new(theme::SNAP).to(on),
            move |el, p| el.bg(p.interpolate_clamped(off, fill)),
        )
}

/// What a slider drags.
struct Sliding(&'static str);

/// A slider over a range in steps, its value beside it: pressed anywhere on its track, or dragged.
pub fn slider(id: &'static str, value: f32, range: (f32, f32, f32), t: &Theme, set: impl Fn(f32, &mut App) + 'static) -> impl IntoElement {
    let (lo, hi, step) = range;
    let set = Rc::new(set);
    let track: Rc<Cell<Option<gpui::Bounds<Pixels>>>> = Rc::default();
    let at = move |x: Pixels, b: gpui::Bounds<Pixels>| {
        let f = ((x - b.left()) / b.size.width).clamp(0., 1.);
        let v = lo + (hi - lo) * f;
        ((v / step).round() * step).clamp(lo, hi)
    };
    let share = ((value - lo) / (hi - lo)).clamp(0., 1.);
    let (s1, s2, t1) = (set.clone(), set.clone(), track.clone());
    div()
        .id(id)
        .relative()
        .w(u(112.))
        .h(u(20.))
        .flex_none()
        .cursor_pointer()
        .on_mouse_down(MouseButton::Left, move |e, _, cx| {
            if let Some(b) = t1.get() {
                s1(at(e.position.x, b), cx)
            }
        })
        .on_drag(Sliding(id), |_, _, _, cx| cx.new(|_| gpui::Empty))
        .on_drag_move(move |e: &DragMoveEvent<Sliding>, _, cx| {
            if e.drag(cx).0 == id {
                s2(at(e.event.position.x, e.bounds), cx)
            }
        })
        .child(
            canvas(move |bounds, _, _| track.set(Some(bounds)), |_, _, _, _| {})
                .absolute()
                .inset_0(),
        )
        .child(div().absolute().left_0().right_0().top(u(8.)).h(u(4.)).rounded_full().bg(t.border))
        .child(
            div()
                .absolute()
                .left_0()
                .top(u(8.))
                .h(u(4.))
                .w(u(112. * share))
                .rounded_full()
                .bg(t.fg),
        )
        .child(
            div()
                .absolute()
                .top(u(2.))
                .left(u(112. * share - 8.))
                .size(u(16.))
                .rounded_full()
                .bg(t.fg)
                .border_2()
                .border_color(t.surface),
        )
}

/// A row: its label and what it does, its control at the right.
fn row(label: &str, hint: Option<&str>, control: impl IntoElement, t: &Theme) -> impl IntoElement {
    div()
        .flex()
        .items_center()
        .justify_between()
        .gap(u(16.))
        .py(u(12.))
        .border_b_1()
        .border_color(t.border)
        .child(
            div()
                .flex_1()
                .min_w_0()
                .child(div().text_size(u(BASE)).font_weight(FontWeight::MEDIUM).child(label.to_string()))
                .when_some(hint, |d, h| {
                    d.child(div().mt(px(2.)).text_size(u(MD)).text_color(t.fg2).child(h.to_string()))
                }),
        )
        .child(div().flex_none().flex().items_center().gap(u(8.)).child(control))
}

fn heading(text: &str, t: &Theme) -> impl IntoElement {
    div()
        .mt(u(24.))
        .mb(u(4.))
        .text_size(u(SM))
        .font_weight(FontWeight::MEDIUM)
        .text_color(t.fg3)
        .child(text.to_string())
}

pub struct SettingsView {
    ws: Entity<Workspace>,
    opened: u64,
    was: bool,
}

impl SettingsView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |s, ws, cx| {
            let open = ws.read(cx).settings;
            if open && !s.was {
                s.opened += 1;
            }
            s.was = open;
            cx.notify()
        })
        .detach();
        SettingsView { ws, opened: 0, was: false }
    }
}

impl Render for SettingsView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let s = theme::prefs(cx).clone();
        let ws = self.ws.clone();
        let seg = |id: &str, opts: &[&str], values: &[&str], now: &str, w: f32, f: fn(&mut Settings, &str)| {
            let values: Vec<String> = values.iter().map(|x| x.to_string()).collect();
            let picked = values.iter().position(|v| v == now).unwrap_or(0);
            ui::segmented(id, opts, picked, w, &t, move |i, _, cx| {
                let v = values[i].clone();
                theme::set(cx, |s| f(s, &v))
            })
            .into_any_element()
        };
        let on = |id: &'static str, v: bool, f: fn(&mut Settings, bool)| toggle(id, v, &t, move |x, cx| theme::set(cx, |s| f(s, x)));
        let sizes = ["0.9", "1", "1.1", "1.2", "1.3", "1.4"];
        let size_now = sizes
            .iter()
            .find(|v| (v.parse::<f32>().unwrap_or(1.) - s.size).abs() < 0.01)
            .copied()
            .unwrap_or("1");
        let entry = {
            let w = self.ws.read(cx);
            w.active().and_then(|e| w.entry(&e).map(|x| (e.clone(), x.label.clone())))
        };
        let marked = entry
            .as_ref()
            .and_then(|(e, _)| self.ws.read(cx).reviewed.get(e))
            .map_or(0, |r| r.marks.len());
        // The GPUs this machine has: integrated, discrete, or one by its PCI id
        let gpus = crate::gpu::list();
        let mut gpu_opts: Vec<String> = vec!["Integrated".into(), "Discrete".into()];
        let mut gpu_vals: Vec<String> = vec!["integrated".into(), "discrete".into()];
        for g in &gpus {
            gpu_opts.push(g.id());
            gpu_vals.push(g.id());
        }
        let gpu_now = gpu_vals.iter().position(|v| *v == s.gpu).unwrap_or(0);
        let gpu_hint = format!(
            "The one it draws on, from the next launch: the integrated one saves power{}.",
            s.adapter.as_deref().map(|a| format!("; now on {a}")).unwrap_or_default()
        );
        let gpu_refs: Vec<&str> = gpu_opts.iter().map(String::as_str).collect();
        let ws2 = ws.clone();
        let body = div()
            .id("settings-body")
            .px(u(20.))
            .pt(u(4.))
            .pb(u(20.))
            .overflow_y_scroll()
            .max_h((window.viewport_size().height * 0.72).min(u(760.)))
            .child(heading("Look", &t))
            .child(row(
                "Theme",
                None,
                seg("set-theme", &["System", "Light", "Dark"], &["system", "light", "dark"], &s.theme, 64., |s, v| {
                    s.theme = v.into()
                }),
                &t,
            ))
            .child(row(
                "Trees",
                Some("Lines and dots, or the text rails the docs hold."),
                seg("set-tree", &["Modern", "Text"], &["modern", "classic"], &s.tree, 72., |s, v| s.tree = v.into()),
                &t,
            ))
            .child(row(
                "Every node in full",
                Some("Off: each node on one line, its name first; the one you pick opens in full."),
                on("set-details", s.details, |s, v| s.details = v),
                &t,
            ))
            .child(row(
                "Code size",
                None,
                seg(
                    "set-code",
                    &["12", "13", "14", "15"],
                    &["12", "13", "14", "15"],
                    &format!("{}", s.code as u32),
                    40.,
                    |s, v| s.code = v.parse().unwrap_or(13.),
                ),
                &t,
            ))
            .child(row(
                "Size",
                Some("The whole app; on a large screen, 120% reads easier."),
                seg("set-size", &["90%", "100%", "110%", "120%", "130%", "140%"], &sizes, size_now, 56., |s, v| {
                    s.size = v.parse().unwrap_or(1.)
                }),
                &t,
            ))
            .child(row(
                "Line height",
                Some("The space between lines: in trees, code, the files and text."),
                div()
                    .flex()
                    .items_center()
                    .gap(u(4.))
                    .child(slider("set-space", s.space, (0.8, 1.5, 0.05), &t, |v, cx| theme::set(cx, |s| s.space = v)))
                    .child(div().w(u(44.)).text_color(t.fg3).text_size(u(MD)).child(format!("{:.2}×", s.space))),
                &t,
            ))
            .child(row(
                "Tree indent",
                Some("How far each level of a tree steps in: flows, the root tree and the file trees."),
                div()
                    .flex()
                    .items_center()
                    .gap(u(4.))
                    .child(slider("set-indent", s.indent, (1., 2., 0.05), &t, |v, cx| theme::set(cx, |s| s.indent = v)))
                    .child(div().w(u(44.)).text_color(t.fg3).text_size(u(MD)).child(format!("{:.2}×", s.indent))),
                &t,
            ))
            .child(row(
                "Center the content",
                Some("Code, changes, the Wizard and trees in a column of readable width; off, they use the pane's whole width. ⇧L anywhere."),
                on("set-centered", s.centered, |s, v| s.centered = v),
                &t,
            ))
            .child(row("Wrap long lines of code", None, on("set-wrap", s.wrap, |s, v| s.wrap = v), &t))
            .child(heading("Review", &t))
            .child(row(
                "Chime when you check",
                Some("A glass bell for a code change, a wooden knock for a node or a flow; brighter when a flow, or the whole change, is done."),
                div()
                    .flex()
                    .items_center()
                    .gap(u(4.))
                    .when(s.sound, |d| {
                        let vol = s.volume;
                        d.child(slider("set-volume", s.volume, (0.1, 1., 0.05), &t, |v, cx| theme::set(cx, |s| s.volume = v)))
                            .child(
                                btn("set-play", Kind::Icon)
                                    .tip("Play them: code, then a node")
                                    .child(icon("volume", 18., t.fg2))
                                    .click(move |_, _, _| {
                                        chime(Chime::Code, vol);
                                        std::thread::spawn(move || {
                                            std::thread::sleep(std::time::Duration::from_millis(600));
                                            chime(Chime::Tree, vol);
                                        });
                                    }),
                            )
                    })
                    .child(on("set-sound", s.sound, |s, v| s.sound = v)),
                &t,
            ))
            .child(row(
                "Go on after a check",
                Some("To the next change, then the next node and flow with something left."),
                on("set-advance", s.advance, |s, v| s.advance = v),
                &t,
            ))
            .child(row(
                "Fold reviewed changes",
                Some("A reviewed change shows as one line until you open it."),
                on("set-fold", s.fold, |s, v| s.fold = v),
                &t,
            ))
            .child(row(
                "Open changed sections",
                Some("Under their nodes, when a flow opens. Off: press § or o."),
                on("set-sections", s.sections, |s, v| s.sections = v),
                &t,
            ))
            .child(row("Show the files panel", None, on("set-files", s.files, |s, v| s.files = v), &t))
            .child(heading("This app", &t))
            .child(row(
                "GPU",
                Some(&gpu_hint),
                ui::segmented("set-gpu", &gpu_refs, gpu_now, 96., &t, move |i, _, cx| {
                    let v = gpu_vals[i].clone();
                    theme::set(cx, |s| s.gpu = v)
                }),
                &t,
            ))
            .child(heading("Start over", &t))
            .child(row(
                "Review marks",
                entry.as_ref().map(|(_, l)| format!("On {l}: {marked} marked.")).as_deref(),
                btn("set-clear", Kind::Plain).small().disabled(marked == 0).child("Clear").click(move |_, _, cx| {
                    ws2.update(cx, |w, cx| {
                        let Some(e) = w.active() else { return };
                        let Some(r) = w.reviewed.get(&e).cloned() else { return };
                        w.change_review(
                            ReviewChange {
                                entry: e.clone(),
                                unmark: Some(r.marks.clone()),
                                ..Default::default()
                            },
                            cx,
                        );
                        // Ctrl or ⌘+Z puts them back, with what each remembered
                        w.step("Marks cleared", move |w, cx| {
                            w.change_review(
                                ReviewChange {
                                    entry: e,
                                    mark: Some(r.marked.clone()).filter(|m| !m.is_empty()).or_else(|| {
                                        Some(
                                            r.marks
                                                .iter()
                                                .map(|m| {
                                                    (
                                                        m.clone(),
                                                        crate::types::Marked {
                                                            rev: String::new(),
                                                            at: crate::store::now_iso(),
                                                            file: None,
                                                            lines: None,
                                                        },
                                                    )
                                                })
                                                .collect(),
                                        )
                                    }),
                                    ..Default::default()
                                },
                                cx,
                            )
                        });
                        w.toast("Marks cleared", cx)
                    })
                }),
                &t,
            ))
            .child(row(
                "Settings",
                None,
                btn("set-reset", Kind::Plain).small().child("Reset").click({
                    let ws = ws.clone();
                    move |_, _, cx| {
                        theme::set(cx, |s| {
                            *s = Settings {
                                gpu: s.gpu.clone(),
                                adapter: s.adapter.clone(),
                                last: s.last.clone(),
                                ..Settings::default()
                            }
                        });
                        ws.update(cx, |w, cx| w.toast("Settings reset", cx))
                    }
                }),
                &t,
            ));
        let ws3 = self.ws.clone();
        div().absolute().inset_0().child(modal(
            &format!("settings-{}", self.opened),
            "gear",
            "Settings",
            620.,
            body.into_any_element(),
            &t,
            window,
            move |_, cx| {
                ws3.update(cx, |w, cx| {
                    w.settings = false;
                    cx.notify()
                })
            },
        ))
    }
}

/// The chimes a check rings (apps/local/app/lib/sound.ts): glass for a code change, wood for a node or a flow, a rising chord when a
/// flow or the whole change is done, and a doorbell's two falling notes for your turn.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Chime {
    Code,
    Tree,
    Flow,
    All,
    Turn,
}

/// A chime's samples, made on the spot as the web app's oscillators make it: each note struck on its partials, each partial a sine
/// that rises in 6 ms and dies away exponentially.
pub fn samples(kind: Chime, volume: f32, rate: u32) -> Vec<i16> {
    const GLASS: [(f32, f32, f32); 3] = [(1., 1., 1.), (2.756, 0.16, 0.42), (5.404, 0.05, 0.22)];
    const WOOD: [(f32, f32, f32); 3] = [(1., 1., 0.55), (3.932, 0.3, 0.16), (9.538, 0.06, 0.05)];
    let (partials, notes, gap, dur): (&[(f32, f32, f32)], &[f32], f32, f32) = match kind {
        Chime::Code => (&GLASS, &[1318.51, 1975.53], 0.075, 1.1),
        Chime::Tree => (&WOOD, &[587.33, 880.], 0.09, 1.1),
        Chime::Flow => (&GLASS, &[1046.5, 1318.51, 1567.98, 2093.], 0.085, 1.1),
        Chime::All => (&GLASS, &[783.99, 1046.5, 1318.51, 1567.98, 2093., 2637.02], 0.085, 1.8),
        Chime::Turn => (&GLASS, &[1318.51, 1046.5], 0.16, 1.4),
    };
    let out_gain = volume.clamp(0., 1.) * 0.22;
    let total = gap * notes.len() as f32 + dur + 0.1;
    let n = (total * rate as f32) as usize;
    let mut buf = vec![0f32; n];
    for (i, f) in notes.iter().enumerate() {
        let g = if kind == Chime::Tree {
            if i > 0 { 0.8 } else { 0.95 }
        } else if i > 0 {
            0.55
        } else {
            0.7
        };
        let at = i as f32 * gap;
        for (mult, amp, len) in partials {
            let (peak, life) = (g * amp, dur * len);
            let start = (at * rate as f32) as usize;
            let end = ((at + life) * rate as f32) as usize;
            for (k, s) in buf.iter_mut().enumerate().take(end.min(n)).skip(start) {
                let t = (k - start) as f32 / rate as f32;
                // Exponential ramps, from 0.0001 to the peak in 6 ms, then down to 0.0001 by its life's end
                let env = if t < 0.006 {
                    0.0001 * (peak / 0.0001).powf(t / 0.006)
                } else {
                    peak * (0.0001 / peak).powf(((t - 0.006) / (life - 0.006)).min(1.))
                };
                *s += env * (std::f32::consts::TAU * f * mult * t).sin();
            }
        }
    }
    buf.iter()
        .map(|s| ((s * out_gain).clamp(-1., 1.) * i16::MAX as f32) as i16)
        .collect()
}

/// Plays a chime through the system's player (PipeWire's, PulseAudio's or ALSA's; the Mac's; Windows' own), off the main thread;
/// anything that fails stays quiet.
pub fn chime(kind: Chime, volume: f32) {
    std::thread::spawn(move || {
        let rate = 44_100;
        let pcm = samples(kind, volume, rate);
        let mut wav = Vec::with_capacity(44 + pcm.len() * 2);
        let len = (pcm.len() * 2) as u32;
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + len).to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&rate.to_le_bytes());
        wav.extend_from_slice(&(rate * 2).to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&len.to_le_bytes());
        for s in pcm {
            wav.extend_from_slice(&s.to_le_bytes());
        }
        let f = std::env::temp_dir().join(format!("treefy-chime-{kind:?}-{}.wav", std::process::id()));
        if std::fs::write(&f, wav).is_err() {
            return;
        }
        let players: &[&[&str]] = if cfg!(target_os = "macos") {
            &[&["afplay"]]
        } else if cfg!(windows) {
            &[&["powershell", "-c", "(New-Object Media.SoundPlayer $args[0]).PlaySync()"]]
        } else {
            &[&["pw-play"], &["paplay"], &["aplay", "-q"]]
        };
        for p in players {
            let ok = std::process::Command::new(p[0])
                .args(&p[1..])
                .arg(&f)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .is_ok_and(|s| s.success());
            if ok {
                break;
            }
        }
        let _ = std::fs::remove_file(&f);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chime_rings_as_the_web_app_makes_it() {
        let rate = 8000;
        let code = samples(Chime::Code, 0.6, rate);
        // Two notes 75 ms apart, ringing 1.1 s: about 1.35 s of sound
        assert!((code.len() as f32 / rate as f32 - 1.35).abs() < 0.05);
        // Loud at first, quiet at its end; louder with more volume, never clipping
        let peak = |s: &[i16]| s.iter().map(|x| x.unsigned_abs()).max().unwrap_or(0);
        assert!(peak(&code[..rate as usize / 10]) > 20 * peak(&code[code.len() - 100..]).max(1));
        assert!(peak(&samples(Chime::Code, 1., rate)) > peak(&samples(Chime::Code, 0.3, rate)));
        assert!(peak(&samples(Chime::All, 1., rate)) < i16::MAX as u16);
        assert!(samples(Chime::All, 0.6, rate).len() > samples(Chime::Code, 0.6, rate).len());
    }
}

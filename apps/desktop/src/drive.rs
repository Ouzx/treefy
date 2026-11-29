//! Drives a window by a script, for timing runs and screenshots where no pointer or keyboard reaches (a hidden compositor), as the first
//! slice's TREEFY_BENCH did: `TREEFY_DRIVE="box;type:review;pause:2000;quit"`, run once the project shows. Each step calls what a press
//! or a key calls, and the ones a person waits on print their time, from the step to the frame after the one that drew it:
//!
//!     box            opens the box                                          box opened <ms>
//!     type:<text>    types a query into it, the box's answer read          box answered <ms>
//!     session        opens the review session                               session opened <ms>
//!     write:<text>   writes a note in its composer and sends it            note saved <ms> (the server's copy back)
//!     fold (the session), kind:<must-fix|question|fyi>, sessions (its menu), entry:<id>, pin:<file>:<a>-<b>, suggest, fix:<text>, apply, undo, toast:<text>, mention:<file>:<line>[:<words>], route:<view>[:<file or doc>[:<line or node>]], projects, connect:<folder or link>, settings, help, esc, key:<keystroke>, pause:<ms>, quit

use crate::shell::Root;
use crate::store::Workspace;
use gpui::{App, Entity, Keystroke, Window};
use std::time::{Duration, Instant};

pub fn start(root: Entity<Root>, ws: Entity<Workspace>, window: &mut Window, cx: &mut App) {
    let Ok(script) = std::env::var("TREEFY_DRIVE") else { return };
    let steps: Vec<String> = script.split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let handle = window.window_handle();
    let started = std::rc::Rc::new(std::cell::Cell::new(false));
    cx.observe(&ws, move |ws, cx| {
        if started.get() || ws.read(cx).project.is_none() {
            return;
        }
        started.set(true);
        let (root, steps) = (root.clone(), steps.clone());
        let _ = handle.update(cx, move |_, window, cx| {
            // A moment for the first paint and the reads behind it
            window
                .spawn(cx, async move |cx| {
                    cx.background_executor().timer(Duration::from_millis(600)).await;
                    for step in steps {
                        let ok = cx.update(|window, cx| run(&step, &root, window, cx));
                        let Ok(wait) = ok else { return };
                        if let Some(until) = wait {
                            // Polls each frame until what the step waits on shows, then a frame more: it was drawn
                            let t0 = Instant::now();
                            loop {
                                let done = cx.update(|window, cx| until.0(&root, window, cx)).unwrap_or(true);
                                if done || t0.elapsed() > Duration::from_secs(20) {
                                    break;
                                }
                                cx.background_executor().timer(Duration::from_millis(1)).await;
                            }
                            let (tx, rx) = futures::channel::oneshot::channel();
                            let _ = cx.update(|window, _| {
                                window.on_next_frame(move |window, _| {
                                    window.on_next_frame(move |_, _| {
                                        let _ = tx.send(());
                                    })
                                });
                                window.refresh();
                            });
                            let _ = rx.await;
                            eprintln!("{} {:.1} ms", until.1, until.2.elapsed().as_secs_f64() * 1e3);
                        }
                    }
                })
                .detach();
        });
    })
    .detach();
}

type Until = (Box<dyn Fn(&Entity<Root>, &mut Window, &mut App) -> bool>, &'static str, Instant);

fn run(step: &str, root: &Entity<Root>, window: &mut Window, cx: &mut App) -> Option<Until> {
    let ws = root.read(cx).ws.clone();
    let (cmd, arg) = step.split_once(':').unwrap_or((step, ""));
    let t0 = Instant::now();
    match cmd {
        "box" => {
            ws.update(cx, |w, cx| {
                w.palette = true;
                cx.notify()
            });
            Some((Box::new(|r, _, cx| r.read(cx).palette.read(cx).shown_count() > 0), "box opened", t0))
        }
        "type" => {
            let p = root.read(cx).palette.clone();
            let q = arg.to_string();
            p.update(cx, |p, cx| p.input.update(cx, |i, cx| i.set_text(q, cx)));
            Some((Box::new(|r, _, cx| r.read(cx).palette.read(cx).settled()), "box answered", t0))
        }
        "session" => {
            ws.update(cx, |w, cx| {
                w.session_open = true;
                cx.notify()
            });
            Some((Box::new(|r, _, cx| r.read(cx).session.read(cx).is_open()), "session opened", t0))
        }
        "write" => {
            let s = root.read(cx).session.clone();
            let text = arg.to_string();
            let t2 = text.clone();
            s.update(cx, |s, cx| s.write_and_send(text, window, cx));
            Some((Box::new(move |r, _, cx| r.read(cx).session.read(cx).saved(&t2)), "note saved", t0))
        }
        "toast" => {
            let text = arg.to_string();
            ws.update(cx, |w, cx| w.toast(text, cx));
            None
        }
        "mention" => {
            // A right-click's menu on a place: mention:<file>:<line>[:<words>]
            let mut parts = arg.splitn(3, ':');
            let (file, line) = (
                parts.next().unwrap_or("").to_string(),
                parts.next().and_then(|l| l.parse().ok()).unwrap_or(1),
            );
            let quote = parts.next().map(str::to_string);
            let at = crate::types::Anchor {
                file: Some(file),
                lines: Some((line, line)),
                ..Default::default()
            };
            ws.update(cx, |w, cx| {
                crate::views::session::mention(w, at, quote, gpui::point(gpui::px(600.), gpui::px(300.)), cx)
            });
            None
        }
        "route" => {
            // route:files:<path>[:<line>], route:docs:<doc>[:<node id>]
            let mut parts = arg.splitn(3, ':');
            let view = parts.next().unwrap_or("");
            let file = parts.next().map(str::to_string);
            let rest = parts.next().map(str::to_string);
            let view = crate::store::View::ALL
                .into_iter()
                .find(|v| v.label().eq_ignore_ascii_case(view))
                .unwrap_or_default();
            let docs = view == crate::store::View::Docs;
            ws.update(cx, |w, cx| {
                w.go(
                    crate::store::Route {
                        view,
                        line: rest.as_deref().filter(|_| !docs).and_then(|l| l.parse().ok()),
                        node: rest.filter(|_| docs),
                        doc: file.clone().filter(|_| docs),
                        file: file.filter(|_| !docs),
                        ..Default::default()
                    },
                    cx,
                )
            });
            None
        }
        "entry" => {
            let e = arg.to_string();
            ws.update(cx, |w, cx| w.patch(|r| r.entry = Some(e), cx));
            None
        }
        "pin" => {
            // pin:<file>:<first>-<last>: lines put in the session, as a line number pressed does
            let (file, lines) = arg.rsplit_once(':').unwrap_or((arg, "1-1"));
            let (a, b) = lines.split_once('-').unwrap_or((lines, lines));
            let at = crate::types::Anchor {
                file: Some(file.to_string()),
                lines: Some((a.parse().unwrap_or(1), b.parse().unwrap_or(1))),
                ..Default::default()
            };
            ws.update(cx, |w, cx| w.pin(at, cx));
            None
        }
        "suggest" => {
            let s = root.read(cx).session.clone();
            s.update(cx, |s, cx| s.suggest_now(window, cx));
            None
        }
        "fix" => {
            let s = root.read(cx).session.clone();
            let text = arg.replace("\\n", "\n");
            s.update(cx, |s, cx| s.write_fix(text, cx));
            None
        }
        "apply" => {
            let s = root.read(cx).session.clone();
            s.update(cx, |s, cx| s.apply_first(cx));
            None
        }
        "undo" => {
            ws.update(cx, |w, cx| w.undo(cx));
            None
        }
        "projects" => {
            root.update(cx, |r, cx| r.open_projects(cx));
            None
        }
        "connect" => {
            let c = root.read(cx).connect.clone();
            let to = arg.to_string();
            c.update(cx, |c, cx| c.connect_now(to, cx));
            None
        }
        "kind" => {
            let k = Some(arg.to_string()).filter(|k| !k.is_empty());
            ws.update(cx, |w, cx| {
                w.note_kind = k;
                cx.notify()
            });
            None
        }
        "sessions" => {
            let s = root.read(cx).session.clone();
            s.update(cx, |s, cx| s.toggle_menu(cx));
            None
        }
        "fold" => {
            ws.update(cx, |w, cx| {
                w.session_open = false;
                cx.notify()
            });
            None
        }
        "settings" => {
            ws.update(cx, |w, cx| {
                w.settings = true;
                cx.notify()
            });
            None
        }
        "help" => {
            ws.update(cx, |w, cx| {
                w.help = true;
                cx.notify()
            });
            None
        }
        "esc" | "key" => {
            let k = if cmd == "esc" { "escape".to_string() } else { arg.to_string() };
            if let Ok(k) = Keystroke::parse(Box::leak(k.into_boxed_str())) {
                window.dispatch_keystroke(k, cx);
            }
            None
        }
        "pause" => {
            let ms: u64 = arg.parse().unwrap_or(1000);
            Some((Box::new(move |_, _, _| t0.elapsed() >= Duration::from_millis(ms)), "paused", t0))
        }
        "quit" => {
            cx.quit();
            None
        }
        _ => {
            eprintln!("drive: no step {step}");
            None
        }
    }
}

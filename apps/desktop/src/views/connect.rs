//! The project switcher's list, as the web app's (apps/local/app/ui/Shell.tsx#Projects): each repo the server serves, the one open
//! marked current, each but the first disconnected by its ×; and Connect: a folder's absolute path, a folder picked in the OS's own
//! dialog (Browse…), or a GitHub link, which the server clones with gh first (Cloning…). A refusal shows its reason in place, under the
//! list, and the field stays as typed.

use crate::api::enc;
use crate::input::{InputEvent, TextInput};
use crate::store::{Route, Workspace};
use crate::theme::{self, BASE, MD, RADIUS, SM, Theme, u};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    AppContext, Context, ElementId, Entity, EventEmitter, Focusable, IntoElement, ParentElement, PathPromptOptions, Render, Styled,
    Subscription, Window, div, prelude::FluentBuilder,
};

/// The list asks the switcher to close: a repo was picked or connected, or Escape.
pub struct Close;

impl EventEmitter<Close> for ConnectView {}

pub struct ConnectView {
    ws: Entity<Workspace>,
    input: Entity<TextInput>,
    adding: bool,
    busy: bool,
    error: Option<String>,
    _subs: Vec<Subscription>,
}

impl ConnectView {
    pub fn new(ws: Entity<Workspace>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let input = cx.new(|cx| TextInput::new("/path/to/a/repo or a GitHub link", cx));
        let subs = vec![cx.subscribe_in(&input, window, |this, input, ev: &InputEvent, _, cx| match ev {
            InputEvent::Submit => {
                let to = input.read(cx).text().trim().to_string();
                if !to.is_empty() {
                    this.attach(to, cx)
                }
            }
            InputEvent::Cancel => cx.emit(Close),
            _ => cx.notify(),
        })];
        ConnectView {
            ws,
            input,
            adding: false,
            busy: false,
            error: None,
            _subs: subs,
        }
    }

    /// For a timing run: the form open, a folder or link connected as typing it and Enter do.
    pub fn connect_now(&mut self, to: String, cx: &mut Context<Self>) {
        self.adding = true;
        self.input.update(cx, |i, cx| i.set_text(to.clone(), cx));
        self.attach(to, cx);
    }

    /// Back to the list as it opens: no form, no reason left from before.
    pub fn reset(&mut self) {
        self.adding = false;
        self.error = None;
    }

    /// Opens a repo the server serves, from the Overview.
    fn pick(&mut self, name: String, cx: &mut Context<Self>) {
        cx.emit(Close);
        self.ws.update(cx, |w, cx| {
            if w.name != name {
                w.go(Route::default(), cx);
                w.open(name, cx);
            }
        });
    }

    /// Connects a folder's repo, or a GitHub link's after gh clones it, and opens it; a refusal says why, in place.
    fn attach(&mut self, to: String, cx: &mut Context<Self>) {
        #[derive(serde::Deserialize)]
        struct Named {
            name: String,
        }
        self.busy = true;
        self.error = None;
        cx.notify();
        let me = cx.entity().downgrade();
        self.ws.update(cx, |w, cx| {
            w.fetch(
                cx,
                move |s| {
                    let n = s.post::<_, Named>("/api/projects", &serde_json::json!({ "path": to }))?;
                    Ok((n.name, s.get::<Vec<String>>("/api/projects")?))
                },
                move |w, r, cx| {
                    let r = match r {
                        Ok((name, names)) => {
                            w.names = names;
                            Ok(name)
                        }
                        Err(e) => Err(e),
                    };
                    cx.notify();
                    // After this update: picking the repo updates the store, which is mid-update here
                    cx.defer(move |cx| {
                        let _ = me.update(cx, |c, cx| {
                            c.busy = false;
                            match r {
                                Ok(name) => {
                                    c.input.update(cx, |i, cx| i.set_text("", cx));
                                    c.adding = false;
                                    c.pick(name, cx)
                                }
                                Err(e) => c.error = Some(e),
                            }
                            cx.notify()
                        });
                    });
                },
            )
        });
    }

    fn disconnect(&mut self, name: String, cx: &mut Context<Self>) {
        self.error = None;
        let me = cx.entity().downgrade();
        let q = format!("/api/projects?name={}", enc(&name));
        self.ws.update(cx, |w, cx| {
            w.fetch(
                cx,
                move |s| s.send::<()>("DELETE", &q, None),
                move |w, r, cx| match r {
                    Ok(()) => {
                        w.names.retain(|n| *n != name);
                        if w.name == name
                            && let Some(first) = w.names.first().cloned()
                        {
                            w.go(Route::default(), cx);
                            w.open(first, cx);
                        }
                        cx.notify()
                    }
                    Err(e) => {
                        let _ = me.update(cx, |c, cx| {
                            c.error = Some(e);
                            cx.notify()
                        });
                    }
                },
            )
        });
    }

    /// Browse…: the OS's own folder dialog; the folder picked is written in the field and connected.
    fn browse(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let pick = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: Some("Connect".into()),
        });
        let me = cx.entity().downgrade();
        window
            .spawn(cx, async move |cx| {
                let picked = pick.await;
                let _ = me.update(cx, |c, cx| match picked {
                    Ok(Ok(Some(mut paths))) => {
                        if let Some(p) = paths.pop() {
                            let p = p.to_string_lossy().into_owned();
                            c.input.update(cx, |i, cx| i.set_text(p.clone(), cx));
                            c.attach(p, cx)
                        }
                    }
                    Ok(Ok(None)) => {}
                    Ok(Err(e)) => {
                        c.error = Some(format!("No folder dialog here: type its path ({e})"));
                        cx.notify()
                    }
                    Err(_) => {}
                });
            })
            .detach();
    }
}

impl Render for ConnectView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let (names, current) = {
            let w = self.ws.read(cx);
            (w.names.clone(), w.name.clone())
        };
        let entity = cx.entity();
        let rows = names.iter().enumerate().map(|(i, n)| {
            let (e1, e2, n1, n2) = (entity.clone(), entity.clone(), n.clone(), n.clone());
            div()
                .flex()
                .items_center()
                .child(
                    btn(ElementId::NamedInteger("project".into(), i as u64), Kind::Row)
                        .on(*n == current)
                        .with(|d| d.flex_1().min_w_0().h(u(36.)).px(u(12.)).gap(u(12.)))
                        .child(ui::avatar(n, 20.))
                        .child(div().flex_1().min_w_0().truncate().text_color(t.fg).child(n.clone()))
                        .when(*n == current, |b| {
                            b.child(div().text_color(t.fg3).text_size(u(MD)).child("current"))
                        })
                        .click(move |_, _, cx| e1.update(cx, |c, cx| c.pick(n1.clone(), cx))),
                )
                .when(i > 0, |d| {
                    d.child(
                        btn(ElementId::NamedInteger("disconnect".into(), i as u64), Kind::Icon)
                            .tip("Disconnect")
                            .with(|d| d.size(u(28.)))
                            .child(icon("x", 14., t.fg3))
                            .click(move |_, _, cx| e2.update(cx, |c, cx| c.disconnect(n2.clone(), cx))),
                    )
                })
        });
        let form = if self.adding {
            let (e1, e2) = (entity.clone(), entity.clone());
            let busy = self.busy;
            let cloning = self.input.read(cx).text().to_lowercase().contains("github.com/");
            let field = div()
                .flex_1()
                .min_w_0()
                .h(u(32.))
                .px(u(12.))
                .flex()
                .items_center()
                .rounded(u(RADIUS - 2.))
                .border_1()
                .border_color(if self.input.focus_handle(cx).is_focused(window) {
                    t.accent
                } else {
                    t.border
                })
                .bg(t.surface)
                .text_size(u(BASE))
                .when(busy, |d| d.opacity(0.6))
                .child(self.input.clone());
            div()
                .flex()
                .gap(u(8.))
                .pt(u(8.))
                .px(u(4.))
                .pb(px2())
                .child(field)
                .child(
                    btn("connect-browse", Kind::Ghost)
                        .disabled(busy)
                        .tip("Pick a folder in your system's dialog")
                        .child("Browse…")
                        .click(move |_, window, cx| e1.update(cx, |c, cx| c.browse(window, cx))),
                )
                .child(
                    btn("connect-go", Kind::Plain)
                        .disabled(busy)
                        .child(if busy {
                            if cloning { "Cloning…" } else { "Connecting…" }
                        } else {
                            "Connect"
                        })
                        .click(move |_, _, cx| {
                            e2.update(cx, |c, cx| {
                                let to = c.input.read(cx).text().trim().to_string();
                                if !to.is_empty() {
                                    c.attach(to, cx)
                                }
                            })
                        }),
                )
                .into_any_element()
        } else {
            let e = entity.clone();
            btn("connect", Kind::Row)
                .with(|d| d.w_full().h(u(36.)).px(u(12.)).gap(u(12.)))
                .child(icon("plus", 14., t.fg2))
                .child(div().text_color(t.fg).child("Connect a folder or a GitHub repo…"))
                .click(move |_, window, cx| {
                    e.update(cx, |c, cx| {
                        c.adding = true;
                        window.focus(&c.input.focus_handle(cx), cx);
                        cx.notify()
                    })
                })
                .into_any_element()
        };
        div()
            .flex()
            .flex_col()
            .child(heading("Projects", &t))
            .children(rows)
            .child(form)
            .when_some(self.error.clone(), |d, e| {
                d.child(div().px(u(12.)).py(u(8.)).text_color(t.red).text_size(u(MD)).child(e))
            })
    }
}

fn heading(text: &str, t: &Theme) -> impl IntoElement {
    div()
        .px(u(12.))
        .pt(u(8.))
        .pb(u(4.))
        .text_size(u(SM))
        .text_color(t.fg3)
        .child(text.to_string())
}

fn px2() -> gpui::Pixels {
    gpui::px(2.)
}

//! A folder a `treefy://` link names that no connected repo holds, asked about first, in a window of its own: any web page can open such
//! a link, and git reads that repo's own config, which can name programs it runs (core.fsmonitor on git status). A repo connected
//! before opens at once (instance.rs#unknown).

use crate::theme::{self, BASE, MD, u};
use crate::ui::{Kind, btn};
use futures::channel::oneshot;
use gpui::{
    App, AppContext, Bounds, ClickEvent, Context, FontWeight, IntoElement, ParentElement, Render, Styled, TitlebarOptions, Window,
    WindowBounds, WindowOptions, div, px, size,
};
use std::path::Path;

pub struct Trust {
    folder: String,
    /// Dropped unanswered when the window closes, which reads as no
    answer: Option<oneshot::Sender<bool>>,
}

/// Asks whether to open the folder a link names: true once Open is pressed; false on Cancel, or when its window closes.
pub fn ask(folder: &Path, cx: &mut App) -> oneshot::Receiver<bool> {
    let (tx, rx) = oneshot::channel();
    let folder = folder.to_string_lossy().into_owned();
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds::centered(None, size(px(560.), px(230.)), cx))),
        titlebar: Some(TitlebarOptions {
            title: Some("treefy".into()),
            ..Default::default()
        }),
        app_id: Some("treefy".into()),
        ..Default::default()
    };
    let _ = cx.open_window(options, move |_, cx| {
        cx.new(|_| Trust {
            folder,
            answer: Some(tx),
        })
    });
    rx
}

impl Trust {
    fn reply(&mut self, yes: bool) {
        if let Some(a) = self.answer.take() {
            let _ = a.send(yes);
        }
    }
}

impl Render for Trust {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        let me = cx.entity();
        let reply = move |yes: bool| {
            let me = me.clone();
            move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
                me.update(cx, |t, _| t.reply(yes));
                window.remove_window();
            }
        };
        div()
            .size_full()
            .bg(t.bg)
            .text_color(t.fg)
            .font_family(theme::SANS)
            .text_size(u(BASE))
            .p(u(20.))
            .flex()
            .flex_col()
            .gap(u(12.))
            .child(div().font_weight(FontWeight::SEMIBOLD).child("Open the folder this link names?"))
            .child(div().font_family(theme::MONO).text_size(u(MD)).child(self.folder.clone()))
            .child(div().text_size(u(MD)).text_color(t.fg2).child(
                "No repo connected yet holds it. treefy runs git there, and git reads that repo's own settings, \
                 which can run programs: open only a folder you trust. Once connected, its links open at once.",
            ))
            .child(
                div()
                    .flex()
                    .justify_end()
                    .gap(u(8.))
                    .child(btn("trust-cancel", Kind::Ghost).small().child("Cancel").click(reply(false)))
                    .child(btn("trust-open", Kind::Primary).small().child("Open").click(reply(true))),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures::executor::block_on;

    #[test]
    fn asks_in_a_window_of_its_own_where_open_says_yes_and_closing_it_says_no() {
        let mut app = crate::harness::app();
        let last = |app: &mut gpui::TestAppContext| {
            app.update(|cx| cx.windows().last().copied())
                .and_then(|w| w.downcast::<Trust>())
                .expect("a window that asks")
        };
        let yes = app.update(|cx| ask(Path::new("/tmp/planted"), cx));
        app.run_until_parked();
        let w = last(&mut app);
        w.update(&mut app, |t, window, _| {
            window.refresh();
            assert_eq!(t.folder, "/tmp/planted");
            t.reply(true);
        })
        .unwrap();
        app.run_until_parked();
        assert_eq!(block_on(yes), Ok(true));
        let no = app.update(|cx| ask(Path::new("/tmp/planted"), cx));
        app.run_until_parked();
        last(&mut app).update(&mut app, |_, window, _| window.remove_window()).unwrap();
        app.run_until_parked();
        assert!(!block_on(no).unwrap_or(false));
    }
}

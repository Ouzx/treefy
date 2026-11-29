//! The changes: a review's code changes as cards, each a hunk with the nodes that explain it, its lines coloured, as the web app's
//! changes pane (apps/local/app/ui/Review.tsx#ChangesPane, apps/local/app/ui/Hunk.tsx). The Review and the Wizard each hold one and
//! tell it what to show. A placeholder until it's built: it lists the changes it's given.

use crate::store::Workspace;
use crate::theme::{self, MD, u};
use gpui::{Context, Entity, IntoElement, ParentElement, Render, SharedString, Styled, Window, div};

/// A change: a hunk of a file, by their indices in the review's files and that file's hunks (-1's file-level change as hunk None).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Change {
    pub file: usize,
    pub hunk: Option<usize>,
}

pub struct ChangesPane {
    pub ws: Entity<Workspace>,
    /// The review entry the changes are of.
    pub entry: Option<String>,
    /// What to show, in order, and what the list is (All changes, a file, a node's).
    pub changes: Vec<Change>,
    pub title: SharedString,
}

impl ChangesPane {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |_, _, cx| cx.notify()).detach();
        ChangesPane {
            ws,
            entry: None,
            changes: vec![],
            title: "".into(),
        }
    }

    /// Shows these changes of an entry's review, under a title.
    pub fn set(&mut self, entry: String, changes: Vec<Change>, title: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.entry = Some(entry);
        self.changes = changes;
        self.title = title.into();
        cx.notify();
    }

    /// Brings a change to the top of the list.
    pub fn scroll_to(&mut self, change: Change, cx: &mut Context<Self>) {
        let _ = change;
        cx.notify();
    }
}

impl Render for ChangesPane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        div()
            .flex_1()
            .p(u(16.))
            .text_color(t.fg3)
            .text_size(u(MD))
            .child(format!("{}: {} changes", self.title, self.changes.len()))
    }
}

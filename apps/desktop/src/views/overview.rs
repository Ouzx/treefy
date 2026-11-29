//! The Overview view: to come, as the web app's (apps/local/app/ui). A placeholder until it's built.

use crate::store::Workspace;
use crate::theme::{self, u};
use gpui::{Context, Entity, IntoElement, ParentElement, Render, Styled, Window, div};

pub struct OverviewView {
    pub ws: Entity<Workspace>,
}

impl OverviewView {
    pub fn new(ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |_, _, cx| cx.notify()).detach();
        OverviewView { ws }
    }
}

impl Render for OverviewView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        div()
            .flex_1()
            .flex()
            .items_center()
            .justify_center()
            .text_color(t.fg3)
            .text_size(u(theme::BASE))
            .child("Overview")
    }
}

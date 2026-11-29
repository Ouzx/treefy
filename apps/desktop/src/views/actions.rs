//! A PR's actions, each asked first in one confirm that says exactly what will change, then a spinner, then a tick or the refusal in
//! place, as the web app's (apps/local/app/ui/Prs.tsx#Confirm, #askMerge, #askRestack, #askCleanup, #askCheckout). A placeholder: the
//! PR atlas's agent builds them; the Overview's inbox calls the same.

use crate::store::Workspace;
use gpui::{Context, Entity, Window};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// Merge when ready: auto-merge on, with the repo's method, for the head seen
    Merge,
    /// Restack a branch whose parent moved on, after a dry run
    Restack,
    /// Clean up merged branches and their worktrees, after a dry run
    Cleanup,
    /// Review an open PR whose branch isn't here, in a worktree, after a dry run
    Checkout,
}

/// Asks for an action on a PR (`pr:<n>` or `branch:<name>`), then runs it.
pub fn ask(action: Action, pr: &str, ws: &Entity<Workspace>, window: &mut Window, cx: &mut gpui::App) {
    let _ = (action, pr, window);
    ws.update(cx, |w, cx: &mut Context<Workspace>| w.toast("Not built yet", cx));
}

//! A PR's actions, each asked first in one confirm that says exactly what will change, then a spinner, then a tick or the refusal in
//! place, as the web app's (apps/local/app/ui/Prs.tsx#Confirm, #askMerge, #askRestack, #askCleanup, #askCheckout). A restack, a clean up
//! and a checkout ask the server for a dry run first, and the confirm runs exactly that, by its tag; a merge turns auto-merge on for the
//! head seen. Each runs through `Workspace::act`. The PR atlas's card and header call `ask`, and the Overview's inbox calls the same.

use crate::shell::Dismiss;
use crate::store::{Route, View, Workspace};
use crate::theme::{self, BASE, LG, MD, RADIUS_L, RADIUS_S, SM, u};
use crate::types::{Pr, Project};
use crate::ui::{self, Kind, btn, icon};
use gpui::{
    Animation, AnimationExt, App, AppContext, BoxShadow, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight,
    InteractiveElement, IntoElement, ParentElement, Render, SpringAnimation, StatefulInteractiveElement, Styled, Task, Transformation,
    Window, div, percentage, point, prelude::FluentBuilder, px, relative, svg,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// Merge when ready: auto-merge on, with the repo's method, for the head seen
    Merge,
    /// Restack a branch whose parent moved on, after a dry run
    Restack,
    /// Clean up merged branches and their worktrees, after a dry run; for one merged PR's branch, or, with no PR named, every one
    Cleanup,
    /// Review an open PR whose branch isn't here, in a worktree, after a dry run
    Checkout,
}

/// A piece of a confirm's line: words, a name in bold, code in mono.
#[derive(Clone, Debug, PartialEq)]
pub enum Bit {
    Plain(String),
    Bold(String),
    Mono(String),
}

/// A line of what will change; a faint one says what stays.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub bits: Vec<Bit>,
    pub faint: bool,
}

fn line(bits: Vec<Bit>) -> Line {
    Line { bits, faint: false }
}
fn plain(s: impl Into<String>) -> Bit {
    Bit::Plain(s.into())
}
fn bold(s: impl Into<String>) -> Bit {
    Bit::Bold(s.into())
}
fn mono(s: impl Into<String>) -> Bit {
    Bit::Mono(s.into())
}

/// What pressing the confirm's button runs, and how its answer reads.
#[derive(Clone, Debug, PartialEq)]
enum Run {
    Merge { number: u64, method: String, sha: String },
    Restack { branch: String, tag: String },
    Cleanup { only: Option<Vec<String>>, tag: String },
    Checkout { number: u64, tag: String },
}

/// What a confirm asks: what will change, exactly, the button's words, and what pressing it runs; why it can't run, when it can't.
#[derive(Clone, Debug, PartialEq)]
pub struct Ask {
    pub title: String,
    pub lines: Vec<Line>,
    pub note: Option<String>,
    /// Why it can't run now: the button stays off.
    pub blocked: Option<String>,
    pub go: String,
    /// It removes something: Cancel takes Enter, so Enter doesn't press it.
    pub danger: bool,
    run: Run,
}

#[derive(Deserialize)]
struct Step {
    branch: String,
    on: String,
    worktree: Option<String>,
    #[serde(default)]
    moves: Vec<String>,
}
#[derive(Deserialize)]
struct RestackPlan {
    onto: String,
    steps: Vec<Step>,
    #[serde(default)]
    dirty: Vec<String>,
}
#[derive(Deserialize, Clone)]
struct Remove {
    branch: String,
    pr: u64,
    worktree: Option<String>,
}
#[derive(Deserialize)]
struct Kept {
    branch: String,
    pr: u64,
    why: String,
}
#[derive(Deserialize)]
struct CleanPlan {
    remove: Vec<Remove>,
    #[serde(default)]
    kept: Vec<Kept>,
}
#[derive(Deserialize)]
struct CheckoutPlan {
    branch: String,
    path: String,
    #[serde(default)]
    ignore: bool,
}
#[derive(Deserialize)]
struct Stopped {
    branch: String,
    on: Option<String>,
    #[serde(default)]
    files: Vec<String>,
    error: Option<String>,
}
#[derive(Deserialize)]
struct Restacked {
    done: Vec<String>,
    stopped: Option<Stopped>,
}
#[derive(Deserialize)]
struct Cleaned {
    removed: Vec<Remove>,
    stopped: Option<Stopped>,
}

/// How each method merges, in a sentence.
fn way(method: &str) -> &'static str {
    super::prs::way(method)
}

/// The confirm for a merge: the PR, into what, by which method, for which head; what stands in its way.
fn merge_ask(p: &Pr, method: &str) -> Option<Ask> {
    let (number, sha) = (p.number?, p.sha.clone()?);
    let mut lines = vec![
        line(vec![
            plain("GitHub merges "),
            bold(format!("#{number} {}", p.title)),
            plain(" into "),
            mono(p.base.clone()),
            plain(format!(
                " with {}, once its checks pass and its reviews are in; if they already are, at once.",
                way(method)
            )),
        ]),
        line(vec![
            plain("Only the head you saw, "),
            mono(sha[..sha.len().min(7)].to_string()),
            plain(": a push after it stops the merge."),
        ]),
    ];
    if p.checks.as_ref().is_some_and(|c| c.state == "fail") {
        lines.push(line(vec![plain("Its checks are failing now: GitHub waits until they pass.")]));
    }
    if p.merge.as_deref() == Some("conflicts") {
        lines.push(line(vec![plain(
            "It conflicts with its base: GitHub can't merge it until that's fixed.",
        )]));
    }
    Some(Ask {
        title: format!("Merge #{number} when it's ready?"),
        lines,
        note: Some(format!("Runs gh pr merge {number} --auto --{method}.")),
        blocked: None,
        go: "Merge when ready".into(),
        danger: false,
        run: Run::Merge {
            number,
            method: method.into(),
            sha,
        },
    })
}

/// The confirm for a restack: each rebase it runs, where, and the branches that move with each; a worktree with uncommitted changes
/// holds it.
fn restack_ask(p: &Pr, plan: RestackPlan, tag: String) -> Ask {
    Ask {
        title: format!("Restack {} onto {}?", p.head, plan.onto),
        lines: plan
            .steps
            .iter()
            .map(|s| {
                let mut bits = vec![
                    plain("Rebase "),
                    bold(s.branch.clone()),
                    plain(" onto "),
                    mono(s.on.clone()),
                    plain("'s new tip"),
                ];
                if !s.moves.is_empty() {
                    bits.extend([plain(", and move "), bold(s.moves.join(", ")), plain(" with it")]);
                }
                bits.push(plain(", in "));
                bits.push(match &s.worktree {
                    Some(w) => mono(w.clone()),
                    None => plain("a worktree made for it, removed after"),
                });
                bits.push(plain("."));
                line(bits)
            })
            .collect(),
        note: Some(
            "Runs git rebase --update-refs at each step, replaying every commit the branch holds past where it met the one below; a \
             conflict stops it, the rebase undone. Nothing is pushed: the PRs keep their commits on GitHub until you push."
                .into(),
        ),
        blocked: (!plan.dirty.is_empty()).then(|| format!("Uncommitted changes in {}: commit or stash them first.", plan.dirty.join(", "))),
        go: "Restack".into(),
        danger: false,
        run: Run::Restack {
            branch: p.head.clone(),
            tag,
        },
    }
}

/// The confirm for a clean up: each branch it deletes and its worktree, and each merged one it keeps, with why.
fn cleanup_ask(only: Option<Vec<String>>, plan: CleanPlan, tag: String) -> Ask {
    let n = plan.remove.len();
    let mut lines: Vec<Line> = plan
        .remove
        .iter()
        .map(|r| {
            let mut bits = vec![plain("Delete "), bold(r.branch.clone()), plain(format!(", merged in #{}", r.pr))];
            if let Some(w) = &r.worktree {
                bits.extend([plain(", and remove its worktree "), mono(w.clone())]);
            }
            bits.push(plain("."));
            line(bits)
        })
        .collect();
    lines.extend(plan.kept.iter().map(|k| Line {
        bits: vec![plain(format!("Keep {} (#{}): {}.", k.branch, k.pr, k.why))],
        faint: true,
    }));
    Ask {
        title: match &only {
            Some(o) => format!("Delete {}?", o.first().cloned().unwrap_or_default()),
            None => "Clean up the merged branches?".into(),
        },
        lines,
        note: Some(
            "Runs git worktree remove, which takes only a clean worktree, then git branch -D. Nothing is pushed: the branches on GitHub \
             stay."
                .into(),
        ),
        blocked: (n == 0).then(|| "Nothing to delete.".into()),
        go: if n == 1 {
            format!("Delete {}", plan.remove[0].branch)
        } else {
            format!("Delete {n} branches")
        },
        danger: true,
        run: Run::Cleanup { only, tag },
    }
}

/// The confirm for a checkout: where, on which branch, and the one line git's exclude file gains.
fn checkout_ask(p: &Pr, plan: CheckoutPlan, tag: String) -> Option<Ask> {
    let number = p.number?;
    let mut lines = vec![line(vec![
        plain("Check out "),
        bold(format!("#{number} {}", p.title)),
        plain(format!(
            "{} on its branch ",
            p.author.as_ref().map(|a| format!(", by {a},")).unwrap_or_default()
        )),
        mono(plan.branch.clone()),
        plain(", into a new worktree "),
        mono(plan.path.clone()),
        plain("."),
    ])];
    if plan.ignore {
        lines.push(line(vec![
            plain("Add "),
            mono("/worktrees/"),
            plain(" to the repo's own "),
            mono(".git/info/exclude"),
            plain(", so git ignores that folder there; nothing tracked changes."),
        ]));
    }
    Some(Ask {
        title: format!("Review #{number} in a worktree?"),
        lines,
        note: Some(format!(
            "Runs gh pr checkout {number} --worktree {}. Once it merges, its card offers to remove it.",
            plan.path
        )),
        blocked: None,
        go: "Check out and review".into(),
        danger: false,
        run: Run::Checkout { number, tag },
    })
}

/// Asks for an action on a PR (`pr:<n>` or `branch:<name>`; for a clean up, "" means every merged branch), then runs it.
pub fn ask(action: Action, pr: &str, ws: &Entity<Workspace>, window: &mut Window, cx: &mut App) {
    let _ = window;
    let w = ws.read(cx);
    let Some(g) = w.prs.clone() else {
        return ws.update(cx, |w, cx| w.toast("The PRs aren't read yet", cx));
    };
    let p = g.prs.iter().find(|x| x.id == pr).cloned();
    let show = |ws: &Entity<Workspace>, a: Ask, cx: &mut App| {
        let wsc = ws.clone();
        let view = cx.new(|cx| Confirm::new(a, wsc, cx));
        ws.update(cx, |w, cx| {
            w.asking = Some(view.into());
            cx.notify()
        });
    };
    let dry =
        |ws: &Entity<Workspace>, name: &'static str, input: Value, cx: &mut App, then: Box<dyn FnOnce(Value, String) -> Option<Ask>>| {
            let mut body = input;
            body["dry"] = json!(true);
            let ws2 = ws.clone();
            ws.update(cx, |w, cx| {
                w.act(name, body, cx, move |w, r, cx| match r {
                    Ok(v) => {
                        let tag = v.get("tag").and_then(Value::as_str).unwrap_or_default().to_string();
                        let plan = v.get("plan").cloned().unwrap_or(Value::Null);
                        match then(plan, tag) {
                            Some(a) => {
                                let view = cx.new(|cx| Confirm::new(a, ws2, cx));
                                w.asking = Some(view.into());
                                cx.notify();
                            }
                            None => w.toast("The server's plan didn't read", cx),
                        }
                    }
                    Err(e) => w.toast(e, cx),
                })
            });
        };
    match (action, p) {
        (Action::Merge, Some(p)) => match g.method.as_deref().and_then(|m| merge_ask(&p, m)) {
            Some(a) => show(ws, a, cx),
            None => ws.update(cx, |w, cx| w.toast("Only an open PR with a head on GitHub merges when ready", cx)),
        },
        (Action::Restack, Some(p)) => {
            let p2 = p.clone();
            dry(
                ws,
                "restack",
                json!({ "branch": p.head }),
                cx,
                Box::new(move |plan, tag| serde_json::from_value(plan).ok().map(|x| restack_ask(&p2, x, tag))),
            )
        }
        (Action::Cleanup, p) => {
            let only = p.map(|p| vec![p.head]);
            let input = match &only {
                Some(o) => json!({ "only": o }),
                None => json!({}),
            };
            dry(
                ws,
                "cleanup",
                input,
                cx,
                Box::new(move |plan, tag| serde_json::from_value(plan).ok().map(|x| cleanup_ask(only, x, tag))),
            )
        }
        (Action::Checkout, Some(p)) => {
            let p2 = p.clone();
            dry(
                ws,
                "checkout",
                json!({ "number": p.number }),
                cx,
                Box::new(move |plan, tag| serde_json::from_value(plan).ok().and_then(|x| checkout_ask(&p2, x, tag))),
            )
        }
        (_, None) => ws.update(cx, |w, cx| w.toast(format!("No PR {pr} here"), cx)),
    }
}

/// After a restack or a clean up: the PRs read again, the project too, and the reviews of the branches that moved.
fn after(w: &mut Workspace, moved: &[String], cx: &mut Context<Workspace>) {
    w.load_prs(true, cx);
    w.reviews
        .retain(|k, _| !moved.iter().any(|b| k.strip_prefix("branch:") == Some(b.as_str())));
    let path = format!("/api/project?{}", crate::api::of(&w.name));
    w.kept::<Project>(path, true, cx, |this, p, cx| {
        this.project = Some(std::sync::Arc::new(p));
        cx.notify();
    });
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum State {
    Ask,
    Busy,
    Done,
    Closing,
}

/// The confirm every action on the PRs goes through: what will change, then a press; its progress, its refusal in place, a tick when
/// done, then it closes.
pub struct Confirm {
    ws: Entity<Workspace>,
    pub ask: Ask,
    state: State,
    error: Option<(String, u64)>,
    focus: FocusHandle,
    focused: bool,
    tasks: Vec<Task<()>>,
}

impl Confirm {
    fn new(ask: Ask, ws: Entity<Workspace>, cx: &mut Context<Self>) -> Self {
        Confirm {
            ws,
            ask,
            state: State::Ask,
            error: None,
            focus: cx.focus_handle(),
            focused: false,
            tasks: vec![],
        }
    }

    fn close(&mut self, cx: &mut Context<Self>) {
        if self.state == State::Busy || self.state == State::Closing {
            return;
        }
        self.state = State::Closing;
        let me = cx.entity().downgrade();
        let ws = self.ws.clone();
        self.tasks.push(cx.spawn(async move |_, cx| {
            cx.background_executor().timer(Duration::from_millis(150)).await;
            let _ = ws.update(cx, |w, cx| {
                if w.asking.as_ref().map(|a| a.entity_id()) == me.upgrade().map(|m| m.entity_id()) {
                    w.asking = None;
                    cx.notify();
                }
            });
        }));
        cx.notify();
    }

    pub fn press(&mut self, cx: &mut Context<Self>) {
        if self.state != State::Ask || self.ask.blocked.is_some() {
            return;
        }
        self.state = State::Busy;
        self.error = None;
        cx.notify();
        let me = cx.entity().downgrade();
        let run = self.ask.run.clone();
        let (name, input): (&'static str, Value) = match &run {
            Run::Merge { number, method, sha } => ("merge", json!({ "number": number, "method": method, "sha": sha })),
            Run::Restack { branch, tag } => ("restack", json!({ "branch": branch, "tag": tag })),
            Run::Cleanup { only, tag } => (
                "cleanup",
                match only {
                    Some(o) => json!({ "only": o, "tag": tag }),
                    None => json!({ "tag": tag }),
                },
            ),
            Run::Checkout { number, tag } => ("checkout", json!({ "number": number, "tag": tag })),
        };
        self.ws.update(cx, |w, cx| {
            w.act(name, input, cx, move |w, r, cx| {
                // Resolves what to say once done, or why it was refused, which shows in place
                let said: Result<String, String> = match (run, r) {
                    (_, Err(e)) => Err(e),
                    (Run::Merge { number, .. }, Ok(v)) => {
                        w.load_prs(true, cx);
                        Ok(v.get("said")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                            .map_or_else(|| format!("Auto-merge is on for #{number}"), str::to_string))
                    }
                    (Run::Restack { .. }, Ok(v)) => match serde_json::from_value::<Restacked>(v) {
                        Ok(r) => {
                            after(w, &r.done, cx);
                            match r.stopped {
                                Some(s) => Err(format!(
                                    "{}{} {}, so it stays as it was.",
                                    if r.done.is_empty() {
                                        String::new()
                                    } else {
                                        format!("Restacked {}; ", r.done.join(", "))
                                    },
                                    s.branch,
                                    if s.files.is_empty() {
                                        format!("couldn't be rebased: {}", s.error.unwrap_or_default())
                                    } else {
                                        format!("conflicts with {} in {}", s.on.unwrap_or_default(), s.files.join(", "))
                                    }
                                )),
                                None => Ok(format!("Restacked {}: nothing pushed", r.done.join(", "))),
                            }
                        }
                        Err(e) => Err(e.to_string()),
                    },
                    (Run::Cleanup { .. }, Ok(v)) => match serde_json::from_value::<Cleaned>(v) {
                        Ok(r) => {
                            let gone: Vec<String> = r.removed.iter().map(|x| x.branch.clone()).collect();
                            after(w, &gone, cx);
                            match r.stopped {
                                Some(s) => Err(format!(
                                    "{}{} stays: {}",
                                    if gone.is_empty() {
                                        String::new()
                                    } else {
                                        format!("Deleted {}; ", gone.join(", "))
                                    },
                                    s.branch,
                                    s.error.unwrap_or_default()
                                )),
                                None => Ok(format!("Deleted {}: nothing pushed", gone.join(", "))),
                            }
                        }
                        Err(e) => Err(e.to_string()),
                    },
                    (Run::Checkout { number, .. }, Ok(v)) => {
                        let entry = v.get("entry").and_then(Value::as_str).unwrap_or_default().to_string();
                        let path = v.get("path").and_then(Value::as_str).unwrap_or_default().to_string();
                        after(w, &[], cx);
                        w.go(
                            Route {
                                view: View::Review,
                                entry: Some(entry),
                                ..Default::default()
                            },
                            cx,
                        );
                        Ok(format!("Checked out #{number} in {path}"))
                    }
                };
                if let Ok(s) = &said {
                    w.toast(s.clone(), cx);
                }
                if let Some(me) = me.upgrade() {
                    me.update(cx, |c, cx| c.done(said, cx));
                }
            })
        });
    }

    fn done(&mut self, said: Result<String, String>, cx: &mut Context<Self>) {
        match said {
            Ok(_) => {
                self.state = State::Done;
                self.tasks.push(cx.spawn(async move |this, cx| {
                    cx.background_executor().timer(Duration::from_millis(700)).await;
                    this.update(cx, |c, cx| c.close(cx)).ok();
                }));
            }
            Err(e) => {
                self.state = State::Ask;
                let n = self.error.as_ref().map_or(0, |x| x.1) + 1;
                self.error = Some((e, n));
            }
        }
        cx.notify();
    }
}

impl Focusable for Confirm {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for Confirm {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        if !self.focused {
            self.focused = true;
            window.focus(&self.focus, cx);
        }
        let a = self.ask.clone();
        let state = self.state;
        let me = cx.entity();
        let (m1, m2, m3) = (me.clone(), me.clone(), me.clone());
        let closing = state == State::Closing;
        // A line as one paragraph that wraps: names in the text's own colour and weight, code in mono
        let bits = |l: &Line| {
            let base = if l.faint { t.fg3 } else { t.fg2 };
            let mut text = String::new();
            let runs: Vec<gpui::TextRun> = l
                .bits
                .iter()
                .map(|x| {
                    let (s, font, color) = match x {
                        Bit::Plain(s) => (s, gpui::font(theme::SANS), base),
                        Bit::Bold(s) => (
                            s,
                            gpui::Font {
                                weight: FontWeight::SEMIBOLD,
                                ..gpui::font(theme::SANS)
                            },
                            t.fg,
                        ),
                        Bit::Mono(s) => (s, gpui::font(theme::MONO), base),
                    };
                    text.push_str(s);
                    gpui::TextRun {
                        len: s.len(),
                        font,
                        color,
                        background_color: None,
                        underline: None,
                        strikethrough: None,
                    }
                })
                .filter(|r| r.len > 0)
                .collect();
            div().min_w_0().child(gpui::StyledText::new(text).with_runs(runs))
        };
        let list = div()
            .flex()
            .flex_col()
            .gap(u(8.))
            .pt(u(16.))
            .pr(u(20.))
            .pb(px(2.))
            .pl(u(24.))
            .text_size(u(BASE))
            .line_height(relative(1.5))
            .children(a.lines.iter().enumerate().map(|(i, l)| {
                // Each line rises in, a beat after the one before
                div()
                    .flex()
                    .gap(u(8.))
                    .child(div().mt(u(9.)).size(u(5.)).flex_none().rounded_full().bg(t.fg3))
                    .child(bits(l).flex_1())
                    .with_animation(
                        ElementId::NamedInteger("pask-line".into(), i as u64),
                        Animation::new(Duration::from_millis(350 + 40 * i as u64)),
                        move |el, p| {
                            let k = ((p * (350. + 40. * i as f32) - 40. * i as f32) / 350.).clamp(0., 1.);
                            let e = 1. - (1. - k).powi(3);
                            el.opacity(e).mt(u(4. * (1. - e)))
                        },
                    )
            }));
        let no = |text: String, shake: Option<u64>| {
            let el = div()
                .mx(u(20.))
                .mt(u(12.))
                .px(u(12.))
                .py(u(8.))
                .rounded(u(RADIUS_S))
                .bg(t.red_soft)
                .text_color(t.red)
                .text_size(u(MD))
                .child(text);
            match shake {
                // A refusal shakes in place
                Some(n) => el
                    .with_animation(
                        ElementId::NamedInteger("pask-shake".into(), n),
                        Animation::new(Duration::from_millis(280)),
                        |el, p| {
                            let x = if p < 0.25 {
                                24. * p
                            } else if p < 0.5 {
                                6. - 48. * (p - 0.25)
                            } else if p < 0.75 {
                                -6. + 36. * (p - 0.5)
                            } else {
                                3. - 12. * (p - 0.75)
                            };
                            el.ml(u(20. + x)).mr(u(20. - x))
                        },
                    )
                    .into_any_element(),
                None => el.into_any_element(),
            }
        };
        let go_label = a.go.clone();
        let go = btn("pask-go", if a.danger { Kind::Danger } else { Kind::Primary })
            .small()
            .disabled(a.blocked.is_some() || (state != State::Ask && state != State::Done))
            .when(state == State::Busy, |b| {
                b.child(
                    svg()
                        .data(SPIN.as_bytes())
                        .size(u(12.))
                        .text_color(if a.danger { gpui::white() } else { t.bg })
                        .with_animation("pask-spin", Animation::new(Duration::from_millis(700)).repeat(), |s, p| {
                            s.with_transformation(Transformation::rotate(percentage(p)))
                        }),
                )
            })
            .when(state == State::Done, |b| {
                b.child(
                    div()
                        .flex()
                        .items_center()
                        .child(icon("check", 14., if a.danger { gpui::white() } else { t.bg }))
                        .with_spring("pask-tick", SpringAnimation::new(theme::SPRING).to(1.).from(0.), |el, p| {
                            el.opacity(p.clamp(0., 1.))
                        }),
                )
            })
            .child(go_label)
            .click(move |_, _, cx| m1.update(cx, |c, cx| c.press(cx)));
        let modal = ui::panel(&t)
            .id("pask")
            .occlude()
            .on_click(|_, _, cx| cx.stop_propagation())
            .w(u(560.))
            .max_w(relative(1.))
            .rounded(u(RADIUS_L))
            .overflow_hidden()
            .flex()
            .flex_col()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(u(12.))
                    .px(u(20.))
                    .py(u(16.))
                    .border_b_1()
                    .border_color(t.border)
                    .child(
                        div()
                            .flex_1()
                            .text_size(u(LG))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(a.title.clone()),
                    )
                    .child(ui::kbd("esc", &t)),
            )
            .child(list)
            .when_some(a.note.clone(), |d, n| {
                d.child(
                    div()
                        .mx(u(20.))
                        .mt(u(8.))
                        .font_family(theme::MONO)
                        .text_size(u(SM))
                        .text_color(t.fg3)
                        .child(n),
                )
            })
            .when_some(a.blocked.clone(), |d, b| d.child(no(b, None)))
            .when_some(self.error.clone(), |d, (e, n)| d.child(no(e, Some(n))))
            .child(
                div()
                    .flex()
                    .justify_end()
                    .gap(u(8.))
                    .px(u(20.))
                    .py(u(16.))
                    .child(
                        btn("pask-cancel", Kind::Ghost)
                            .small()
                            .disabled(state != State::Ask)
                            .child("Cancel")
                            .click(move |_, _, cx| m2.update(cx, |c, cx| c.close(cx))),
                    )
                    .child(go),
            );
        let shadow = vec![BoxShadow {
            color: t.shadow3,
            offset: point(px(0.), u(24.)),
            blur_radius: u(60.),
            spread_radius: px(0.),
            inset: false,
        }];
        gpui::deferred(
            div()
                .id("pask-scrim")
                .key_context("Confirm")
                .track_focus(&self.focus)
                .on_action(cx.listener(|c, _: &Dismiss, _, cx| c.close(cx)))
                .on_key_down(cx.listener(|c, e: &gpui::KeyDownEvent, _, cx| {
                    if e.keystroke.key == "enter" {
                        // Enter presses the button that has the focus: Cancel when it removes something
                        if c.ask.danger { c.close(cx) } else { c.press(cx) }
                    }
                }))
                .absolute()
                .inset_0()
                .occlude()
                .bg(t.scrim)
                .flex()
                .justify_center()
                .items_start()
                .pt(relative(0.12))
                .px(u(16.))
                .on_mouse_down(gpui::MouseButton::Left, move |_, _, cx| {
                    m3.update(cx, |c, cx| {
                        if c.state == State::Ask {
                            c.close(cx)
                        }
                    })
                })
                .child(
                    div().shadow(shadow).rounded(u(RADIUS_L)).child(modal).with_spring(
                        ElementId::Name(if closing { "pask-out" } else { "pask-in" }.into()),
                        SpringAnimation::new(theme::SPRING)
                            .to(if closing { 0. } else { 1. })
                            .from(if closing { 1. } else { 0. }),
                        |el, p| el.opacity(p.clamp(0., 1.)).mt(u(-6. * (1. - p))),
                    ),
                )
                .with_spring(
                    ElementId::Name(if closing { "pask-scrim-out" } else { "pask-scrim-in" }.into()),
                    SpringAnimation::new(theme::SNAP)
                        .to(if closing { 0. } else { 1. })
                        .from(if closing { 1. } else { 0. }),
                    |el, p| el.opacity(p.clamp(0., 1.)),
                ),
        )
        .with_priority(3)
    }
}

const SPIN: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="#000" stroke-width="2"><path d="M6 1a5 5 0 1 1-5 5"/></svg>"##;

#[cfg(test)]
mod tests {
    use super::*;

    fn pr(json: &str) -> Pr {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn a_merge_asks_for_the_head_seen_with_the_repos_method_and_says_what_stands_in_its_way() {
        let x = pr(
            r#"{"id":"pr:7","number":7,"title":"Send","state":"open","base":"main","head":"wt/send","created":"x","sha":"0123456789ab","checks":{"state":"fail","pass":0,"fail":1,"pending":0},"merge":"conflicts"}"#,
        );
        let a = merge_ask(&x, "squash").unwrap();
        assert_eq!(a.title, "Merge #7 when it's ready?");
        assert_eq!(a.note.as_deref(), Some("Runs gh pr merge 7 --auto --squash."));
        assert_eq!(a.lines.len(), 4);
        assert!(a.lines[1].bits.contains(&mono("0123456")));
        assert_eq!(a.go, "Merge when ready");
        // No head on GitHub, nothing to merge
        assert!(merge_ask(&Pr { sha: None, ..x }, "merge").is_none());
    }

    #[test]
    fn a_restack_names_each_rebase_and_holds_for_uncommitted_changes() {
        let x = pr(r#"{"id":"branch:b","title":"b","state":"local","base":"a","head":"b","created":"x"}"#);
        let plan: RestackPlan = serde_json::from_value(json!({
            "onto": "a",
            "steps": [{ "branch": "b", "on": "a", "from": "f", "moves": ["c"] }, { "branch": "d", "on": "b", "from": "g", "worktree": "/w", "moves": [] }],
            "dirty": ["/w"]
        }))
        .unwrap();
        let a = restack_ask(&x, plan, "T".into());
        assert_eq!(a.title, "Restack b onto a?");
        assert_eq!(
            a.lines[0].bits,
            vec![
                plain("Rebase "),
                bold("b"),
                plain(" onto "),
                mono("a"),
                plain("'s new tip"),
                plain(", and move "),
                bold("c"),
                plain(" with it"),
                plain(", in "),
                plain("a worktree made for it, removed after"),
                plain(".")
            ]
        );
        assert!(a.lines[1].bits.contains(&mono("/w")));
        assert_eq!(a.blocked.as_deref(), Some("Uncommitted changes in /w: commit or stash them first."));
        assert_eq!(
            a.run,
            Run::Restack {
                branch: "b".into(),
                tag: "T".into()
            }
        );
    }

    #[test]
    fn a_clean_up_lists_what_goes_and_what_stays_and_asks_as_a_danger() {
        let plan: CleanPlan = serde_json::from_value(json!({
            "remove": [{ "branch": "x", "pr": 3, "worktree": "/wt/x" }],
            "kept": [{ "branch": "y", "pr": 4, "why": "it has commits GitHub doesn't" }]
        }))
        .unwrap();
        let a = cleanup_ask(Some(vec!["x".into()]), plan, "T".into());
        assert_eq!(a.title, "Delete x?");
        assert_eq!(a.go, "Delete x");
        assert!(a.danger);
        assert!(a.lines[1].faint);
        assert_eq!(a.lines[1].bits, vec![plain("Keep y (#4): it has commits GitHub doesn't.")]);
        let none = cleanup_ask(
            None,
            serde_json::from_value(json!({ "remove": [], "kept": [] })).unwrap(),
            "T".into(),
        );
        assert_eq!(
            (none.title.as_str(), none.go.as_str(), none.blocked.as_deref()),
            ("Clean up the merged branches?", "Delete 0 branches", Some("Nothing to delete."))
        );
    }

    #[test]
    fn a_checkout_says_where_and_what_git_ignores() {
        let x = pr(r#"{"id":"pr:9","number":9,"title":"Nine","state":"open","base":"main","head":"n","author":"ann","created":"x"}"#);
        let a = checkout_ask(
            &x,
            serde_json::from_value(json!({ "number": 9, "branch": "n", "path": "worktrees/wt-r-pr-9", "ignore": true })).unwrap(),
            "T".into(),
        )
        .unwrap();
        assert_eq!(a.title, "Review #9 in a worktree?");
        assert_eq!(a.lines.len(), 2);
        assert!(a.lines[0].bits.contains(&plain(", by ann, on its branch ")));
        assert_eq!(
            a.note.as_deref(),
            Some("Runs gh pr checkout 9 --worktree worktrees/wt-r-pr-9. Once it merges, its card offers to remove it.")
        );
    }
}

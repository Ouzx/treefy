//! Each move's time, as the web app's ?perf (apps/local/app/lib/perf.ts, apps/local/app/ui/Perf.tsx): a corner showing each move against
//! 100 ms (a route change: a view, a review, a file), from its input to the paint once the window settled on it: no read it made
//! still out, nothing it shows still changing. On with the setting, or TREEFY_PERF=1.

use crate::store::{Route, View};
use crate::theme::{self, MONO, SM, Theme, u};
use gpui::{BoxShadow, FontWeight, IntoElement, ParentElement, Styled, div, point, prelude::FluentBuilder, px, relative};
use std::time::Instant;

/// A move: what it showed, its time in ms from its input to the paint once the window settled on it; cut, when it ended unsettled.
#[derive(Clone, Debug, PartialEq)]
pub struct Move {
    pub what: String,
    pub ms: f64,
    pub cut: bool,
}

/// A move still going after this long ends there.
const LONGEST: f64 = 5000.;

struct Open {
    what: String,
    at: f64,
    quiet: u32,
    since: f64,
}

/// Times moves, one at a time. A move starts at its input; each frame then asks whether the app read or redrew since the last one,
/// and the move ends at the first of two frames in a row with neither, whose paint showed all it did. The next move cuts an open one
/// short, and one still going after five seconds ends there.
#[derive(Default)]
pub struct Moves {
    open: Option<Open>,
    /// Reads out now
    pub reads: i64,
    stirred: bool,
}

impl Moves {
    pub fn start(&mut self, what: String, at: f64) -> Option<Move> {
        let cut = self.open.take().map(|o| Move {
            what: o.what,
            ms: at - o.at,
            cut: true,
        });
        self.open = Some(Open {
            what,
            at,
            quiet: 0,
            since: at,
        });
        self.stirred = false;
        cut
    }

    /// A read starts, 1, or ends, -1 (the app counts its reads itself, api.rs#reads).
    #[cfg(test)]
    pub fn read(&mut self, n: i64) {
        self.reads += n;
        self.stirred = true;
    }

    /// The window changed what it shows.
    pub fn redraw(&mut self) {
        self.stirred = true;
    }

    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    /// A frame starts; a move that ends with it.
    pub fn frame(&mut self, now: f64) -> Option<Move> {
        let o = self.open.as_mut()?;
        if self.reads > 0 || self.stirred {
            o.quiet = 0;
            self.stirred = false;
        } else {
            o.quiet += 1;
            if o.quiet == 1 {
                o.since = now;
            } else {
                let o = self.open.take()?;
                return Some(Move {
                    what: o.what,
                    ms: o.since - o.at,
                    cut: false,
                });
            }
        }
        if now - o.at > LONGEST {
            let o = self.open.take()?;
            return Some(Move {
                what: o.what,
                ms: now - o.at,
                cut: true,
            });
        }
        None
    }
}

/// What a route shows, in a few words: its view, then the most precise thing it names (Perf.tsx#what).
pub fn what(r: &Route) -> String {
    let base = |p: &str| p.rsplit('/').next().unwrap_or(p).to_string();
    let named = r
        .file
        .as_deref()
        .map(base)
        .or_else(|| r.node.as_ref().map(|n| format!("node {n}")))
        .or_else(|| r.doc.as_deref().map(base))
        .or_else(|| r.pr.clone())
        .or_else(|| r.entry.as_ref().map(|e| e.split_once(':').map_or(e.clone(), |x| x.1.to_string())));
    let view = match r.view {
        View::Overview => "overview",
        View::Review => "review",
        View::Wizard => "wizard",
        View::Prs => "prs",
        View::Files => "files",
        View::Docs => "docs",
    };
    match named {
        Some(n) => format!("{view} · {n}"),
        None => view.into(),
    }
}

/// The corner's state: the moves timed, newest first, eight at most; when it started, for its clock.
pub struct Hud {
    pub moves: Moves,
    pub shown: Vec<Move>,
    pub t0: Instant,
    /// The store's count of moves when it was last seen
    pub seen: u64,
}

impl Default for Hud {
    fn default() -> Self {
        Hud {
            moves: Moves::default(),
            shown: vec![],
            t0: Instant::now(),
            seen: 0,
        }
    }
}

impl Hud {
    pub fn now(&self) -> f64 {
        self.t0.elapsed().as_secs_f64() * 1e3
    }

    pub fn push(&mut self, m: Option<Move>) {
        if let Some(m) = m {
            self.shown.insert(0, m);
            self.shown.truncate(8);
        }
    }

    /// The corner, bottom left, over everything, letting the pointer through (.perf-hud).
    pub fn render(&self, t: &Theme) -> impl IntoElement + use<> {
        let t = *t;
        div()
            .absolute()
            .left(u(12.))
            .bottom(u(12.))
            .w(u(300.))
            .px(u(12.))
            .py(u(8.))
            .rounded(u(theme::RADIUS))
            .border_1()
            .border_color(t.border)
            .bg(t.surface)
            .shadow(vec![BoxShadow {
                color: t.shadow2,
                offset: point(px(0.), u(6.)),
                blur_radius: u(18.),
                spread_radius: px(0.),
                inset: false,
            }])
            .text_size(u(SM))
            .line_height(relative(1.6))
            .text_color(t.fg2)
            .child(
                div()
                    .flex()
                    .justify_between()
                    .mb(px(2.))
                    .child(div().text_color(t.fg).font_weight(FontWeight::SEMIBOLD).child("Moves"))
                    .child(div().text_color(t.fg3).child("against 100 ms")),
            )
            .children(self.shown.iter().map(|m| {
                let slow = m.ms > 100.;
                div()
                    .flex()
                    .items_center()
                    .gap(u(8.))
                    .child(div().flex_1().min_w_0().truncate().child(m.what.clone()))
                    .child(
                        div()
                            .relative()
                            .w(u(64.))
                            .h(px(4.))
                            .rounded(px(2.))
                            .bg(t.hover)
                            .child(
                                div()
                                    .absolute()
                                    .left_0()
                                    .top_0()
                                    .bottom_0()
                                    .w(relative((m.ms.min(200.) / 200.) as f32))
                                    .rounded(px(2.))
                                    .bg(if slow { t.red } else { t.green }),
                            )
                            // 100 ms, the bar's middle
                            .child(div().absolute().left(relative(0.5)).top(px(-2.)).bottom(px(-2.)).w(px(1.)).bg(t.fg3)),
                    )
                    .child(
                        div()
                            .w(u(60.))
                            .flex()
                            .justify_end()
                            .font_family(MONO)
                            .text_color(if slow { t.red } else { t.fg })
                            .child(format!("{}{} ms", if m.cut { "≥" } else { "" }, m.ms.round())),
                    )
            }))
            .when(self.shown.is_empty(), |d| d.child(div().text_color(t.fg3).child("Each move shows here.")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mv(what: &str, ms: f64, cut: bool) -> Move {
        Move {
            what: what.into(),
            ms,
            cut,
        }
    }

    #[test]
    fn a_move_ends_at_the_first_of_two_frames_with_no_read_and_no_redraw() {
        let mut t = Moves::default();
        let mut done = vec![];
        let mut f = |t: &mut Moves, now: f64, done: &mut Vec<Move>| done.extend(t.frame(now));
        t.start("files · table.ts".into(), 0.);
        t.redraw();
        f(&mut t, 16., &mut done);
        // The file is read: busy until it comes, and the window draws it
        t.read(1);
        f(&mut t, 32., &mut done);
        f(&mut t, 48., &mut done);
        t.read(-1);
        t.redraw();
        f(&mut t, 64., &mut done);
        f(&mut t, 80., &mut done);
        assert!(done.is_empty());
        f(&mut t, 96., &mut done);
        assert_eq!(done, [mv("files · table.ts", 80., false)]);
        // Nothing more until the next move
        f(&mut t, 112., &mut done);
        t.redraw();
        f(&mut t, 128., &mut done);
        assert_eq!(done.len(), 1);
    }

    #[test]
    fn a_move_that_reads_and_draws_nothing_ends_at_its_first_frame() {
        let mut t = Moves::default();
        let mut done = vec![];
        t.start("review · node 0.1".into(), 100.);
        done.extend(t.frame(110.));
        done.extend(t.frame(126.));
        assert_eq!(done, [mv("review · node 0.1", 10., false)]);
    }

    #[test]
    fn the_next_move_cuts_an_open_one_short_and_one_still_going_after_five_seconds_ends_there() {
        let mut t = Moves::default();
        let mut done = vec![];
        done.extend(t.start("review · wt/huge".into(), 0.));
        t.read(1);
        done.extend(t.frame(16.));
        done.extend(t.start("files · table.ts".into(), 40.));
        t.read(-1);
        done.extend(t.frame(5100.));
        t.read(1);
        done.extend(t.start("overview".into(), 6000.));
        done.extend(t.frame(6016.));
        done.extend(t.frame(11_100.));
        assert_eq!(
            done,
            [
                mv("review · wt/huge", 40., true),
                mv("files · table.ts", 5060., true),
                mv("overview", 5100., true)
            ]
        );
    }

    #[test]
    fn says_what_a_route_shows() {
        let r = Route {
            view: View::Files,
            file: Some("src/table.ts".into()),
            ..Default::default()
        };
        assert_eq!(what(&r), "files · table.ts");
        let r = Route {
            view: View::Review,
            entry: Some("branch:wt/huge".into()),
            ..Default::default()
        };
        assert_eq!(what(&r), "review · wt/huge");
        assert_eq!(what(&Route::default()), "overview");
    }
}

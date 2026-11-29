//! A window: the web app's shell (apps/local/app/ui/Shell.tsx). The top bar holds treefy's mark, the project switcher (each repo the
//! server serves, Connect a folder…, disconnect), the change switcher (each branch, worktree and recent commit), the box's search
//! field, the theme, the settings and the keys; the tabs below it (Overview, Review, Wizard, PRs, Files, Docs), the pill under the one
//! open sliding to the one picked; then the view. The keys reach every view: ⌘/Ctrl+K and / the box, ? the keys, , the settings, N the
//! review session, ⇧L centered, Alt+←/→ back and forward, ⌘/Ctrl+Z undo, Esc closes, g then o/r/w/p/f/d a view, y the next of yours.

use crate::store::{Route, View, Workspace};
use crate::theme::{self, BASE, GLIDE, LG, MD, RADIUS_S, SM, Theme, u};
use crate::ui::{self, Kind, btn, icon};
use crate::views;
use gpui::{
    AnimationExt, AnyElement, App, AppContext, Bounds, Context, ElementId, Entity, FocusHandle, Focusable, FontWeight, InteractiveElement,
    IntoElement, KeyBinding, ParentElement, Pixels, Render, SharedString, SpringAnimation, StatefulInteractiveElement, Styled, Window,
    actions, anchored, deferred, div, point, prelude::FluentBuilder, px,
};
use std::cell::RefCell;
use std::rc::Rc;

actions!(
    treefy,
    [
        Palette,
        Help,
        Settings,
        Session,
        Back,
        Forward,
        Undo,
        Dismiss,
        Centered,
        SearchCode,
        NextYours,
        NextNote,
        GoOverview,
        GoReview,
        GoWizard,
        GoPrs,
        GoFiles,
        GoDocs,
        FilterFiles,
        OpenInEditor,
        CopyPicked,
        PickAll
    ]
);

/// The app's keys, as the web app's (Shell.tsx#keys): in any context but a text field's for the letters.
pub fn bind_keys(cx: &mut App) {
    let not_typing = Some("Root && !TextInput");
    cx.bind_keys([
        KeyBinding::new(m!("k"), Palette, None),
        KeyBinding::new("/", Palette, not_typing),
        KeyBinding::new(m!("shift-f"), SearchCode, None),
        KeyBinding::new("?", Help, not_typing),
        KeyBinding::new("shift-/", Help, not_typing),
        KeyBinding::new(",", Settings, not_typing),
        KeyBinding::new("shift-n", Session, not_typing),
        KeyBinding::new("shift-l", Centered, not_typing),
        KeyBinding::new("shift-o", NextNote, not_typing),
        KeyBinding::new("y", NextYours, not_typing),
        KeyBinding::new("alt-left", Back, not_typing),
        KeyBinding::new("alt-right", Forward, not_typing),
        KeyBinding::new(m!("z"), Undo, not_typing),
        KeyBinding::new("escape", Dismiss, None),
        KeyBinding::new("g o", GoOverview, not_typing),
        KeyBinding::new("g r", GoReview, not_typing),
        KeyBinding::new("g w", GoWizard, not_typing),
        KeyBinding::new("g p", GoPrs, not_typing),
        KeyBinding::new("g f", GoFiles, not_typing),
        KeyBinding::new("g d", GoDocs, not_typing),
        KeyBinding::new("t", FilterFiles, not_typing),
        KeyBinding::new(".", OpenInEditor, not_typing),
        KeyBinding::new(m!("c"), CopyPicked, not_typing),
        KeyBinding::new(m!("a"), PickAll, not_typing),
    ]);
    views::palette::bind_keys(cx);
    crate::textarea::bind_keys(cx);
}

/// Each view of a window, made the first time it opens.
#[derive(Default)]
struct Views {
    overview: Option<Entity<views::overview::OverviewView>>,
    review: Option<Entity<views::review::ReviewView>>,
    wizard: Option<Entity<views::wizard::WizardView>>,
    prs: Option<Entity<views::prs::PrsView>>,
    files: Option<Entity<views::files::FilesView>>,
    docs: Option<Entity<views::docs::DocsView>>,
    /// The changes pane on its own, for its checks (TREEFY_CHANGES)
    changes: Option<Entity<views::changes::Harness>>,
}

#[derive(Clone, Copy, PartialEq)]
enum Menu {
    Projects,
    Changes,
}

pub struct Root {
    pub ws: Entity<Workspace>,
    views: Views,
    focus: FocusHandle,
    menu: Option<Menu>,
    /// Where each tab was drawn last, for the pill under the open one
    tabs: Rc<RefCell<Vec<Bounds<Pixels>>>>,
    /// The box, kept between openings so what it read stays warm; whether it was open at the last frame
    pub(crate) palette: Entity<views::palette::Palette>,
    palette_was: bool,
    /// The review session, floating over every view
    pub(crate) session: Entity<views::session::SessionView>,
    settings: Entity<views::settings::SettingsView>,
    /// The project switcher's list and Connect
    pub(crate) connect: Entity<views::connect::ConnectView>,
    /// Each move's time, when it's on
    perf: crate::perf::Hud,
}

impl Focusable for Root {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Root {
    pub fn new(ws: Entity<Workspace>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe(&ws, |r, ws, cx| {
            // Each move's time: a route move starts one, anything else the store tells is the window changing what it shows
            if r.perf_on(cx) {
                let (moves, route) = {
                    let w = ws.read(cx);
                    (w.moves, w.route.clone())
                };
                if moves != r.perf.seen {
                    r.perf.seen = moves;
                    let now = r.perf.now();
                    let cut = r.perf.moves.start(crate::perf::what(&route), now);
                    r.perf.push(cut);
                } else {
                    r.perf.moves.redraw();
                }
            }
            cx.notify()
        })
        .detach();
        cx.observe_window_appearance(window, |_, _, cx| cx.notify()).detach();
        let focus = cx.focus_handle();
        window.focus(&focus, cx);
        // A timing or test run can open on a view: TREEFY_VIEW=prs
        if let Some(v) = std::env::var("TREEFY_VIEW")
            .ok()
            .and_then(|v| View::ALL.into_iter().find(|x| x.label().eq_ignore_ascii_case(&v)))
        {
            ws.update(cx, |w, _| w.route.view = v);
        }
        let palette = cx.new(|cx| views::palette::Palette::new(ws.clone(), window, cx));
        let session = cx.new(|cx| views::session::SessionView::new(ws.clone(), window, cx));
        let settings = cx.new(|cx| views::settings::SettingsView::new(ws.clone(), cx));
        let connect = cx.new(|cx| views::connect::ConnectView::new(ws.clone(), window, cx));
        cx.subscribe(&connect, |r, _, _: &views::connect::Close, cx| {
            r.menu = None;
            cx.notify()
        })
        .detach();
        crate::drive::start(cx.entity(), ws.clone(), window, cx);
        Root {
            ws,
            views: Views::default(),
            focus,
            menu: None,
            tabs: Rc::default(),
            palette,
            palette_was: false,
            session,
            settings,
            connect,
            perf: crate::perf::Hud::default(),
        }
    }

    /// Whether each move's time shows: the setting, or TREEFY_PERF=1.
    fn perf_on(&self, cx: &App) -> bool {
        theme::prefs(cx).perf || std::env::var("TREEFY_PERF").is_ok_and(|v| v == "1")
    }

    fn view(&mut self, view: View, cx: &mut Context<Self>) -> AnyElement {
        let ws = self.ws.clone();
        macro_rules! made {
            ($slot:ident, $ty:ty) => {
                self.views
                    .$slot
                    .get_or_insert_with(|| cx.new(|cx| <$ty>::new(ws, cx)))
                    .clone()
                    .into_any_element()
            };
        }
        match view {
            View::Overview => made!(overview, views::overview::OverviewView),
            View::Review if views::changes::Harness::on() => made!(changes, views::changes::Harness),
            View::Review => made!(review, views::review::ReviewView),
            View::Wizard => made!(wizard, views::wizard::WizardView),
            View::Prs => made!(prs, views::prs::PrsView),
            View::Files => made!(files, views::files::FilesView),
            View::Docs => made!(docs, views::docs::DocsView),
        }
    }

    fn go_view(&mut self, view: View, cx: &mut Context<Self>) {
        self.ws.update(cx, |w, cx| {
            let entry = w.route.entry.clone();
            w.go(
                Route {
                    view,
                    entry,
                    ..Default::default()
                },
                cx,
            )
        });
    }

    fn top(&mut self, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let t = *t;
        let ws = self.ws.read(cx);
        let name = ws.name.clone();
        // The change switcher, where a change is what the view shows (Shell.tsx): the Review, the Wizard, Docs, and Files at a change's
        // side; it names the change picked, else asks for one
        let r = &ws.route;
        let switcher = ws.project.is_some()
            && (matches!(r.view, View::Review | View::Wizard | View::Docs) || (r.view == View::Files && r.entry.is_some()));
        let picked = r.entry.as_ref().and_then(|e| ws.entry(e));
        let entry_glyph = match picked.map(|x| &x.target) {
            Some(crate::types::Target::Worktree { .. }) => "worktree",
            Some(crate::types::Target::Commit { .. }) => "commit",
            _ => "branch",
        };
        let entry = picked.map(|x| x.label.clone());
        let menu = self.menu;
        let entity = cx.entity();
        let e1 = entity.clone();
        let e2 = entity.clone();
        let e3 = entity.clone();
        let e4 = entity.clone();
        let ws1 = self.ws.clone();
        let theme_icon = match theme::prefs(cx).theme.as_str() {
            "light" => "sun",
            "dark" => "moon",
            _ => "monitor",
        };
        div()
            .h(u(56.))
            .flex_none()
            .flex()
            .items_center()
            .gap(u(8.))
            .px(u(16.))
            .child(
                btn("brand", Kind::Ghost)
                    .with(move |d| {
                        d.px(u(4.))
                            .gap(u(8.))
                            .text_color(t.fg)
                            .text_size(u(LG))
                            .font_weight(FontWeight::SEMIBOLD)
                    })
                    .child(icon("logo", 24., t.fg))
                    .child("treefy")
                    .click(move |_, _, cx| e1.update(cx, |r, cx| r.go_view(View::Overview, cx))),
            )
            .child(div().text_color(t.border2).text_size(u(20.)).child("/"))
            .child(
                btn("switch-project", Kind::Ghost)
                    .on(menu == Some(Menu::Projects))
                    .with(|d| d.max_w(u(280.)).font_weight(FontWeight::MEDIUM))
                    .when(!name.is_empty(), |b| b.child(ui::avatar(&name, 20.)))
                    .child(div().truncate().child(if name.is_empty() {
                        SharedString::from("…")
                    } else {
                        name.clone().into()
                    }))
                    .child(icon("up-down", 14., t.fg3))
                    .click(move |_, _, cx| e2.update(cx, |r, cx| r.toggle(Menu::Projects, cx))),
            )
            .when(switcher, |d| {
                d.child(div().text_color(t.border2).text_size(u(20.)).child("/")).child(
                    btn("switch-change", Kind::Ghost)
                        .on(menu == Some(Menu::Changes))
                        .with(|d| d.max_w(u(320.)).font_family(theme::MONO).text_size(u(MD)))
                        .child(icon(entry_glyph, 16., t.fg3))
                        .child(div().truncate().child(entry.unwrap_or_else(|| "Pick a change".into())))
                        .child(icon("up-down", 14., t.fg3))
                        .click(move |_, _, cx| e3.update(cx, |r, cx| r.toggle(Menu::Changes, cx))),
                )
            })
            .child(div().flex_1())
            .child(
                btn("search", Kind::Plain)
                    .with(|d| d.min_w(u(240.)).justify_start().font_weight(FontWeight::NORMAL))
                    .child(icon("search", 16., t.fg3))
                    .child(
                        div()
                            .flex_1()
                            .text_color(t.fg3)
                            .text_size(u(MD))
                            .child("Search flows, nodes, files…"),
                    )
                    .child(
                        div()
                            .flex()
                            .gap(u(4.))
                            .child(ui::kbd(if cfg!(target_os = "macos") { "⌘" } else { "Ctrl" }, &t))
                            .child(ui::kbd("K", &t)),
                    )
                    .click(move |_, _, cx| {
                        ws1.update(cx, |w, cx| {
                            w.palette = !w.palette;
                            cx.notify()
                        })
                    }),
            )
            .child(views::bell::TurnBell(self.ws.clone()))
            .child(
                btn("theme", Kind::Icon)
                    .tip("Theme: system, light or dark")
                    .child(icon(theme_icon, 18., t.fg2))
                    .click(|_, _, cx| {
                        theme::set(cx, |s| {
                            s.theme = match s.theme.as_str() {
                                "system" => "light",
                                "light" => "dark",
                                _ => "system",
                            }
                            .into()
                        })
                    }),
            )
            .child(
                btn("settings", Kind::Icon)
                    .tip("Settings (,)")
                    .child(icon("gear", 18., t.fg2))
                    .click(move |_, _, cx| {
                        e4.update(cx, |r, cx| {
                            r.ws.update(cx, |w, cx| {
                                w.settings = !w.settings;
                                cx.notify()
                            })
                        })
                    }),
            )
            .child(
                btn("keys", Kind::Icon)
                    .tip("Keyboard shortcuts (?)")
                    .child(icon("keyboard", 18., t.fg2))
                    .click(move |_, _, cx| {
                        entity.update(cx, |r, cx| {
                            r.ws.update(cx, |w, cx| {
                                w.help = !w.help;
                                cx.notify()
                            })
                        })
                    }),
            )
    }

    /// t, GitHub's letter: Files, its filter asked for; from its search, back to the list (Files.tsx#filterFiles).
    fn filter_files(&mut self, cx: &mut Context<Self>) {
        self.ws.update(cx, |w, cx| {
            if w.route.view != View::Files {
                let entry = w.route.entry.clone();
                w.go(
                    Route {
                        view: View::Files,
                        entry,
                        ..Default::default()
                    },
                    cx,
                )
            } else if w.route.find.is_some() {
                w.patch(|r| r.find = None, cx)
            }
        });
    }

    /// Ctrl or ⌘+Shift+F, as VS Code's: Files' search, keeping the query it had (Search.tsx#searchCode).
    fn search_code(&mut self, cx: &mut Context<Self>) {
        self.ws.update(cx, |w, cx| {
            w.patch(
                |r| {
                    r.view = View::Files;
                    r.find = Some(r.find.clone().unwrap_or_default());
                },
                cx,
            )
        });
    }

    /// Opens the project switcher, for a timing run.
    pub(crate) fn open_projects(&mut self, cx: &mut Context<Self>) {
        self.menu = None;
        self.toggle(Menu::Projects, cx)
    }

    fn toggle(&mut self, m: Menu, cx: &mut Context<Self>) {
        self.menu = if self.menu == Some(m) { None } else { Some(m) };
        self.connect.update(cx, |c, _| c.reset());
        cx.notify();
    }

    fn tabs(&self, t: &Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let ws = self.ws.read(cx);
        let open = ws.route.view;
        // The Review's count: the branches and worktrees, else every entry (Shell.tsx)
        let changes = ws.project.as_ref().map_or(0, |p| {
            match p.entries.iter().filter(|e| !matches!(e.target, crate::types::Target::Commit { .. })).count() {
                0 => p.entries.len(),
                n => n,
            }
        });
        let at = View::ALL.iter().position(|v| *v == open).unwrap_or(0);
        let drawn = self.tabs.borrow().get(at).copied();
        let base = self.tabs.borrow().first().map(|b| b.origin.x);
        let cell = self.tabs.clone();
        let fg = t.fg;
        div()
            .relative()
            .h(u(44.))
            .flex_none()
            .flex()
            .items_stretch()
            .gap(px(2.))
            .px(u(12.))
            .on_children_prepainted(move |bounds, window, _| {
                // The pill follows the tabs as drawn: a change of their places draws again
                let tabs: Vec<_> = bounds.into_iter().take(View::ALL.len()).collect();
                if *cell.borrow() != tabs {
                    *cell.borrow_mut() = tabs;
                    window.refresh();
                }
            })
            .children(View::ALL.iter().map(|&v| {
                let on = v == open;
                let e = cx.entity();
                let glyph = match v {
                    View::Overview => "pulse",
                    View::Review => "columns",
                    View::Wizard => "sparkles",
                    View::Prs => "branch",
                    View::Files => "code",
                    View::Docs => "book",
                };
                div().flex().items_center().child(
                    btn(ElementId::Name(format!("tab-{}", v.label()).into()), Kind::Ghost)
                        .on(false)
                        .with(move |d| d.h(u(32.)).when(on, |d| d.text_color(fg)))
                        .child(icon(glyph, 16., if on { t.fg } else { t.fg3 }))
                        .child(v.label())
                        .when(v == View::Review && changes > 0, |b| b.child(ui::count(changes, t)))
                        .click(move |_, _, cx| e.update(cx, |r, cx| r.go_view(v, cx))),
                )
            }))
            .when_some(drawn.zip(base), |d, (b, x0)| {
                let left = b.origin.x - x0 + u(12.) + u(12.);
                let w = (b.size.width - u(24.)).max(px(0.));
                d.child(div().absolute().bottom(px(0.)).h(px(2.)).rounded(px(2.)).bg(fg).with_spring(
                    "tab-pill",
                    SpringAnimation::new(GLIDE).to(gpui::AnimationPhase(1.)),
                    move |el, _| el.left(left).w(w),
                ))
            })
    }

    fn menus(&self, t: &Theme, cx: &mut Context<Self>) -> Option<AnyElement> {
        let menu = self.menu?;
        let ws = self.ws.read(cx);
        let entity = cx.entity();
        let rows: Vec<AnyElement> = match menu {
            Menu::Projects => vec![self.connect.clone().into_any_element()],
            Menu::Changes => ws
                .project
                .iter()
                .flat_map(|p| p.entries.iter())
                .enumerate()
                .map(|(i, en)| {
                    let (e, id) = (entity.clone(), en.id.clone());
                    let glyph = match en.target {
                        crate::types::Target::Branch { .. } => "branch",
                        crate::types::Target::Worktree { .. } => "worktree",
                        crate::types::Target::Commit { .. } => "commit",
                    };
                    btn(ElementId::NamedInteger("entry".into(), i as u64), Kind::Row)
                        .on(ws.active().as_deref() == Some(&en.id))
                        .with(|d| d.w_full().h(u(40.)))
                        .child(icon(glyph, 16., t.fg3))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .flex()
                                .flex_col()
                                .child(div().truncate().font_family(theme::MONO).text_size(u(MD)).child(en.label.clone()))
                                .when_some(en.subject.clone(), |d, s| {
                                    d.child(div().truncate().text_size(u(SM)).text_color(t.fg3).child(ui::emoji_text(s, SM)))
                                }),
                        )
                        .click(move |_, _, cx| {
                            let id = id.clone();
                            e.update(cx, |r, cx| {
                                r.menu = None;
                                r.ws.update(cx, |w, cx| {
                                    let view = w.route.view;
                                    w.go(
                                        Route {
                                            view,
                                            entry: Some(id),
                                            ..Default::default()
                                        },
                                        cx,
                                    )
                                })
                            })
                        })
                        .into_any_element()
                })
                .collect(),
        };
        let x = if menu == Menu::Projects { 150. } else { 330. };
        let e = entity.clone();
        Some(
            deferred(
                anchored()
                    .position(point(u(x), u(52.)))
                    .snap_to_window_with_margin(u(8.))
                    .child(ui::opening(
                        ElementId::Name(format!("menu-{}", x as u32).into()),
                        ui::panel(t)
                            .id("menu")
                            .occlude()
                            .on_mouse_down_out(move |_, _, cx| {
                                e.update(cx, |r, cx| {
                                    r.menu = None;
                                    cx.notify()
                                })
                            })
                            .w(u(360.))
                            .max_h(u(520.))
                            .overflow_y_scroll()
                            .p(u(4.))
                            .flex()
                            .flex_col()
                            .children(rows),
                    )),
            )
            .with_priority(1)
            .into_any_element(),
        )
    }

    fn toasts(&self, t: &Theme, cx: &Context<Self>) -> impl IntoElement {
        let toasts = self.ws.read(cx).toasts.clone();
        div()
            .absolute()
            .bottom(u(24.))
            .left_0()
            .right_0()
            .flex()
            .flex_col()
            .items_center()
            .gap(u(8.))
            .children(toasts.into_iter().map(|(id, text)| {
                ui::opening(
                    ElementId::NamedInteger("toast".into(), id),
                    div()
                        .px(u(16.))
                        .py(u(8.))
                        .rounded(u(RADIUS_S + 2.))
                        .bg(if t.dark { t.active } else { t.fg })
                        .text_color(if t.dark { t.fg } else { t.bg })
                        .text_size(u(MD))
                        .child(ui::emoji_text(text, MD)),
                )
            }))
    }

    /// The keys, every one the web app has, in its groups and two columns (Shell.tsx#Help), the main modifier as this OS names it.
    fn help(&self, t: &Theme, window: &Window) -> impl IntoElement {
        let m = views::palette::mod_key();
        let groups: Vec<(&str, Vec<(&str, Vec<&str>)>)> = vec![
            (
                "Anywhere",
                vec![
                    ("Command menu", vec![m, "K"]),
                    ("Search", vec!["/"]),
                    ("Shortcuts", vec!["?"]),
                    ("Settings", vec![","]),
                    ("Open or fold the review session", vec!["⇧", "N"]),
                    ("Center the content, or let it fill the pane", vec!["⇧", "L"]),
                    ("Go to Overview, Review, Wizard, Docs, PRs, Files", vec!["g", "o r w d p f"]),
                    ("Back or forward, as the mouse’s side buttons", vec!["Alt", "←", "→"]),
                    ("The next open note in the session", vec!["⇧", "O"]),
                    ("The next change whose turn is yours", vec!["y"]),
                    ("Undo the last mark, resolve, delete or git action", vec![m, "Z"]),
                ],
            ),
            (
                "Review",
                vec![
                    ("Next or previous node to review", vec!["j", "k"]),
                    ("Next or previous change", vec!["n", "p"]),
                    ("Mark what you picked reviewed", vec!["x"]),
                    ("Open or close its section and flags", vec!["o"]),
                    ("Add what you picked to the review session", vec!["c"]),
                    ("Back to the whole flow", vec!["esc"]),
                    ("Flows, map, flags", vec!["s", "m", "f"]),
                    ("Hide or show whitespace-only changes", vec!["w"]),
                    ("The change picked old beside new, or back", vec!["v"]),
                    ("Approve the change, or take it back", vec!["r", "a"]),
                    ("Request changes: a must-fix to write", vec!["r", "n"]),
                    ("The next unanswered flag", vec!["u"]),
                ],
            ),
            (
                "Wizard",
                vec![
                    ("Next or previous step", vec!["→", "←"]),
                    ("Mark the step reviewed and go on", vec!["x"]),
                    ("Add the step to the review session", vec!["c"]),
                ],
            ),
            (
                "Code",
                vec![
                    ("Filter the files", vec!["t"]),
                    ("Search the code", vec!["⇧", m, "F"]),
                    ("Blame: who last changed each line, in Files", vec!["b"]),
                    ("Open VS Code at the line you’re on", vec!["."]),
                    ("Where a name is defined, under its line; or Ctrl and a click", vec!["F12"]),
                    ("Where it’s used", vec!["⇧", "F12"]),
                    ("Close the peek", vec!["esc"]),
                ],
            ),
            (
                "The box",
                vec![
                    ("Commands, each with its key", vec![">"]),
                    ("Symbols in this file, or anywhere", vec!["@", "#"]),
                    ("A line, or a PR by its number", vec![":", "123"]),
                    ("History: contents:, message:, path:", vec!["contents:"]),
                    ("The next or previous kind of search", vec!["Tab", "⇧ Tab"]),
                ],
            ),
            (
                "A stacked review",
                vec![("Open the branch above or below it in the stack", vec!["⇧", "J", "K"])],
            ),
        ];
        let krow = |label: &str, keys: &[&str]| {
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .items_center()
                .justify_between()
                .gap(u(12.))
                .py(u(8.))
                .border_b_1()
                .border_dashed()
                .border_color(t.border)
                .text_size(u(BASE))
                .child(div().min_w_0().child(label.to_string()))
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .gap(u(4.))
                        .children(keys.iter().map(|k| ui::kbd(k.to_string(), t))),
                )
        };
        let body = div()
            .id("help-body")
            .flex_1()
            .min_h_0()
            .px(u(20.))
            .pt(u(8.))
            .pb(u(20.))
            .overflow_y_scroll()
            .flex()
            .flex_col()
            .gap(u(8.))
            .children(groups.iter().flat_map(|(title, rows)| {
                let mut out = vec![
                    div()
                        .mt(u(16.))
                        .mb(u(4.))
                        .text_size(u(SM))
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(t.fg3)
                        .child(title.to_string())
                        .into_any_element(),
                ];
                for pair in rows.chunks(2) {
                    let left = krow(pair[0].0, &pair[0].1).into_any_element();
                    let right = pair
                        .get(1)
                        .map_or_else(|| div().flex_1().into_any_element(), |r| krow(r.0, &r.1).into_any_element());
                    out.push(div().flex().gap(u(32.)).child(left).child(right).into_any_element());
                }
                out
            }));
        let ws = self.ws.clone();
        views::settings::modal(
            "help",
            "keyboard",
            "Keyboard shortcuts",
            720.,
            body.into_any_element(),
            t,
            window,
            move |_, cx| {
                ws.update(cx, |w, cx| {
                    w.help = false;
                    cx.notify()
                })
            },
        )
    }
}

impl Render for Root {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme::current(window, cx);
        // A frame of a move being timed: its reads out now; frames go on until it ends
        let perf = self.perf_on(cx).then(|| {
            if self.perf.moves.is_open() {
                self.perf.moves.reads = crate::api::reads();
                let now = self.perf.now();
                let done = self.perf.moves.frame(now);
                self.perf.push(done);
                window.request_animation_frame();
            }
            self.perf.render(&t)
        });
        let (view, failure, help, palette, settings) = {
            let ws = self.ws.read(cx);
            (ws.route.view, ws.failure.clone(), ws.help, ws.palette, ws.settings)
        };
        // The box opens on an empty query, its field focused, however it was asked for
        if palette != self.palette_was {
            self.palette_was = palette;
            if palette {
                self.palette.update(cx, |p, cx| p.open(window, cx));
            }
        }
        let body = match failure {
            Some(f) => div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .text_color(t.fg2)
                .child(f)
                .into_any_element(),
            None => self.view(view, cx),
        };
        let top = self.top(&t, cx).into_any_element();
        let tabs = self.tabs(&t, cx).into_any_element();
        let menus = self.menus(&t, cx);
        let toasts = self.toasts(&t, cx).into_any_element();
        let help = help.then(|| self.help(&t, window).into_any_element());
        let ws = self.ws.clone();
        let w1 = ws.clone();
        let w2 = ws.clone();
        let w3 = ws.clone();
        let w4 = ws.clone();
        div()
            .id("root")
            .key_context("Root")
            .track_focus(&self.focus)
            .on_action(cx.listener(|r, _: &Palette, _, cx| {
                r.ws.update(cx, |w, cx| {
                    w.palette = !w.palette;
                    cx.notify()
                })
            }))
            .on_action(cx.listener(|r, _: &Help, _, cx| {
                r.ws.update(cx, |w, cx| {
                    w.help = !w.help;
                    cx.notify()
                })
            }))
            .on_action(cx.listener(|r, _: &Settings, _, cx| {
                r.ws.update(cx, |w, cx| {
                    w.settings = !w.settings;
                    cx.notify()
                })
            }))
            .on_action(cx.listener(|r, _: &Session, _, cx| {
                r.ws.update(cx, |w, cx| {
                    w.session_open = !w.session_open;
                    cx.notify()
                })
            }))
            .on_action(move |_: &Back, _, cx| w1.update(cx, |w, cx| w.back(cx)))
            .on_action(move |_: &Forward, _, cx| w2.update(cx, |w, cx| w.forward(cx)))
            .on_action(move |_: &Undo, _, cx| w3.update(cx, |w, cx| w.undo(cx)))
            .on_action(cx.listener(|r, _: &Dismiss, _, cx| {
                r.menu = None;
                r.ws.update(cx, |w, cx| {
                    w.palette = false;
                    w.help = false;
                    w.settings = false;
                    w.session_open = false;
                    w.mention = None;
                    cx.notify()
                });
                cx.notify()
            }))
            .on_action(|_: &Centered, _, cx| theme::set(cx, |s| s.centered = !s.centered))
            .on_action(cx.listener(|r, _: &NextYours, _, cx| views::review::next_yours(&r.ws, cx)))
            .on_action(cx.listener(|r, _: &GoOverview, _, cx| r.go_view(View::Overview, cx)))
            .on_action(cx.listener(|r, _: &GoReview, _, cx| r.go_view(View::Review, cx)))
            .on_action(cx.listener(|r, _: &GoWizard, _, cx| r.go_view(View::Wizard, cx)))
            .on_action(cx.listener(|r, _: &GoPrs, _, cx| r.go_view(View::Prs, cx)))
            .on_action(cx.listener(|r, _: &GoFiles, _, cx| r.go_view(View::Files, cx)))
            .on_action(cx.listener(|r, _: &GoDocs, _, cx| r.go_view(View::Docs, cx)))
            .on_action(cx.listener(|r, _: &FilterFiles, _, cx| r.filter_files(cx)))
            .on_action(cx.listener(|r, _: &NextNote, _, cx| r.session.update(cx, |s, cx| s.next_note(cx))))
            .on_action(cx.listener(|r, _: &SearchCode, _, cx| r.search_code(cx)))
            .on_action(cx.listener(|r, _: &OpenInEditor, _, cx| r.ws.update(cx, views::palette::open_in_editor)))
            // The words picked copied; Ctrl or ⌘+A picks the whole block they're in (select.rs)
            .on_action(cx.listener(|_, _: &CopyPicked, _, cx| {
                if !crate::select::copy(cx) {
                    cx.propagate()
                }
            }))
            .on_action(cx.listener(|_, _: &PickAll, window, cx| {
                if crate::select::select_all(cx) {
                    window.refresh()
                } else {
                    cx.propagate()
                }
            }))
            .on_mouse_down(gpui::MouseButton::Navigate(gpui::NavigationDirection::Back), move |_, _, cx| {
                w4.update(cx, |w, cx| w.back(cx))
            })
            .on_mouse_down(gpui::MouseButton::Navigate(gpui::NavigationDirection::Forward), move |_, _, cx| {
                ws.update(cx, |w, cx| w.forward(cx))
            })
            .size_full()
            .relative()
            .flex()
            .flex_col()
            .bg(t.bg)
            .text_color(t.fg)
            .font_family(theme::SANS)
            .text_size(u(BASE))
            .child(div().flex_none().border_b_1().border_color(t.border).child(top).child(tabs))
            .child(div().flex_1().min_h_0().flex().child(body))
            .child(self.session.clone())
            .children(menus)
            .when(settings, |d| d.child(self.settings.clone()))
            .when(palette, |d| d.child(self.palette.clone()))
            .child(toasts)
            .children(help)
            .children(self.ws.read(cx).asking.clone())
            .child(gpui::canvas(|_, _, _| (), |_, _, window, _| crate::select::clear_on_press(window)).absolute().size_0())
            .children(crate::select::pop(&t, window, cx, {
                let ws = self.ws.clone();
                move |at, _, cx| ws.update(cx, |w, cx| w.pin(at, cx))
            }))
            .children(perf)
    }
}

#[cfg(test)]
impl Root {
    /// The views made so far, for the test harness.
    pub fn files_view(&self) -> Option<Entity<views::files::FilesView>> {
        self.views.files.clone()
    }
    pub fn review_view(&self) -> Option<Entity<views::review::ReviewView>> {
        self.views.review.clone()
    }
    pub fn prs_view(&self) -> Option<Entity<views::prs::PrsView>> {
        self.views.prs.clone()
    }
}

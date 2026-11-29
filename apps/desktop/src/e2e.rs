//! The app as a person uses it, in GPUI's own harness: a made-up repo served by the real sidecar (`treefy web --no-ui`, through bun),
//! the window's views drawn with no screen, keys and the pointer simulated. Each test reads what the view shows after the input.

use crate::api::Server;
use crate::shell::Root;
use crate::store::{Mode, Route, View, Workspace, Workspaces};
use gpui::{AppContext, Entity, Modifiers, MouseButton, TestAppContext, VisualTestContext, point, px};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

fn git(dir: &Path, args: &[&str]) {
    let ok = Command::new("git")
        .args(["-c", "user.name=Ada Example", "-c", "user.email=ada@example.com", "-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("git runs");
    assert!(ok.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&ok.stderr));
}

fn write(dir: &Path, path: &str, text: &str) {
    let p = dir.join(path);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, text).unwrap();
}

/// A made-up repo, "relay": a root tree and a flow naming its code, a branch that changes it and one stacked on that, and an
/// uncommitted change in its worktree.
fn fixture(dir: &Path) {
    let _ = std::fs::remove_dir_all(dir);
    std::fs::create_dir_all(dir).unwrap();
    git(dir, &["init", "-q", "-b", "main"]);
    write(
        dir,
        "docs/index.md",
        "# relay\n\n```text\nrelay: a job runner that retries what fails\n└── 1. retry what failed → [[docs/retry]]\n```\n",
    );
    write(
        dir,
        "docs/retry.md",
        "# Retries\n\n```text\nRetry: a failed send waits, then tries again\n├── 1. wait → src/retry.ts#delay\n└── 2. try again → src/retry.ts#retry\n```\n\n## wait\n\nEach attempt waits longer.\n",
    );
    write(
        dir,
        "src/retry.ts",
        "export function delay(attempt: number) {\n  return 1000 * attempt;\n}\nexport async function retry(run: () => Promise<boolean>) {\n  for (let i = 1; i <= 3; i++) {\n    if (await run()) return true;\n  }\n  return false;\n}\ndelay(1);\n",
    );
    write(dir, "src/queue.ts", "import { delay } from \"./retry\";\nexport const wait = delay(2);\n");
    git(dir, &["add", "."]);
    git(dir, &["commit", "-q", "-m", "feat: the queue and retries"]);
    git(dir, &["checkout", "-q", "-b", "wt/backoff"]);
    write(
        dir,
        "src/retry.ts",
        "export function delay(attempt: number) {\n  return Math.min(30_000, 500 * 2 ** attempt);\n}\nexport async function retry(run: () => Promise<boolean>) {\n  for (let i = 1; i <= 3; i++) {\n    if (await run()) return true;\n  }\n  return false;\n}\ndelay(1);\n",
    );
    git(dir, &["commit", "-q", "-am", "feat(retry): back off exponentially"]);
    git(dir, &["checkout", "-q", "-b", "wt/jitter"]);
    write(dir, "src/queue.ts", "import { delay } from \"./retry\";\nexport const wait = delay(2) + Math.random() * 100;\n");
    git(dir, &["commit", "-q", "-am", "feat(queue): add jitter"]);
    git(dir, &["checkout", "-q", "main"]);
    // Uncommitted, in the worktree
    write(dir, "src/queue.ts", "import { delay } from \"./retry\";\nexport const wait = delay(3);\n");
}

/// The sidecar on the fixture, started once for every test from a thread that lives as long as the tests do (the server goes with the
/// thread that started it), its settings and data in a folder of its own.
fn served() -> (Arc<Server>, PathBuf) {
    static SERVED: OnceLock<(Arc<Server>, PathBuf)> = OnceLock::new();
    SERVED
        .get_or_init(|| {
            // Earlier runs' folders go, once their process has
            for e in std::fs::read_dir(std::env::temp_dir()).into_iter().flatten().flatten() {
                let pid = e.file_name().to_string_lossy().strip_prefix("treefy-desktop-e2e-").map(str::to_string);
                if pid.is_some_and(|p| cfg!(target_os = "linux") && !Path::new("/proc").join(p).exists()) {
                    let _ = std::fs::remove_dir_all(e.path());
                }
            }
            let root = std::env::temp_dir().join(format!("treefy-desktop-e2e-{}", std::process::id()));
            let repo = root.join("relay");
            fixture(&repo);
            // Never the person's own settings or repos
            unsafe {
                std::env::set_var("XDG_CONFIG_HOME", root.join("config"));
                std::env::set_var("XDG_DATA_HOME", root.join("data"));
            }
            let (tx, rx) = std::sync::mpsc::channel();
            let at = repo.clone();
            std::thread::spawn(move || {
                let s = Server::spawn(&at).and_then(|s| s.ready());
                tx.send(s).ok();
                loop {
                    std::thread::park();
                }
            });
            let server = rx.recv().unwrap().expect("the sidecar starts (bun on the PATH)");
            (Arc::new(server), repo)
        })
        .clone()
}

/// A window on the fixture: the app's root and its workspace, as main opens one.
fn window(app: &mut TestAppContext) -> (Entity<Root>, Entity<Workspace>, &mut VisualTestContext) {
    let (server, _) = served();
    let ws_slot: std::rc::Rc<std::cell::RefCell<Option<Entity<Workspace>>>> = Default::default();
    let slot = ws_slot.clone();
    app.update(|cx| cx.set_global(Workspaces(vec![])));
    let (root, cx) = app.add_window_view(move |window, cx| {
        let ws = cx.new(|cx| Workspace::new(server.clone(), None, cx));
        *slot.borrow_mut() = Some(ws.clone());
        Root::new(ws, window, cx)
    });
    let ws = ws_slot.borrow().clone().unwrap();
    (root, ws, cx)
}

/// Runs the app until `done` holds, the sidecar answering on its own time: a few seconds at most.
fn until(cx: &mut VisualTestContext, what: &str, mut done: impl FnMut(&mut VisualTestContext) -> bool) {
    let t0 = Instant::now();
    loop {
        cx.run_until_parked();
        cx.executor().advance_clock(Duration::from_millis(50));
        cx.run_until_parked();
        if done(cx) {
            return;
        }
        assert!(t0.elapsed() < Duration::from_secs(20), "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(30));
    }
}

/// Where an element named for the harness is drawn, once a frame has drawn it.
fn bounds(cx: &mut VisualTestContext, name: &'static str) -> gpui::Bounds<gpui::Pixels> {
    let mut found = None;
    until(cx, name, |cx| {
        cx.update(|window, _| window.refresh());
        cx.run_until_parked();
        found = crate::views::files::TEST_BOUNDS.with(|m| m.borrow().get(name).copied());
        found.is_some()
    });
    found.unwrap()
}

fn go(ws: &Entity<Workspace>, cx: &mut VisualTestContext, r: Route) {
    cx.update(|_, cx| ws.update(cx, |w, cx| w.go(r, cx)));
}

fn entry_of(ws: &Entity<Workspace>, cx: &mut VisualTestContext, label: &str) -> String {
    cx.update(|_, cx| {
        ws.read(cx)
            .project
            .as_ref()
            .and_then(|p| p.entries.iter().find(|e| e.label.contains(label)).map(|e| e.id.clone()))
            .unwrap_or_else(|| panic!("no entry {label}"))
    })
}

#[test]
fn files_blame_peek_search_and_lines_dragged_into_the_session() {
    let mut app = crate::harness::app();
    let (root, ws, cx) = window(&mut app);
    until(cx, "the project", |cx| cx.update(|_, cx| ws.read(cx).project.is_some()));
    go(
        &ws,
        cx,
        Route {
            view: View::Files,
            file: Some("src/retry.ts".into()),
            ..Default::default()
        },
    );
    let files = |cx: &mut VisualTestContext| cx.update(|_, cx| root.read(cx).files_view());
    until(cx, "the file", |cx| files(cx).is_some_and(|f| cx.update(|_, cx| f.read(cx).probe().1 >= 10)));
    let f = files(cx).unwrap();
    // b: who last changed each line
    cx.simulate_keystrokes("b");
    until(cx, "the blame", |cx| cx.update(|_, cx| f.read(cx).probe().0));
    cx.simulate_keystrokes("b");
    // The pointer on line 10's first word, `delay`; F12 peeks at its definition, shift-F12 at its uses
    let row = bounds(cx, "fl-10");
    let word = point(row.left() + px(52. + 3. + 12. + 6.), row.center().y);
    cx.simulate_mouse_move(word, None, Modifiers::none());
    until(cx, "the word under the pointer", |cx| cx.update(|_, cx| f.read(cx).probe().5.is_some()));
    assert_eq!(cx.update(|_, cx| f.read(cx).probe().5), Some((10, "delay".to_string())));
    cx.simulate_keystrokes("f12");
    until(cx, "the definition", |cx| cx.update(|_, cx| f.read(cx).probe().3.is_some_and(|p| p.0 >= 1)));
    cx.simulate_keystrokes("shift-f12");
    until(cx, "the uses", |cx| cx.update(|_, cx| f.read(cx).probe().3.is_some_and(|p| p.1 >= 2)));
    // Ctrl or ⌘ and a press peeks too
    // Line numbers dragged over, 2 to 4, go into the review session
    let (a, b) = (bounds(cx, "ln-2").center(), bounds(cx, "ln-4").center());
    cx.simulate_mouse_down(a, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_move(b, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_up(b, MouseButton::Left, Modifiers::none());
    cx.run_until_parked();
    let (draft, open) = cx.update(|_, cx| (ws.read(cx).draft.clone(), ws.read(cx).session_open));
    assert!(open, "the session opens");
    assert!(
        draft.iter().any(|d| d.file.as_deref() == Some("src/retry.ts") && d.lines == Some((2, 4))),
        "{draft:?}"
    );
    // A search of the code, from the box's words
    go(
        &ws,
        cx,
        Route {
            view: View::Files,
            file: Some("src/retry.ts".into()),
            find: Some("delay".into()),
            ..Default::default()
        },
    );
    until(cx, "the search's hits", |cx| cx.update(|_, cx| f.read(cx).probe().2.is_some_and(|n| n >= 3)));
}

#[test]
fn review_folds_filters_checks_and_takes_a_check_back_and_y_goes_on() {
    let mut app = crate::harness::app();
    let (root, ws, cx) = window(&mut app);
    until(cx, "the project", |cx| cx.update(|_, cx| ws.read(cx).project.is_some()));
    let entry = entry_of(&ws, cx, "wt/backoff");
    go(
        &ws,
        cx,
        Route {
            view: View::Review,
            mode: Mode::Split,
            entry: Some(entry.clone()),
            ..Default::default()
        },
    );
    let pane = |cx: &mut VisualTestContext| cx.update(|_, cx| root.read(cx).review_view().map(|r| r.read(cx).changes.clone()));
    until(cx, "a change card", |cx| pane(cx).is_some_and(|p| cx.update(|_, cx| p.read(cx).is_open(0).is_some())));
    let p = pane(cx).unwrap();
    // A press on the card's header folds it, another opens it
    let open0 = cx.update(|_, cx| p.read(cx).is_open(0)).unwrap();
    let head = bounds(cx, "ch-0").center();
    cx.simulate_click(head, Modifiers::none());
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| p.read(cx).is_open(0)), Some(!open0));
    let head = bounds(cx, "ch-0").center();
    cx.simulate_click(head, Modifiers::none());
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| p.read(cx).is_open(0)), Some(open0));
    // w: the funnel hides whitespace alone, and shows it again
    let hidden = |cx: &mut VisualTestContext| cx.update(|_, cx| crate::theme::prefs(cx).hide.contains(&crate::views::noise::Noise::Space));
    let was = hidden(cx);
    cx.simulate_keystrokes("w");
    assert_eq!(hidden(cx), !was);
    cx.simulate_keystrokes("w");
    assert_eq!(hidden(cx), was);
    // n picks the change, x marks it reviewed; Ctrl or ⌘+Z takes it back
    let marks = |cx: &mut VisualTestContext, e: &str| {
        cx.update(|_, cx| ws.read(cx).reviewed.get(e).map_or(0, |r| r.marks.len()))
    };
    let before = marks(cx, &entry);
    cx.simulate_keystrokes("n x");
    until(cx, "the mark", |cx| marks(cx, &entry) > before);
    cx.simulate_keystrokes(if cfg!(target_os = "macos") { "cmd-z" } else { "ctrl-z" });
    until(cx, "the mark taken back", |cx| marks(cx, &entry) == before);
    // y: the next change whose turn is yours
    cx.simulate_keystrokes("y");
    until(cx, "another change", |cx| cx.update(|_, cx| ws.read(cx).route.entry.as_ref().is_some_and(|e| *e != entry)));
    // Back on the change, its lines dragged over
    go(
        &ws,
        cx,
        Route {
            view: View::Review,
            mode: Mode::Split,
            entry: Some(entry.clone()),
            ..Default::default()
        },
    );
    // Its line numbers dragged over, 1 to 3, go into the review session
    let (a, b) = (bounds(cx, "num-0-1-true").center(), bounds(cx, "num-0-3-true").center());
    cx.simulate_mouse_down(a, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_move(b, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_up(b, MouseButton::Left, Modifiers::none());
    cx.run_until_parked();
    let draft = cx.update(|_, cx| ws.read(cx).draft.clone());
    assert!(
        draft.iter().any(|d| d.file.as_deref() == Some("src/retry.ts") && d.lines == Some((1, 3))),
        "{draft:?}"
    );
}

#[test]
fn a_file_written_reaches_the_review_of_the_worktree() {
    let mut app = crate::harness::app();
    let (_, ws, cx) = window(&mut app);
    let (server, repo) = served();
    cx.update(|_, cx| crate::store::listen(server.clone(), cx));
    until(cx, "the project", |cx| cx.update(|_, cx| ws.read(cx).project.is_some()));
    let wt = cx.update(|_, cx| {
        ws.read(cx)
            .project
            .as_ref()
            .and_then(|p| p.entries.iter().find(|e| matches!(e.target, crate::types::Target::Worktree { .. })).map(|e| e.id.clone()))
            .expect("the worktree's change")
    });
    go(
        &ws,
        cx,
        Route {
            view: View::Review,
            entry: Some(wt.clone()),
            ..Default::default()
        },
    );
    let has = |cx: &mut VisualTestContext, path: &str| {
        cx.update(|_, cx| ws.read(cx).reviews.get(&wt).is_some_and(|r| r.files.iter().any(|f| f.path == path)))
    };
    until(cx, "the worktree's review", |cx| has(cx, "src/queue.ts"));
    // A new file, written as an agent would: the server tells, the review is read again
    // (written again now and then: the events' stream may open after the first write, and only what comes after it is told)
    let mut last = Instant::now() - Duration::from_secs(10);
    let mut n = 0;
    until(cx, "the new file in the review", |cx| {
        if last.elapsed() > Duration::from_millis(1500) {
            n += 1;
            write(&repo, "src/new.ts", &format!("export const fresh = {n};\n"));
            last = Instant::now();
        }
        has(cx, "src/new.ts")
    });
    let _ = std::fs::remove_file(repo.join("src/new.ts"));
}

#[test]
fn the_prs_atlas_draws_every_shape_and_a_drag_pins_a_node() {
    use crate::views::graph::Shape;
    let mut app = crate::harness::app();
    let (root, ws, cx) = window(&mut app);
    until(cx, "the project", |cx| cx.update(|_, cx| ws.read(cx).project.is_some()));
    go(
        &ws,
        cx,
        Route {
            view: View::Prs,
            ..Default::default()
        },
    );
    let stage = |cx: &mut VisualTestContext| cx.update(|_, cx| root.read(cx).prs_view().map(|p| p.read(cx).stage.clone()));
    until(cx, "the PRs' plan", |cx| stage(cx).is_some_and(|s| cx.update(|_, cx| s.read(cx).plan.is_some())));
    let s = stage(cx).unwrap();
    for shape in [Shape::Radial, Shape::Metro, Shape::Lanes, Shape::Islands, Shape::Force] {
        cx.update(|_, cx| s.update(cx, |s, cx| s.set_shape(shape, cx)));
        until(cx, "the shape's plan", |cx| {
            cx.update(|_, cx| {
                let st = s.read(cx);
                st.plan.as_ref().is_some_and(|p| {
                    !st.shown.nodes.is_empty()
                        && st.shown.nodes.iter().all(|n| p.pos.get(&n.id).is_some_and(|q| q.x.is_finite() && q.y.is_finite()))
                })
            })
        });
    }
    // A node dragged and dropped stays pinned there
    cx.update(|_, cx| s.update(cx, |s, cx| s.set_shape(Shape::Radial, cx)));
    for _ in 0..40 {
        cx.run_until_parked();
        cx.executor().advance_clock(Duration::from_millis(50));
    }
    cx.run_until_parked();
    let at = cx.update(|_, cx| {
        let st = s.read(cx);
        st.shown.nodes.iter().find_map(|n| st.on_window(&n.id))
    });
    let at = at.expect("a node on the window");
    cx.simulate_mouse_down(at, MouseButton::Left, Modifiers::none());
    let to = point(at.x + px(60.), at.y + px(40.));
    cx.simulate_mouse_move(point(at.x + px(20.), at.y + px(10.)), MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_move(to, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_up(to, MouseButton::Left, Modifiers::none());
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| s.read(cx).pins()), 1);
}

#[test]
fn the_sidecar_ends_once_the_apps_end_of_its_stdin_closes_as_it_does_however_the_app_ends() {
    let (_, repo) = served();
    let s = Server::spawn(&repo).and_then(|s| s.ready()).expect("a second sidecar starts");
    assert!(!s.exited());
    // What the OS does to the app's end of the pipe when the app ends, by a quit, exit() or a crash
    s.close_stdin();
    let from = Instant::now();
    while !s.exited() {
        assert!(from.elapsed() < Duration::from_secs(5), "the sidecar still runs");
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn a_folder_connected_from_the_overview_opens_its_repo() {
    let mut app = crate::harness::app();
    let (root, ws, cx) = window(&mut app);
    until(cx, "the project", |cx| cx.update(|_, cx| ws.read(cx).project.is_some()));
    let (_, repo) = served();
    let other = repo.with_file_name("other");
    let _ = std::fs::remove_dir_all(&other);
    std::fs::create_dir_all(&other).unwrap();
    git(&other, &["init", "-q", "-b", "main"]);
    write(&other, "docs/index.md", "# other\n");
    git(&other, &["add", "."]);
    git(&other, &["commit", "-q", "-m", "docs: other"]);
    // As typing the folder and Enter do. The server's answer comes inside the store's update, so opening the repo from there
    // updated the store again: a panic, which a real window's teardown turned into a segfault in libwayland
    let c = cx.update(|_, cx| root.read(cx).connect.clone());
    cx.update(|_, cx| c.update(cx, |c, cx| c.connect_now(other.to_string_lossy().into_owned(), cx)));
    until(cx, "the folder's repo open", |cx| cx.update(|_, cx| ws.read(cx).name == "other"));
}

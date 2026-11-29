//! treefy's desktop app: the web app's views drawn natively on GPUI, over the same local server (`treefy web --no-ui`), run as a
//! sidecar. One app however often it's launched: a later launch hands its request to the running one and ends.
//!
//!     treefy-desktop [review] [--repo <folder>] [--entry <id>]     a repo (the one around here, else the one opened last)
//!     treefy-desktop treefy://review?repo=<abs path>&entry=<id>    the same, as a link

// The foundation's helpers (components, reads) come before every view that uses them


/// A key with the platform's main modifier: ⌘ on macOS, Ctrl elsewhere (`m!("k")`).
#[cfg(target_os = "macos")]
macro_rules! m {
    ($k:literal) => {
        concat!("cmd-", $k)
    };
}
#[cfg(not(target_os = "macos"))]
macro_rules! m {
    ($k:literal) => {
        concat!("ctrl-", $k)
    };
}

mod api;
mod assets;
mod drive;
mod gpu;
#[cfg(test)]
mod e2e;
#[cfg(test)]
mod harness;
mod highlight;
mod input;
mod instance;
mod perf;
mod select;
mod settings;
mod shell;
mod sound;
mod store;
mod textarea;
mod theme;
mod types;
mod ui;
mod views;

use gpui::{App, AppContext, AsyncApp, Bounds, TitlebarOptions, WindowBounds, WindowHandle, WindowOptions, px, size};
use instance::Request;
use settings::Settings;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use store::{Route, View, Workspace, Workspaces};

/// The sidecar server every window reads through: started once, with the first repo.
struct Sidecar(Option<Arc<api::Server>>);
impl gpui::Global for Sidecar {}

/// The repo the sidecar started in: the first window shows it, a window on any other connects that one.
struct Started(Option<PathBuf>);
impl gpui::Global for Started {}

/// The GPU this launch picked, kept in the settings once a window drew on it.
struct Picked(Option<String>);
impl gpui::Global for Picked {}

fn main() {
    // A panic on the main thread ends the app where it happened, as Zed's does. Unwound, it drops GPUI's app with its windows
    // open: the platform, and so the Wayland connection, goes first, and each window's swapchain is then freed on a closed
    // display, a segfault in libwayland that hides the panic. Nothing waits to be written (the settings and your review are
    // written as they change), and the sidecar ends with its stdin
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report(info);
        if std::thread::current().name() == Some("main") {
            std::process::abort();
        }
    }));
    // The GPU first, while nothing else runs: it sets the environment GPUI's drivers read
    let settings = Settings::load();
    let picked = gpu::prefer(&settings.gpu, settings.adapter.as_deref());
    // TREEFY_T0, nanoseconds since the epoch, is when a timing run started the process
    let t0 = std::env::var("TREEFY_T0")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .map(|n| SystemTime::UNIX_EPOCH + Duration::from_nanos(n));
    if std::env::var("TREEFY_LOG").is_ok() {
        log::set_logger(Box::leak(Box::new(Log(t0.unwrap_or_else(SystemTime::now))))).ok();
        log::set_max_level(log::LevelFilter::Info);
    }
    log::info!("main");
    let cwd = std::env::current_dir().unwrap_or_default();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let request = match instance::parse(&args, &cwd) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("treefy-desktop: {e}");
            std::process::exit(2);
        }
    };
    // A running app takes it: it opens or focuses a window, and this one ends before starting a GPU
    if instance::forward(&request) {
        return;
    }
    // A link to a folder no connected repo holds is never started in: it's asked about first, once a window can ask
    let asked = instance::unknown(&request, &known(settings.last.as_deref(), None));
    let repo = request
        .repo
        .clone()
        .filter(|_| !asked)
        .and_then(|r| api::repo_around(&r).or(Some(r)))
        .or_else(|| api::repo_around(&cwd))
        .or_else(|| settings.last.clone().map(PathBuf::from).filter(|p| p.exists()));
    log::info!("repo found");
    // The server starts while the window and the GPU do
    let (tx, rx) = std::sync::mpsc::channel();
    if let Some(r) = repo.clone() {
        match api::Server::spawn(&r) {
            Ok(starting) => {
                std::thread::spawn(move || tx.send(starting.ready()).ok());
            }
            Err(e) => {
                let _ = tx.send(Err(e));
            }
        }
    }
    let motion = std::thread::spawn(reduced_motion);
    let (later_tx, later_rx) = futures::channel::mpsc::unbounded::<Request>();
    let links = later_tx.clone();
    instance::listen(move |r| {
        let _ = later_tx.unbounded_send(r);
    });

    let app = gpui_platform::application().with_assets(assets::Assets);
    // macOS hands a treefy:// link over as an Apple Event, at launch and while the app runs, never in argv (Linux's %u and
    // Windows' "%1" are): each goes where a later launch's request does
    app.on_open_urls(move |urls| {
        for r in instance::links(&urls) {
            let _ = links.unbounded_send(r);
        }
    });
    let no_args = args.is_empty();
    app.run(move |cx: &mut App| {
        log::info!("app running");
        let mut settings = settings;
        if let Some(r) = &repo {
            settings.last = Some(r.to_string_lossy().into_owned());
        }
        settings.save();
        theme::init(cx, settings);
        cx.set_global(Workspaces::default());
        cx.set_global(Sidecar(None));
        cx.set_global(Started(repo.clone()));
        // A quit stops the sidecar: macOS's ends in exit(), which drops no global. Should the app end otherwise, a crash too, the OS
        // closes the sidecar's stdin, and it ends then (api.rs#Server)
        cx.on_app_quit(|cx| {
            if let Some(s) = cx.global::<Sidecar>().0.clone() {
                s.stop();
            }
            async {}
        })
        .detach();
        cx.set_global(Picked(picked.map(|g| g.id())));
        shell::bind_keys(cx);
        input::bind_keys(cx);
        views::review::bind_keys(cx);
        views::wizard::bind_keys(cx);
        views::files::bind_keys(cx);
        cx.spawn(async move |cx| {
            let reduce = cx.background_spawn(async move { motion.join().unwrap_or(false) }).await;
            cx.update(|cx| cx.set_reduce_motion(reduce));
        })
        .detach();
        let first = Request {
            repo: repo.clone(),
            entry: request.entry.clone().filter(|_| !asked),
            link: false,
        };
        let pending = asked.then(|| request.clone());
        let server = cx.background_spawn(async move {
            rx.recv()
                .unwrap_or_else(|_| Err("no repo here: open one with treefy-desktop --repo <folder>".into()))
        });
        cx.spawn(async move |cx: &mut AsyncApp| {
            use futures::StreamExt;
            let mut later = later_rx;
            let mut server = server.await;
            let (mut first, mut pending) = (first, pending);
            // Started from a link on macOS: the link came as an event, so the first window is its review. With nothing else to
            // start in, it may still be on its way
            if no_args {
                let link = match later.try_recv() {
                    Ok(r) => Some(r),
                    _ if server.is_err() => {
                        let wait = cx.background_executor().timer(Duration::from_secs(2));
                        match futures::future::select(later.next(), Box::pin(wait)).await {
                            futures::future::Either::Left((r, _)) => r,
                            futures::future::Either::Right(_) => None,
                        }
                    }
                    _ => None,
                };
                if let Some(r) = link {
                    if cx.update(|cx| instance::unknown(&r, &known_now(cx))) {
                        pending = Some(r);
                    } else {
                        first = r;
                    }
                }
            }
            // No sidecar yet: the repo a link names starts it, a folder no connected repo holds only once you say so
            if server.is_err() {
                if let Some(p) = pending.take()
                    && trust(&p, cx).await
                {
                    first = p;
                }
                if let Some(top) = first.repo.clone().map(|r| api::repo_around(&r).unwrap_or(r)) {
                    let starting = api::Server::spawn(&top);
                    server = cx.background_spawn(async move { starting.and_then(api::Starting::ready) }).await;
                    cx.update(|cx| {
                        cx.set_global(Started(Some(top.clone())));
                        theme::set(cx, |s| s.last = Some(top.to_string_lossy().into_owned()));
                    });
                }
            }
            let up = cx.update(|cx| match server {
                Ok(s) => {
                    let s = Arc::new(s);
                    store::listen(s.clone(), cx);
                    cx.set_global(Sidecar(Some(s)));
                    open(first, t0, cx);
                    true
                }
                Err(e) => {
                    eprintln!("treefy-desktop: {e}");
                    cx.quit();
                    false
                }
            });
            if !up {
                return;
            }
            if let Some(p) = pending
                && trust(&p, cx).await
            {
                cx.update(|cx| open(p, None, cx));
            }
            // Later launches' requests, and macOS's links: a window for each, or the one showing that repo, focused; a link to a
            // folder no connected repo holds asked about first
            while let Some(r) = later.next().await {
                if cx.update(|cx| instance::unknown(&r, &known_now(cx))) && !trust(&r, cx).await {
                    continue;
                }
                cx.update(|cx| open(r, None, cx));
            }
        })
        .detach();
    });
}

/// Opens a request: focuses the window showing its repo, else opens one; the entry it names in the Review.
fn open(r: Request, t0: Option<SystemTime>, cx: &mut App) {
    let Some(server) = cx.global::<Sidecar>().0.clone() else { return };
    let top = r.repo.as_deref().and_then(api::repo_around);
    // A window already on that repo
    for w in cx.global::<Workspaces>().0.clone().into_iter().filter_map(|w| w.upgrade()) {
        let root = w.read(cx).project.as_ref().and_then(|p| p.root.clone());
        if top.is_none() || root.as_deref().map(Path::new) == top.as_deref() {
            if let Some(handle) = window_of(&w, cx) {
                let _ = handle.update(cx, |_, window, _| window.activate_window());
            }
            if let Some(e) = r.entry.clone() {
                w.update(cx, |w, cx| {
                    w.go(
                        Route {
                            view: View::Review,
                            entry: Some(e),
                            ..Default::default()
                        },
                        cx,
                    )
                });
            }
            return;
        }
    }
    let bounds = Bounds::centered(None, size(px(1440.), px(900.)), cx);
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        titlebar: Some(TitlebarOptions {
            title: Some("treefy".into()),
            ..Default::default()
        }),
        app_id: Some("treefy".into()),
        window_min_size: Some(size(px(640.), px(420.))),
        ..Default::default()
    };
    let entry = r.entry.clone();
    // The first window shows the repo the server started in, unless a link names another; a later one's repo joins the server
    let started = cx.global::<Started>().0.clone();
    let repo = top
        .clone()
        .filter(|t| !cx.global::<Workspaces>().0.is_empty() || started.as_deref() != Some(t.as_path()));
    let opened = cx.open_window(options, move |window, cx| {
        let ws = cx.new(|cx| {
            let mut w = Workspace::new(server.clone(), None, cx);
            if let Some(e) = entry {
                w.route = Route {
                    view: View::Review,
                    entry: Some(e),
                    ..Default::default()
                };
            }
            // A repo the server doesn't serve yet joins it
            if let Some(r) = repo {
                w.connect(r.to_string_lossy().into_owned(), cx);
            }
            w
        });
        if let Some(t0) = t0 {
            timing(&ws, t0, window, cx);
        }
        cx.new(|cx| shell::Root::new(ws, window, cx))
    });
    match opened {
        Ok(_) => {
            // It drew: the next launch starts on that GPU at once
            if let Some(id) = cx.global::<Picked>().0.clone()
                && theme::prefs(cx).adapter.as_deref() != Some(&id)
            {
                theme::set(cx, |s| s.adapter = Some(id));
            }
        }
        Err(e) => {
            eprintln!("treefy-desktop: no window: {e}");
            // Next time GPUI tries every GPU again
            theme::set(cx, |s| s.adapter = None);
        }
    }
}

/// The repos a link may open unasked: the ones connected, the one opened last, and the sidecar's.
fn known(last: Option<&str>, started: Option<&Path>) -> Vec<PathBuf> {
    let mut k = instance::connected();
    k.extend(last.map(PathBuf::from));
    k.extend(started.map(Path::to_path_buf));
    k
}

fn known_now(cx: &App) -> Vec<PathBuf> {
    known(theme::prefs(cx).last.as_deref(), cx.global::<Started>().0.as_deref())
}

/// Asks whether to open the folder a link names, in a window of its own (views/trust.rs).
async fn trust(r: &Request, cx: &mut AsyncApp) -> bool {
    let Some(folder) = r.repo.clone() else { return false };
    let answer = cx.update(|cx| views::trust::ask(&folder, cx));
    answer.await.unwrap_or(false)
}

fn window_of(w: &gpui::Entity<Workspace>, cx: &App) -> Option<WindowHandle<shell::Root>> {
    cx.windows()
        .into_iter()
        .filter_map(|h| h.downcast::<shell::Root>())
        .find(|h| h.read(cx).is_ok_and(|r| r.ws == *w))
}

/// For a timing run: prints when the review first shows painted, and quits when TREEFY_EXIT=1.
fn timing(ws: &gpui::Entity<Workspace>, t0: SystemTime, window: &mut gpui::Window, cx: &mut App) {
    let handle = window.window_handle();
    let done = std::rc::Rc::new(std::cell::Cell::new(false));
    cx.observe(ws, move |ws, cx| {
        if done.get() || ws.read(cx).project.is_none() {
            return;
        }
        done.set(true);
        let _ = handle.update(cx, |_, window, _| {
            window.on_next_frame(move |_, cx| {
                let ms = SystemTime::now().duration_since(t0).map(|d| d.as_secs_f64() * 1e3).unwrap_or(-1.);
                eprintln!("painted {ms:.1} ms");
                if std::env::var("TREEFY_EXIT").is_ok_and(|v| v == "1") {
                    cx.quit();
                }
            })
        });
    })
    .detach();
}

/// The system's reduced-motion setting, from the desktop portal (TREEFY_REDUCED_MOTION=1 or 0 overrides it).
fn reduced_motion() -> bool {
    if let Ok(v) = std::env::var("TREEFY_REDUCED_MOTION") {
        return v == "1";
    }
    #[cfg(target_os = "linux")]
    {
        pollster::block_on(async {
            let settings = ashpd::desktop::settings::Settings::new().await.ok()?;
            settings.read::<u32>("org.freedesktop.appearance", "reduced-motion").await.ok()
        })
        .is_some_and(|v| v == 1)
    }
    #[cfg(not(target_os = "linux"))]
    false
}

/// Prints each log line with the milliseconds since launch (TREEFY_LOG).
struct Log(SystemTime);

impl log::Log for Log {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.level() <= log::Level::Info && !m.target().starts_with("zbus") && !m.target().starts_with("tracing")
    }
    fn log(&self, r: &log::Record) {
        if self.enabled(r.metadata()) {
            let ms = self.0.elapsed().map_or(0., |d| d.as_secs_f64() * 1e3);
            eprintln!("{ms:8.1} {} {}: {}", r.level(), r.target(), r.args());
        }
    }
    fn flush(&self) {}
}

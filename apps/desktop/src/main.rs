//! treefy's desktop app, a first slice on plain GPUI: one review, read from the JSON `treefy review --json` prints.
//!
//!     treefy-desktop <review.json>             a review saved before
//!     treefy-desktop [--repo <dir>] [<word>]   runs the CLI there (TREEFY_CLI, else bun and this repo's cli/treefy.ts)

mod app;
mod atlas;
mod highlight;
mod review;
mod theme;

use gpui::{App, AppContext, Bounds, KeyBinding, TitlebarOptions, WindowBounds, WindowOptions, px, size};
use std::process::Command;
use std::time::{Duration, SystemTime};

fn main() {
    // TREEFY_T0, nanoseconds since the epoch, is when a timing run started the process
    let t0 = std::env::var("TREEFY_T0")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .map(|n| SystemTime::UNIX_EPOCH + Duration::from_nanos(n));
    if std::env::var("TREEFY_LOG").is_ok() {
        log::set_logger(Box::leak(Box::new(Log(t0.unwrap_or_else(SystemTime::now))))).ok();
        log::set_max_level(log::LevelFilter::Info);
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    // The review is read and parsed while the window and the GPU start
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || tx.send(load(&args)).ok());
    let motion = std::thread::spawn(reduced_motion);

    log::info!("main");
    gpui_platform::application().run(move |cx: &mut App| {
        log::info!("app running");
        cx.bind_keys([
            KeyBinding::new("ctrl-k", app::ToggleBox, None),
            KeyBinding::new("escape", app::Dismiss, None),
        ]);
        cx.spawn(async move |cx| {
            let reduce = cx.background_spawn(async move { motion.join().unwrap_or(false) }).await;
            cx.update(|cx| cx.set_reduce_motion(reduce));
        })
        .detach();
        let loaded = cx.background_spawn(async move { rx.recv().unwrap_or_else(|_| Err("the review couldn't be read".into())) });
        let bounds = Bounds::centered(None, size(px(1440.), px(900.)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            titlebar: Some(TitlebarOptions {
                title: Some("treefy".into()),
                ..Default::default()
            }),
            app_id: Some("treefy".into()),
            ..Default::default()
        };
        log::info!("opening the window");
        cx.open_window(options, |window, cx| cx.new(|cx| app::TreefyApp::new(loaded, t0, window, cx)))
            .expect("a window");
        log::info!("window open");
        cx.activate(true);
    });
}

fn load(args: &[String]) -> Result<review::Model, String> {
    let json = match args.first() {
        Some(p) if p.ends_with(".json") => std::fs::read(p).map_err(|e| format!("{p}: {e}"))?,
        _ => {
            let (mut dir, mut word) = (".".to_string(), None);
            let mut it = args.iter();
            while let Some(a) = it.next() {
                match a.as_str() {
                    "--repo" => dir = it.next().cloned().unwrap_or(dir),
                    w => word = Some(w.to_string()),
                }
            }
            let cli = std::env::var("TREEFY_CLI").unwrap_or_else(|_| format!("bun {}/../../cli/treefy.ts", env!("CARGO_MANIFEST_DIR")));
            let mut parts = cli.split_whitespace();
            let mut cmd = Command::new(parts.next().unwrap_or("treefy"));
            cmd.args(parts).arg("review").args(word).arg("--json").current_dir(&dir);
            let out = cmd.output().map_err(|e| format!("{cli}: {e}"))?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
            }
            out.stdout
        }
    };
    let r: review::Review = serde_json::from_slice(&json).map_err(|e| format!("the review's JSON: {e}"))?;
    let m = review::Model::new(r);
    log::info!("review read");
    Ok(m)
}

/// The system's reduced-motion setting, from the desktop portal (TREEFY_REDUCED_MOTION=1 or 0 overrides it).
fn reduced_motion() -> bool {
    if let Ok(v) = std::env::var("TREEFY_REDUCED_MOTION") {
        return v == "1";
    }
    pollster::block_on(async {
        let settings = ashpd::desktop::settings::Settings::new().await.ok()?;
        settings.read::<u32>("org.freedesktop.appearance", "reduced-motion").await.ok()
    })
    .is_some_and(|v| v == 1)
}

/// Prints each log line with the milliseconds since launch.
struct Log(SystemTime);

impl log::Log for Log {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.level() <= log::Level::Info && !m.target().starts_with("zbus") && !m.target().starts_with("tracing")
    }
    fn log(&self, r: &log::Record) {
        if !self.enabled(r.metadata()) {
            return;
        }
        let ms = self.0.elapsed().map_or(0., |d| d.as_secs_f64() * 1e3);
        eprintln!("{ms:8.1} {} {}: {}", r.level(), r.target(), r.args());
    }
    fn flush(&self) {}
}

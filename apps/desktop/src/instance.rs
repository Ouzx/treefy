//! One app, however often it's launched: `treefy-desktop review --repo <abs path> [--entry <id>]`, or the link
//! `treefy://review?repo=<encoded abs path>&entry=<id>` (which Linux and Windows hand over as the only argument, macOS as an Apple Event, once packaging registers the
//! scheme), opens that review. A launch first tries the running app's socket and hands it the request: that one opens or focuses a window
//! for it, and the new process ends before it ever starts a GPU. Unix: a socket in the runtime folder; Windows: a loopback port named in a
//! file of the app's.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};

/// What a launch asks for: a repo (any folder in it), and an entry of it to open in the Review.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Request {
    pub repo: Option<PathBuf>,
    pub entry: Option<String>,
    /// It came as a `treefy://` link, which any web page can open: a folder no repo connected yet holds is asked about first
    #[serde(default)]
    pub link: bool,
}

/// Decodes a percent-encoded query value.
fn dec(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%'
            && i + 3 <= b.len()
            && let Some(v) = std::str::from_utf8(&b[i + 1..i + 3])
                .ok()
                .and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(v);
            i += 3;
            continue;
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A `treefy://review?repo=…&entry=…` link, as the OS passes it.
pub fn parse_url(url: &str) -> Option<Request> {
    let rest = url.strip_prefix("treefy://")?;
    let (what, query) = rest.split_once('?').unwrap_or((rest, ""));
    if what.trim_end_matches('/') != "review" {
        return None;
    }
    let mut r = Request {
        link: true,
        ..Default::default()
    };
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        match k {
            "repo" if !v.is_empty() => r.repo = Some(PathBuf::from(dec(v))),
            "entry" if !v.is_empty() => r.entry = Some(dec(v)),
            _ => {}
        }
    }
    Some(r)
}

/// The launch's arguments: `review --repo <path> [--entry <id>]`, a `treefy://` link, a folder, or nothing (the repo around here, else
/// the one opened last). A relative path is from `cwd`.
pub fn parse(args: &[String], cwd: &Path) -> Result<Request, String> {
    let abs = |p: &str| {
        let p = PathBuf::from(p);
        if p.is_absolute() { p } else { cwd.join(p) }
    };
    let mut r = Request::default();
    let mut it = args.iter().peekable();
    while let Some(a) = it.next() {
        match a.as_str() {
            "review" => {}
            "--repo" => r.repo = Some(abs(it.next().ok_or("--repo takes a folder")?)),
            "--entry" => r.entry = Some(it.next().ok_or("--entry takes a branch:, worktree: or commit: id")?.clone()),
            u if u.starts_with("treefy://") => r = parse_url(u).ok_or_else(|| format!("not a treefy link: {u}"))?,
            p if !p.starts_with('-') => r.repo = Some(abs(p)),
            other => return Err(format!("unknown option {other}")),
        }
    }
    Ok(r)
}

/// The links macOS hands the app as an Apple Event (gpui's `on_open_urls`), at launch and while it runs: each `treefy://` one's request.
pub fn links(urls: &[String]) -> Vec<Request> {
    urls.iter().filter_map(|u| parse_url(u)).collect()
}

/// The repos connected so far, as the local server keeps them for you: repos.json in `$XDG_CONFIG_HOME/treefy`, else `~/.config/treefy`.
pub fn connected() -> Vec<PathBuf> {
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|x| !x.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(|h| PathBuf::from(h).join(".config"))
        })
        .unwrap_or_default();
    std::fs::read(config.join("treefy").join("repos.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Vec<PathBuf>>(&b).ok())
        .unwrap_or_default()
}

/// Whether a request must be asked about first: a link to a folder in none of the repos `known` (connected, the server's, the one
/// opened last). git reads a repo's own config, which can name programs it runs, so a page's link may not open a planted one unasked.
pub fn unknown(r: &Request, known: &[PathBuf]) -> bool {
    let real = |p: &Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    r.link
        && r.repo.as_deref().is_some_and(|folder| {
            let folder = real(folder);
            !known.iter().any(|k| folder.starts_with(real(k)))
        })
}

#[cfg(unix)]
fn socket() -> PathBuf {
    let dir = std::env::var_os("XDG_RUNTIME_DIR")
        .filter(|d| !d.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    dir.join(format!("treefy-desktop-{}.sock", whoami()))
}

#[cfg(unix)]
fn whoami() -> u32 {
    // SAFETY: getuid never fails
    unsafe { libc::getuid() }
}

#[cfg(windows)]
fn port_file() -> PathBuf {
    crate::settings::dir().join("desktop.port")
}

/// Hands a request to the app already running: true when one took it.
pub fn forward(r: &Request) -> bool {
    let line = format!("{}\n", serde_json::to_string(r).unwrap_or_default());
    let answer = |stream: &mut dyn std::io::Read| {
        let mut ok = String::new();
        BufReader::new(stream).read_line(&mut ok).is_ok() && ok.trim() == "ok"
    };
    #[cfg(unix)]
    {
        let Ok(mut s) = std::os::unix::net::UnixStream::connect(socket()) else {
            return false;
        };
        s.write_all(line.as_bytes()).is_ok() && answer(&mut s)
    }
    #[cfg(windows)]
    {
        let Some(port) = std::fs::read_to_string(port_file()).ok().and_then(|p| p.trim().parse::<u16>().ok()) else {
            return false;
        };
        let Ok(mut s) = std::net::TcpStream::connect(("127.0.0.1", port)) else {
            return false;
        };
        s.write_all(line.as_bytes()).is_ok() && answer(&mut s)
    }
}

/// Listens for later launches, each request to `on`, from a thread of its own; false when another app got the socket first.
pub fn listen(on: impl Fn(Request) + Send + 'static) -> bool {
    #[cfg(unix)]
    let listener = {
        let path = socket();
        // A socket no app answers on is a crashed one's
        let _ = std::fs::remove_file(&path);
        match std::os::unix::net::UnixListener::bind(&path) {
            Ok(l) => l,
            Err(_) => return false,
        }
    };
    #[cfg(windows)]
    let listener = {
        let Ok(l) = std::net::TcpListener::bind("127.0.0.1:0") else {
            return false;
        };
        let port = l.local_addr().map(|a| a.port()).unwrap_or(0);
        let _ = std::fs::create_dir_all(crate::settings::dir());
        let _ = std::fs::write(port_file(), port.to_string());
        l
    };
    std::thread::spawn(move || {
        for mut stream in listener.incoming().map_while(std::result::Result::ok) {
            let mut line = String::new();
            if BufReader::new(&mut stream).read_line(&mut line).is_err() {
                continue;
            }
            if let Ok(r) = serde_json::from_str::<Request>(line.trim()) {
                let _ = stream.write_all(b"ok\n");
                on(r);
            }
        }
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_review_link_and_the_review_command() {
        let r = parse_url("treefy://review?repo=%2Fhome%2Fme%2Fmy%20repo&entry=branch%3Awt%2Fx").unwrap();
        assert_eq!(r.repo, Some(PathBuf::from("/home/me/my repo")));
        assert_eq!(r.entry.as_deref(), Some("branch:wt/x"));
        assert_eq!(parse_url("treefy://other?repo=x"), None);
        let args = ["review", "--repo", "/r", "--entry", "worktree:/r/w"].map(String::from);
        let r = parse(&args, Path::new("/")).unwrap();
        assert_eq!(
            (r.repo.unwrap(), r.entry.unwrap()),
            (PathBuf::from("/r"), "worktree:/r/w".to_string())
        );
        assert_eq!(
            parse(&["sub".to_string()], Path::new("/home")).unwrap().repo,
            Some(PathBuf::from("/home/sub"))
        );
        assert!(parse(&["--nope".to_string()], Path::new("/")).is_err());
        assert_eq!(dec("a%2"), "a%2");
        // A link says it is one; a folder typed in a shell doesn't
        assert!(parse(&["treefy://review?repo=%2Fr".to_string()], Path::new("/")).unwrap().link);
        assert!(!parse(&args, Path::new("/")).unwrap().link);
    }

    #[test]
    fn reads_the_links_macos_hands_over_as_an_apple_event() {
        let urls = ["treefy://review?repo=%2Fr&entry=branch%3Ax", "https://example.com", "treefy://other"].map(String::from);
        let r = links(&urls);
        assert_eq!(
            r,
            vec![Request {
                repo: Some(PathBuf::from("/r")),
                entry: Some("branch:x".into()),
                link: true,
            }]
        );
    }

    #[test]
    fn a_link_to_a_folder_no_connected_repo_holds_is_asked_about_and_nothing_else_is() {
        let known = [PathBuf::from("/work/shop")];
        let at = |p: &str, link: bool| Request {
            repo: Some(PathBuf::from(p)),
            entry: None,
            link,
        };
        assert!(!unknown(&at("/work/shop", true), &known));
        assert!(!unknown(&at("/work/shop/src", true), &known));
        assert!(unknown(&at("/work/shopping", true), &known));
        assert!(unknown(&at("/tmp/planted", true), &known));
        // Typed in a shell, or naming no folder: never asked
        assert!(!unknown(&at("/tmp/planted", false), &known));
        assert!(!unknown(&Request { link: true, ..Default::default() }, &known));
        // Through a link to a known one
        #[cfg(unix)]
        {
        let dir = std::env::temp_dir().join(format!("treefy-known-{}", std::process::id()));
        let _ = std::fs::create_dir_all(dir.join("repo"));
        let _ = std::os::unix::fs::symlink(dir.join("repo"), dir.join("alias"));
        assert!(!unknown(&at(&dir.join("alias").to_string_lossy(), true), &[dir.join("repo")]));
        let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

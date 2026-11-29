//! One app, however often it's launched: `treefy-desktop review --repo <abs path> [--entry <id>]`, or the link
//! `treefy://review?repo=<encoded abs path>&entry=<id>` (which the OS hands over as the only argument once packaging registers the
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
    let mut r = Request::default();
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
    }
}

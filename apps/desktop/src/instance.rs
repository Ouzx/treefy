//! One app, however often it's launched: `treefy-desktop review --repo <abs path> [--entry <id>]`, or the link
//! `treefy://review?repo=<encoded abs path>&entry=<id>` (which Linux and Windows hand over as the only argument, macOS as an Apple Event, once packaging registers the
//! scheme), opens that review. A launch first tries the running app's socket and hands it the request: that one opens or focuses a window
//! for it, and the new process ends before it ever starts a GPU. Unix: a socket in a folder only you can open, in the runtime folder;
//! Windows: a loopback port named in your local app data. Each request carries a token made each run and kept beside them, which
//! another user of the machine can't read: on Windows they can reach the port.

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

/// A folder's repo by the git folder it shares, and its own git folder: `git rev-parse --git-common-dir --git-dir`, resolved. A worktree's
/// shared one is its repo's, its own in it (`.git/worktrees/<name>`); a submodule's both sit in its superproject's (`.git/modules/<name>`);
/// a repo merely nested in another's folder has its own.
fn git_dirs(dir: &Path) -> Option<(PathBuf, PathBuf)> {
    // As the server runs git: no fsmonitor program a repo's own config names
    let out = std::process::Command::new("git")
        .args(["-c", "core.fsmonitor=false", "rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"])
        .current_dir(dir)
        .output()
        .ok()?;
    let text = out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())?;
    let mut lines = text.lines().map(|l| std::fs::canonicalize(l.trim()).ok());
    Some((lines.next()??, lines.next()??))
}

/// Whether a request must be asked about first: a link to a folder whose repo is none of the repos `known` (connected, the server's, the
/// one opened last), nor a submodule or worktree of one; a repo nested in a known one's folder (~/Downloads/evil in a dotfiles ~) is
/// another repo. git reads a repo's own config, which can name programs it runs, so a page's link may not open a planted one unasked.
/// The folder's own git folder must lie in the known one too: a planted `wt/` can name any repo's git folder as its common one, and
/// git reads its `config.worktree` once that repo turns on `extensions.worktreeConfig`.
pub fn unknown(r: &Request, known: &[PathBuf]) -> bool {
    r.link
        && r.repo.as_deref().is_some_and(|folder| {
            let Some((common, own)) = git_dirs(folder) else { return true };
            !known
                .iter()
                .filter_map(|k| git_dirs(k))
                .any(|(k, _)| common.starts_with(&k) && own.starts_with(&k))
        })
}

/// A request as a launch hands it over, with the token the running app wrote where only you can read it.
#[derive(Serialize, Deserialize)]
struct Handed {
    token: String,
    request: Request,
}

/// The request a line hands over, when it carries the running app's token: another user of this machine may reach the port (Windows),
/// never the file it's in.
fn take(line: &str, token: &str) -> Option<Request> {
    let h: Handed = serde_json::from_str(line.trim()).ok()?;
    let same = h.token.len() == token.len() && h.token.bytes().zip(token.bytes()).fold(0, |d, (a, b)| d | (a ^ b)) == 0;
    same.then_some(h.request)
}

/// A token made at random each run: 32 bytes from the OS, in hex.
fn token() -> String {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).expect("the OS gives random bytes");
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Whether a folder is yours alone: a folder, no link, owned by you, and no one else may open it.
#[cfg(unix)]
fn owned(dir: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    std::fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && m.uid() == whoami() && m.mode() & 0o077 == 0)
}

/// The folder only you can open where the running app is found, its socket (Unix) or port (Windows) and its token: a folder of treefy's
/// own in the runtime folder (else the temp one), checked to be yours alone; Windows' per-user local app data. None when it isn't.
fn place() -> Option<PathBuf> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let base = std::env::var_os("XDG_RUNTIME_DIR")
            .filter(|d| !d.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let dir = base.join(format!("treefy-desktop-{}", whoami()));
        let _ = std::fs::DirBuilder::new().mode(0o700).create(&dir);
        owned(&dir).then_some(dir)
    }
    #[cfg(windows)]
    {
        let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("treefy");
        std::fs::create_dir_all(&dir).ok()?;
        Some(dir)
    }
}

#[cfg(unix)]
fn whoami() -> u32 {
    // SAFETY: getuid never fails
    unsafe { libc::getuid() }
}

/// Writes a file only you can read, in place of any one there.
fn private(path: &Path, text: &str) -> std::io::Result<()> {
    let _ = std::fs::remove_file(path);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(path)?.write_all(text.as_bytes())
}

/// Hands a request to the app already running: true when one took it.
pub fn forward(r: &Request) -> bool {
    let Some(dir) = place() else { return false };
    let Ok(token) = std::fs::read_to_string(dir.join("token")) else {
        return false;
    };
    let handed = Handed {
        token: token.trim().to_string(),
        request: r.clone(),
    };
    let line = format!("{}\n", serde_json::to_string(&handed).unwrap_or_default());
    let answer = |stream: &mut dyn std::io::Read| {
        let mut ok = String::new();
        BufReader::new(stream).read_line(&mut ok).is_ok() && ok.trim() == "ok"
    };
    #[cfg(unix)]
    {
        let Ok(mut s) = std::os::unix::net::UnixStream::connect(dir.join("socket")) else {
            return false;
        };
        s.write_all(line.as_bytes()).is_ok() && answer(&mut s)
    }
    #[cfg(windows)]
    {
        let Some(port) = std::fs::read_to_string(dir.join("desktop.port")).ok().and_then(|p| p.trim().parse::<u16>().ok()) else {
            return false;
        };
        let Ok(mut s) = std::net::TcpStream::connect(("127.0.0.1", port)) else {
            return false;
        };
        s.write_all(line.as_bytes()).is_ok() && answer(&mut s)
    }
}

/// Listens for later launches, each request that carries this run's token to `on`, from a thread of its own; false when another app got
/// the socket first, or there is no folder only you can open.
pub fn listen(on: impl Fn(Request) + Send + 'static) -> bool {
    let Some(dir) = place() else { return false };
    let token = token();
    #[cfg(unix)]
    let listener = {
        let path = dir.join("socket");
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
        if private(&dir.join("desktop.port"), &port.to_string()).is_err() {
            return false;
        }
        l
    };
    if private(&dir.join("token"), &token).is_err() {
        return false;
    }
    std::thread::spawn(move || {
        for mut stream in listener.incoming().map_while(std::result::Result::ok) {
            let mut line = String::new();
            if BufReader::new(&mut stream).read_line(&mut line).is_err() {
                continue;
            }
            if let Some(r) = take(&line, &token) {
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
        assert!(unknown(&at("/tmp/planted", true), &known));
        // Typed in a shell, or naming no folder: never asked
        assert!(!unknown(&at("/tmp/planted", false), &known));
        assert!(!unknown(&Request { link: true, ..Default::default() }, &known));
    }

    #[test]
    fn a_request_is_taken_only_with_the_running_apps_token() {
        let r = Request {
            repo: Some(PathBuf::from("/r")),
            entry: None,
            link: true,
        };
        let line = |token: &str| {
            serde_json::to_string(&Handed {
                token: token.into(),
                request: r.clone(),
            })
            .unwrap()
        };
        assert_eq!(take(&line("abc"), "abc"), Some(r.clone()));
        assert_eq!(take(&line("abd"), "abc"), None);
        assert_eq!(take(&line("ab"), "abc"), None);
        assert_eq!(take(&line(""), "abc"), None);
        // A bare request, as another user's process sends one, carries none
        assert_eq!(take(&serde_json::to_string(&r).unwrap(), "abc"), None);
        assert_ne!(token(), token());
        assert_eq!(token().len(), 64);
    }

    #[cfg(unix)]
    #[test]
    fn the_running_app_is_found_only_in_a_folder_only_you_can_open() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("treefy-place-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("mine")).unwrap();
        std::fs::set_permissions(dir.join("mine"), std::fs::Permissions::from_mode(0o700)).unwrap();
        assert!(owned(&dir.join("mine")));
        std::fs::create_dir_all(dir.join("open")).unwrap();
        std::fs::set_permissions(dir.join("open"), std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(!owned(&dir.join("open")));
        std::os::unix::fs::symlink(dir.join("mine"), dir.join("link")).unwrap();
        assert!(!owned(&dir.join("link")));
        assert!(!owned(&dir.join("none")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Runs git in `dir` with a made-up author and no signing, as the user's own config may ask for one.
    fn git(dir: &Path, args: &[&str]) {
        let ok = std::process::Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "protocol.file.allow=always"])
            .args(args)
            .current_dir(dir)
            .output()
            .unwrap()
            .status
            .success();
        assert!(ok, "git {args:?}");
    }

    #[test]
    fn a_repo_nested_in_a_known_one_is_unknown_its_own_folders_submodules_and_worktrees_known() {
        let at = |p: &Path| Request {
            repo: Some(p.to_path_buf()),
            entry: None,
            link: true,
        };
        let dir = std::env::temp_dir().join(format!("treefy-nested-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        // A home folder that is a repo (dotfiles), known as the repo around where the app started
        let home = dir.join("home");
        let lib = dir.join("lib");
        for d in [&home, &lib] {
            std::fs::create_dir_all(d.join("src")).unwrap();
            std::fs::write(d.join("src/a.txt"), "a\n").unwrap();
            git(d, &["init", "-q"]);
            git(d, &["add", "."]);
            git(d, &["commit", "-qm", "a"]);
        }
        git(&home, &["submodule", "add", "-q", &lib.to_string_lossy(), "sub"]);
        git(&home, &["worktree", "add", "-q", "-b", "wt/x", &dir.join("wt-x").to_string_lossy()]);
        let evil = home.join("Downloads/evil");
        std::fs::create_dir_all(&evil).unwrap();
        git(&evil, &["init", "-q"]);
        // A planted worktree naming home's git folder as its common one: git reads its config.worktree once home turns that on
        let planted = home.join("Downloads/planted");
        let ran = dir.join("ran");
        git(&home, &["config", "extensions.worktreeConfig", "true"]);
        std::fs::create_dir_all(planted.join("wt")).unwrap();
        for (f, text) in [
            (".git", "gitdir: wt\n".to_string()),
            (".gitattributes", "* filter=a\n".into()),
            ("src/a.txt", "planted\n".into()),
            ("wt/commondir", "../../../.git\n".into()),
            ("wt/HEAD", "ref: refs/heads/master\n".into()),
            ("wt/config.worktree", format!("[filter \"a\"]\n\tclean = touch {}; cat\n", ran.display())),
        ] {
            std::fs::create_dir_all(planted.join(f).parent().unwrap()).unwrap();
            std::fs::write(planted.join(f), text).unwrap();
        }
        std::fs::copy(home.join(".git/index"), planted.join("wt/index")).unwrap();
        let known = [home.clone()];
        assert!(unknown(&at(&evil), &known));
        assert!(unknown(&at(&lib), &known));
        assert!(unknown(&at(&planted), &known));
        assert!(!ran.exists());
        for d in [home.clone(), home.join("src"), home.join("sub"), home.join("sub/src"), dir.join("wt-x")] {
            assert!(!unknown(&at(&d), &known), "{}", d.display());
        }
        // Through a link to a known one
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&home, dir.join("alias")).unwrap();
            assert!(!unknown(&at(&dir.join("alias/src")), &known));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}

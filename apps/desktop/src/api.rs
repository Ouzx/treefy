//! The local server as a sidecar: the app starts `treefy web --no-open --no-ui --port <free port>` in a repo and reads the same HTTP API
//! the web app reads (apps/local/server.ts): projects, reviews, files, blame, history, search, definitions, PRs and their actions, lanes,
//! notes and sessions, tours, your review, and the live events. Every call blocks, so it runs on the background executor.

use serde::Serialize;
use serde::de::DeserializeOwned;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

pub type Result<T> = std::result::Result<T, String>;

/// A change the server tells: in a project's repo (git or a tracked file), or only in your review's file.
#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    pub project: String,
    pub marks: bool,
}

pub struct Server {
    base: String,
    /// `Bearer <the run's key>`, which every route asks for: the server prints it with its address
    auth: String,
    agent: ureq::Agent,
    child: Mutex<Option<Child>>,
    /// The app's end of the sidecar's stdin, never written: the OS closes it when the app ends, however it ends, and the sidecar ends then
    stdin: Mutex<Option<ChildStdin>>,
}

/// The CLI the app runs: TREEFY_CLI (a command line), else `treefy-cli` beside the app's executable (as releases ship it), else, in
/// development, Bun and this repo's apps/cli/treefy.ts.
pub fn cli() -> Vec<String> {
    if let Ok(c) = std::env::var("TREEFY_CLI")
        && !c.trim().is_empty()
    {
        return c.split_whitespace().map(str::to_string).collect();
    }
    let beside = std::env::current_exe().ok().and_then(|e| {
        e.parent()
            .map(|d| d.join(if cfg!(windows) { "treefy-cli.exe" } else { "treefy-cli" }))
    });
    if let Some(b) = beside.filter(|b| b.exists()) {
        return vec![b.to_string_lossy().into_owned()];
    }
    vec!["bun".into(), format!("{}/../cli/treefy.ts", env!("CARGO_MANIFEST_DIR"))]
}

/// A port nothing listens on now, on loopback.
fn free_port() -> Result<u16> {
    let l = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    l.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().http_status_as_error(false).build().into()
}

/// A server started, not yet listening.
pub struct Starting(Child);

impl Starting {
    /// Waits until it listens: it prints its address once it does.
    pub fn ready(self) -> Result<Server> {
        let mut child = self.0;
        let mut out = BufReader::new(child.stdout.take().ok_or("no output")?);
        let mut line = String::new();
        out.read_line(&mut line).map_err(|e| e.to_string())?;
        let Some((base, key)) = address(&line) else {
            let mut err = String::new();
            if let Some(mut e) = child.stderr.take() {
                let _ = e.read_to_string(&mut err);
            }
            let _ = child.kill();
            let err = err.trim().trim_start_matches("treefy: ");
            return Err(if err.is_empty() {
                format!("the server gave no address with a key: {}", line.trim())
            } else {
                err.to_string()
            });
        };
        // Its later words go to the app's log
        if let Some(e) = child.stderr.take() {
            std::thread::spawn(move || {
                for l in BufReader::new(e).lines().map_while(std::result::Result::ok) {
                    log::warn!("server: {l}");
                }
            });
        }
        let stdin = child.stdin.take();
        Ok(Server {
            stdin: Mutex::new(stdin),
            base,
            auth: format!("Bearer {key}"),
            agent: agent(),
            child: Mutex::new(Some(child)),
        })
    }
}

/// The address the server prints once it listens, `http://127.0.0.1:<port>/?key=<key>`: its base and the run's key.
fn address(line: &str) -> Option<(String, String)> {
    let (base, key) = line.trim().split_once("/?key=")?;
    (base.starts_with("http://") && !key.is_empty()).then(|| (base.to_string(), key.to_string()))
}

impl Server {
    /// Starts the server in the repo around `root`: call it from the main thread, which the server goes with when the app ends however
    /// it ends; then wait for it, anywhere, with `ready`.
    pub fn spawn(root: &Path) -> Result<Starting> {
        let port = free_port()?;
        let cli = cli();
        let mut cmd = Command::new(&cli[0]);
        cmd.args(&cli[1..])
            .args(["web", "--no-open", "--no-ui", "--port", &port.to_string()])
            .current_dir(root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "linux")]
        unsafe {
            use std::os::unix::process::CommandExt;
            // The server goes when the thread that started it does: the app's main thread
            cmd.pre_exec(|| {
                libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
                Ok(())
            });
        }
        cmd.spawn().map(Starting).map_err(|e| format!("{}: {e}", cli.join(" ")))
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }

    /// A GET of a path, with the key.
    fn ask(&self, path: &str) -> ureq::RequestBuilder<ureq::typestate::WithoutBody> {
        self.agent.get(self.url(path)).header("authorization", &self.auth)
    }

    fn fail(mut r: ureq::http::Response<ureq::Body>) -> String {
        let status = r.status();
        let text = r.body_mut().read_to_string().unwrap_or_default();
        serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_string))
            .unwrap_or_else(|| format!("{status}"))
    }

    fn read<T: DeserializeOwned>(mut r: ureq::http::Response<ureq::Body>) -> Result<T> {
        let text = r
            .body_mut()
            .with_config()
            .limit(1 << 30)
            .read_to_string()
            .map_err(|e| e.to_string())?;
        serde_json::from_str(&text).map_err(|e| e.to_string())
    }

    /// GET a path's JSON.
    pub fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        let _read = Reading::new();
        let r = self.ask(path).call().map_err(|e| e.to_string())?;
        if !r.status().is_success() {
            return Err(Self::fail(r));
        }
        Self::read(r)
    }

    /// GET a path's JSON, None when the server says there is none (404).
    pub fn get_opt<T: DeserializeOwned>(&self, path: &str) -> Result<Option<T>> {
        let _read = Reading::new();
        let r = self.ask(path).call().map_err(|e| e.to_string())?;
        match r.status().as_u16() {
            404 => Ok(None),
            s if (200..300).contains(&s) => Self::read(r).map(Some),
            _ => Err(Self::fail(r)),
        }
    }

    /// GET a path as text, None when it isn't there (a file on a side that has none).
    pub fn text(&self, path: &str) -> Result<Option<String>> {
        let _read = Reading::new();
        let mut r = self.ask(path).call().map_err(|e| e.to_string())?;
        if !r.status().is_success() {
            return Ok(None);
        }
        r.body_mut()
            .with_config()
            .limit(1 << 30)
            .read_to_string()
            .map(Some)
            .map_err(|e| e.to_string())
    }

    /// What the server keeps (a project, a review, the PRs, the lanes): its copy at once, and the tag of a build behind it when it was a
    /// kept one, to ask for with `after`.
    pub fn kept<T: DeserializeOwned>(&self, path: &str) -> Result<(T, Option<String>)> {
        let _read = Reading::new();
        let r = self.ask(path).call().map_err(|e| e.to_string())?;
        if !r.status().is_success() {
            return Err(Self::fail(r));
        }
        let tag = r.headers().get("x-treefy-kept").and_then(|v| v.to_str().ok()).map(str::to_string);
        Ok((Self::read(r)?, tag))
    }

    /// The build after a kept copy: the new one, or None when it came out the same (204).
    pub fn after<T: DeserializeOwned>(&self, path: &str, tag: &str) -> Result<Option<T>> {
        let sep = if path.contains('?') { '&' } else { '?' };
        let r = self
            .ask(&format!("{path}{sep}after={}", enc(tag)))
            .call()
            .map_err(|e| e.to_string())?;
        match r.status().as_u16() {
            200 => Self::read(r).map(Some),
            204 => Ok(None),
            _ => Err(Self::fail(r)),
        }
    }

    /// POST JSON, and read the JSON answer.
    pub fn post<B: Serialize, T: DeserializeOwned>(&self, path: &str, body: &B) -> Result<T> {
        let _read = Reading::new();
        let r = self
            .agent
            .post(self.url(path))
            .header("authorization", &self.auth)
            .header("content-type", "application/json")
            .send(serde_json::to_string(body).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        if !r.status().is_success() {
            return Err(Self::fail(r));
        }
        Self::read(r)
    }

    /// A write whose answer says nothing: PUT or POST of JSON, or DELETE.
    pub fn send<B: Serialize>(&self, method: &str, path: &str, body: Option<&B>) -> Result<()> {
        let _read = Reading::new();
        let url = self.url(path);
        let auth = self.auth.as_str();
        let r = match (method, body) {
            ("DELETE", _) => self.agent.delete(url).header("authorization", auth).call(),
            ("PUT", Some(b)) => self
                .agent
                .put(url)
                .header("authorization", auth)
                .header("content-type", "application/json")
                .send(serde_json::to_string(b).unwrap_or_default()),
            (_, Some(b)) => self
                .agent
                .post(url)
                .header("authorization", auth)
                .header("content-type", "application/json")
                .send(serde_json::to_string(b).unwrap_or_default()),
            (_, None) => self
                .agent
                .post(url)
                .header("authorization", auth)
                .header("content-type", "application/json")
                .send("{}"),
        }
        .map_err(|e| e.to_string())?;
        if r.status().is_success() { Ok(()) } else { Err(Self::fail(r)) }
    }

    /// Listens to /api/events until the app ends: each change the server tells goes to `on`; a dropped stream is opened again.
    pub fn events(&self, mut on: impl FnMut(Event) -> bool) {
        loop {
            if let Ok(r) = self.ask("/api/events").call() {
                for line in BufReader::new(r.into_body().into_reader())
                    .lines()
                    .map_while(std::result::Result::ok)
                {
                    let Some(data) = line.strip_prefix("data:") else { continue };
                    let Ok(v) = serde_json::from_str::<serde_json::Value>(data.trim()) else {
                        continue;
                    };
                    let Some(project) = v.get("project").and_then(|p| p.as_str()) else {
                        continue;
                    };
                    let marks = v.get("marks").and_then(|m| m.as_bool()).unwrap_or(false);
                    if !on(Event {
                        project: project.to_string(),
                        marks,
                    }) {
                        return;
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }
}

impl Server {
    /// Stops the sidecar: when the app quits (main.rs), and when the server is dropped.
    pub fn stop(&self) {
        self.close_stdin();
        if let Some(mut c) = self.child.lock().ok().and_then(|mut c| c.take()) {
            let _ = c.kill();
            let _ = c.wait();
        }
    }

    /// Closes the app's end of the sidecar's stdin, as the OS does when the app ends.
    pub fn close_stdin(&self) {
        drop(self.stdin.lock().ok().and_then(|mut s| s.take()));
    }

    /// Whether the sidecar has ended.
    #[cfg(test)]
    pub fn exited(&self) -> bool {
        self.child
            .lock()
            .ok()
            .and_then(|mut c| c.as_mut().map(|c| c.try_wait().is_ok_and(|s| s.is_some())))
            .unwrap_or(true)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Percent-encodes a query value, as encodeURIComponent does.
pub fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// The query that names a project, as every route but /api/projects takes it.
pub fn of(project: &str) -> String {
    format!("project={}", enc(project))
}

/// The outermost git repo around a folder, as the server serves it: its top folder, or None outside any repo.
pub fn repo_around(dir: &Path) -> Option<PathBuf> {
    // As the server runs git: no fsmonitor program a repo's own config names
    let out = Command::new("git")
        .args(["-c", "core.fsmonitor=false", "rev-parse", "--show-toplevel"])
        .current_dir(dir)
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| PathBuf::from(String::from_utf8_lossy(&out.stdout).trim()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_a_query_value_as_the_browser_does() {
        assert_eq!(enc("branch:wt/x y&z"), "branch%3Awt%2Fx%20y%26z");
        assert_eq!(enc("ü"), "%C3%BC");
        assert_eq!(of("my repo"), "project=my%20repo");
    }

    #[test]
    fn reads_the_servers_address_and_its_key_from_the_line_it_prints() {
        assert_eq!(
            address("http://127.0.0.1:8733/?key=k-1_x\n"),
            Some(("http://127.0.0.1:8733".into(), "k-1_x".into()))
        );
        // No key, no server to talk to
        assert_eq!(address("http://127.0.0.1:8733/\n"), None);
        assert_eq!(address("http://127.0.0.1:8733/?key=\n"), None);
        assert_eq!(address("treefy: no repo here\n"), None);
    }
}

/// The reads out now, for each move's time (perf.rs): every request but the SSE stream and a kept copy's `after` poll, as the web
/// app's ?perf counts its fetches.
static READS: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

pub fn reads() -> i64 {
    READS.load(std::sync::atomic::Ordering::Relaxed)
}

struct Reading;

impl Reading {
    fn new() -> Self {
        READS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Reading
    }
}

impl Drop for Reading {
    fn drop(&mut self) {
        READS.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
    }
}

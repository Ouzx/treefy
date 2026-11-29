//! How the app looks and behaves, as the web app's settings (apps/local/app/store.ts#Settings), kept in a file of the app's own beside
//! the repos treefy connects: `$XDG_CONFIG_HOME/treefy/desktop.json` (else ~/.config, or the OS's config folder), written whole through a
//! rename. Plus what only the desktop app has: the GPU it draws on, and the repo it opened last.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Settings {
    /// system, light or dark
    pub theme: String,
    /// Trees drawn with lines and dots (modern), or with the text rails the docs hold (classic).
    pub tree: String,
    /// Every node in full; else each on one line, the picked one in full.
    pub details: bool,
    pub sound: bool,
    pub volume: f32,
    /// After a check, go on to the next thing to review.
    pub advance: bool,
    /// Each move's time in a corner, as the web app's ?perf
    pub perf: bool,
    /// Reviewed changes show as one line until opened.
    pub fold: bool,
    /// The files panel shows when a review opens.
    pub files: bool,
    /// A node's section opens under it when its text changed.
    pub sections: bool,
    pub wrap: bool,
    /// The code's font size, in whole pixels, 12 to 15.
    pub code: f32,
    /// The space between lines, a multiple of the usual.
    pub space: f32,
    /// How far a tree's level steps in, a multiple of the usual.
    pub indent: f32,
    /// The whole app's size: 1 is 100%, 0.9 to 1.4.
    pub size: f32,
    /// Code, changes, the Wizard and trees in a column of readable width, not the pane's whole width (⇧L).
    pub centered: bool,
    /// The noise the changes and the files hide: reviewed, tests, generated, deleted, whitespace alone.
    pub hide: Vec<crate::views::noise::Noise>,
    /// The GPU to draw on: "integrated" (the default, low power), "discrete", or a PCI id as `vendor:device` in hex.
    pub gpu: String,
    /// The adapter the last launch drew on, `vendor:device`, so the next starts there at once.
    pub adapter: Option<String>,
    /// The repo opened last, for a launch that names none.
    pub last: Option<String>,
    /// What the web app keeps in the browser, by its key there: a pane shown, a width, a help folded (treefy:root, treefy:flow-fr,
    /// treefy:help:<view>).
    pub kept: std::collections::BTreeMap<String, serde_json::Value>,
    /// The shape each atlas draws in, by atlas (docs, prs): radial, metro, lanes, islands or force.
    pub shapes: std::collections::BTreeMap<String, String>,
    /// The PR states the PR atlas shows; none kept, every one.
    pub pr_states: Option<Vec<String>>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            theme: "system".into(),
            tree: "modern".into(),
            details: false,
            sound: true,
            volume: 0.6,
            advance: true,
            perf: false,
            fold: true,
            files: false,
            sections: false,
            wrap: false,
            code: 13.,
            space: 1.3,
            indent: 1.25,
            size: 1.,
            centered: false,
            hide: vec![],
            gpu: "integrated".into(),
            adapter: None,
            last: None,
            kept: Default::default(),
            shapes: Default::default(),
            pr_states: None,
        }
    }
}

/// treefy's config folder, as the local server's repos.json uses it.
pub fn dir() -> PathBuf {
    if let Some(x) = std::env::var_os("XDG_CONFIG_HOME").filter(|x| !x.is_empty()) {
        return PathBuf::from(x).join("treefy");
    }
    #[cfg(target_os = "windows")]
    if let Some(a) = std::env::var_os("APPDATA") {
        return PathBuf::from(a).join("treefy");
    }
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    home.join(".config").join("treefy")
}

fn file() -> PathBuf {
    dir().join("desktop.json")
}

impl Settings {
    /// The settings kept, each value missing from the file at its default; a code size kept on a half pixel reads as the one above it.
    pub fn load() -> Settings {
        let mut s: Settings = std::fs::read(file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        s.code = s.code.ceil().clamp(12., 15.);
        s.size = s.size.clamp(0.9, 1.4);
        s
    }

    /// Writes them whole, through a rename, so a crash never leaves half a file.
    pub fn save(&self) {
        let f = file();
        let tmp = f.with_extension("json.tmp");
        let ok = std::fs::create_dir_all(dir()).is_ok()
            && serde_json::to_vec_pretty(self).is_ok_and(|b| std::fs::write(&tmp, b).is_ok())
            && std::fs::rename(&tmp, &f).is_ok();
        if !ok {
            log::warn!("settings not saved to {}", f.display());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_missing_values_reads_them_at_their_defaults() {
        let s: Settings = serde_json::from_str(r#"{ "theme": "dark", "code": 12.5 }"#).unwrap();
        assert_eq!(s.theme, "dark");
        assert_eq!(s.indent, 1.25);
        assert_eq!(s.gpu, "integrated");
    }
}

//! What there is to review in a change, as marks (apps/local/app/lib/marks.ts): a code change's mark is its file and a hash of its
//! lines, a node's own mark its doc, name and a hash of its text; how far marks cover a list; where a hunk is, in words; and the
//! revision a mark remembers (apps/local/app/lib/turns.ts#revOf).

use super::moves::body;
use crate::types::{FileChange, Hunk, Review, Target};
use std::collections::{HashMap, HashSet};

/// A short hash of a text (FNV-1a over its UTF-16 units, in base 36), for marks that last only while what they mark stays the same.
pub fn hash(s: &str) -> String {
    let mut h: u32 = 0x811c_9dc5;
    for c in s.encode_utf16() {
        h = (h ^ c as u32).wrapping_mul(0x0100_0193);
    }
    let mut out = vec![];
    loop {
        out.push(char::from_digit(h % 36, 36).unwrap_or('0'));
        h /= 36;
        if h == 0 {
            break;
        }
    }
    out.iter().rev().collect()
}

/// A code change's mark: its file and what its lines say, so a new commit that leaves it alone keeps it reviewed, and one that changes
/// it doesn't; a file with no hunks (-1) by its status.
pub fn change_mark(f: &FileChange, i: Option<usize>) -> String {
    match i.and_then(|i| f.hunks.get(i)) {
        Some(h) => format!("c:{}:{}", f.path, hash(&h.lines.join("\n"))),
        None => format!("c:{}:{}", f.path, f.status),
    }
}

/// A node's own mark, for a node whose change is in its doc alone: the doc, its name (else its id), and what its line, notes and
/// section say, joined by lines as nodeMark joins them.
pub fn node_mark(doc: &str, name: &str, text: &str) -> String {
    format!("n:{doc}#{name}:{}", hash(text))
}

/// A doc as units reads it: its path, its node ids in order, and the own mark of each node changed in its doc alone.
pub struct DocUnits {
    pub doc: String,
    pub order: Vec<String>,
    pub own: HashMap<String, String>,
}

/// A change's key: its file and hunk (None for a file with no hunks), as the web app's hk.
pub type Key = (String, Option<usize>);

/// What there is to review in a change, as marks: each code change, and each node's change in its doc that no code backs.
#[derive(Default, Debug)]
pub struct Units {
    /// Each code change's mark, by its key.
    pub change: HashMap<Key, String>,
    /// The marks a reviewable node stands for, by `doc#id`: its code changes, else its own.
    pub node: HashMap<String, Vec<String>>,
    /// Each doc's marks, its nodes', once each, in the docs' order.
    pub doc: Vec<(String, Vec<String>)>,
    /// The code changes no node explains.
    pub loose: Vec<String>,
    pub all: Vec<String>,
    /// Each code change's file and lines, by its mark: what a mark remembers of what it marked.
    pub lines: HashMap<String, (String, Vec<String>)>,
}

fn hunk_of(i: i64) -> Option<usize> {
    usize::try_from(i).ok()
}

pub fn units(r: &Review, views: &[DocUnits]) -> Units {
    let mut u = Units::default();
    let mut order: Vec<String> = vec![];
    for f in &r.files {
        let list: Vec<Option<usize>> = if f.hunks.is_empty() {
            vec![None]
        } else {
            (0..f.hunks.len()).map(Some).collect()
        };
        for i in list {
            let m = change_mark(f, i);
            if let Some(i) = i {
                u.lines.insert(m.clone(), (f.path.clone(), f.hunks[i].lines.clone()));
            }
            u.change.insert((f.path.clone(), i), m.clone());
            order.push(m);
        }
    }
    for v in views {
        let mut mine: Vec<String> = vec![];
        for id in &v.order {
            let mut keys: Vec<String> = vec![];
            for l in r.links.iter().filter(|l| l.doc == v.doc && l.node == *id) {
                if let Some(m) = u.change.get(&(l.file.clone(), hunk_of(l.hunk)))
                    && !keys.contains(m)
                {
                    keys.push(m.clone());
                }
            }
            if keys.is_empty()
                && let Some(own) = v.own.get(id)
            {
                keys.push(own.clone());
            }
            if keys.is_empty() {
                continue;
            }
            for k in &keys {
                if !mine.contains(k) {
                    mine.push(k.clone());
                }
            }
            u.node.insert(format!("{}#{id}", v.doc), keys);
        }
        u.doc.push((v.doc.clone(), mine));
    }
    let linked: HashSet<Key> = r.links.iter().map(|l| (l.file.clone(), hunk_of(l.hunk))).collect();
    let mut seen = HashSet::new();
    for f in &r.files {
        let list: Vec<Option<usize>> = if f.hunks.is_empty() {
            vec![None]
        } else {
            (0..f.hunks.len()).map(Some).collect()
        };
        for i in list {
            let k = (f.path.clone(), i);
            if !linked.contains(&k) {
                u.loose.push(u.change[&k].clone());
            }
        }
    }
    for m in order.into_iter().chain(views.iter().flat_map(|v| {
        v.order
            .iter()
            .filter_map(|id| u.node.get(&format!("{}#{id}", v.doc)))
            .flatten()
            .cloned()
    })) {
        if seen.insert(m.clone()) {
            u.all.push(m);
        }
    }
    u
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Todo,
    Part,
    Done,
}

/// How far marks cover a list of them; None when there is nothing to review.
pub fn state_of(keys: &[String], marks: &HashSet<String>) -> Option<State> {
    if keys.is_empty() {
        return None;
    }
    let n = count(keys, marks);
    Some(if n == keys.len() {
        State::Done
    } else if n > 0 {
        State::Part
    } else {
        State::Todo
    })
}

pub fn count(keys: &[String], marks: &HashSet<String>) -> usize {
    keys.iter().filter(|k| marks.contains(*k)).count()
}

/// Where a hunk is, in words: the lines it holds after the change, or the ones it removed.
pub fn where_(h: Option<&Hunk>, f: &FileChange) -> String {
    let Some(h) = h else {
        return if f.binary {
            "Binary file".into()
        } else if f.status == "renamed" {
            "Renamed, no lines changed".into()
        } else {
            "No lines".into()
        };
    };
    if h.new_lines > 0 {
        if h.new_lines == 1 {
            format!("Line {}", h.new)
        } else {
            format!("Lines {}–{}", h.new, h.new + h.new_lines - 1)
        }
    } else if h.old_lines == 1 {
        format!("Line {} removed", h.old)
    } else {
        format!("Lines {}–{} removed", h.old, h.old + h.old_lines - 1)
    }
}

/// The lines a hunk spans after the change, for notes and tours; a removal is where it was.
pub fn span(h: Option<&Hunk>) -> Option<(u32, u32)> {
    h.map(|h| (h.new.max(1), (h.new + h.new_lines.max(1)).saturating_sub(1).max(1)))
}

/// A string as JSON.stringify writes it, which serde_json's escapes match.
fn js(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

/// The files of a review as JSON.stringify writes the web app's copy: each object's keys in the order the core makes them.
fn files_json(files: &[FileChange]) -> String {
    let hunk = |h: &Hunk| {
        format!(
            r#"{{"old":{},"oldLines":{},"new":{},"newLines":{},"context":{},"lines":[{}]}}"#,
            h.old,
            h.old_lines,
            h.new,
            h.new_lines,
            js(&h.context),
            h.lines.iter().map(|l| js(l)).collect::<Vec<_>>().join(",")
        )
    };
    let file = |f: &FileChange| {
        format!(
            r#"{{"path":{},"status":{},"hunks":[{}]{}{}}}"#,
            js(&f.path),
            js(&f.status),
            f.hunks.iter().map(hunk).collect::<Vec<_>>().join(","),
            f.from.as_ref().map_or(String::new(), |x| format!(r#","from":{}"#, js(x))),
            if f.binary { r#","binary":true"# } else { "" }
        )
    };
    format!("[{}]", files.iter().map(file).collect::<Vec<_>>().join(","))
}

/// The revision of a change: a branch's head commits, or a hash of what a worktree changed.
pub fn rev_of(r: &Review) -> String {
    match r.target {
        Target::Worktree { .. } => format!("w:{}", hash(&files_json(&r.files))),
        _ => r.repos.iter().map(|x| x.head.as_str()).collect::<Vec<_>>().join(","),
    }
}

/// A hunk's body lines, as drawn.
pub fn lines_of(h: &Hunk) -> Vec<&str> {
    body(&h.lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn review(files: Vec<FileChange>) -> Review {
        Review {
            target: Target::Branch { name: "x".into() },
            repos: vec![],
            docs: vec![],
            files,
            links: vec![],
            flags: vec![],
            root: None,
            variants: vec![],
            flows: vec![],
        }
    }

    #[test]
    fn hashes_as_the_web_app_does() {
        // The web app's hash of the same texts, astral characters as two UTF-16 units
        assert_eq!(hash(""), "ztntfp");
        assert_eq!(hash("a"), "1r9wi7g");
        assert_eq!(hash("héllo 😀\n-x"), "1wdp8ib");
    }

    #[test]
    fn each_code_change_by_its_mark_with_its_file_and_lines() {
        let lines = vec!["-a".to_string(), "+b".to_string()];
        let r = review(vec![FileChange {
            path: "src/a.ts".into(),
            from: None,
            status: "modified".into(),
            binary: false,
            hunks: vec![Hunk {
                old: 1,
                old_lines: 1,
                new: 1,
                new_lines: 1,
                context: String::new(),
                lines: lines.clone(),
            }],
        }]);
        let u = units(&r, &[]);
        let key = change_mark(&r.files[0], Some(0));
        assert_eq!(u.all, vec![key.clone()]);
        assert_eq!(u.lines.get(&key), Some(&("src/a.ts".to_string(), lines)));
        assert_eq!(u.loose, vec![key]);
    }

    #[test]
    fn says_where_a_hunk_is_and_spans_it() {
        let h = |old, ol, new, nl| Hunk {
            old,
            old_lines: ol,
            new,
            new_lines: nl,
            context: String::new(),
            lines: vec![],
        };
        let f = review(vec![]).files.first().cloned().unwrap_or(FileChange {
            path: "a".into(),
            from: None,
            status: "modified".into(),
            binary: false,
            hunks: vec![],
        });
        assert_eq!(where_(Some(&h(3, 2, 4, 1)), &f), "Line 4");
        assert_eq!(where_(Some(&h(3, 2, 4, 3)), &f), "Lines 4–6");
        assert_eq!(where_(Some(&h(3, 2, 4, 0)), &f), "Lines 3–4 removed");
        assert_eq!(span(Some(&h(3, 2, 4, 0))), Some((4, 4)));
        assert_eq!(span(Some(&h(3, 2, 4, 3))), Some((4, 6)));
    }

    #[test]
    fn a_worktrees_revision_hashes_its_files_as_json_stringify_writes_them() {
        let f = FileChange {
            path: "a\"b.ts".into(),
            from: Some("old.ts".into()),
            status: "renamed".into(),
            binary: false,
            hunks: vec![Hunk {
                old: 1,
                old_lines: 0,
                new: 1,
                new_lines: 1,
                context: "fn ü".into(),
                lines: vec!["+x\ty".into()],
            }],
        };
        assert_eq!(
            files_json(&[f]),
            r#"[{"path":"a\"b.ts","status":"renamed","hunks":[{"old":1,"oldLines":0,"new":1,"newLines":1,"context":"fn ü","lines":["+x\ty"]}],"from":"old.ts"}]"#
        );
    }
}

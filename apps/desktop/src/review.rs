//! The review as `treefy review --json` prints it, and what the views read off it: no port of the core, only its JSON.

use gpui::SharedString;
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize)]
pub struct Review {
    pub target: Target,
    pub docs: Vec<Doc>,
    pub files: Vec<File>,
    pub links: Vec<Link>,
    pub flags: Vec<Flag>,
    pub root: Option<String>,
    #[serde(default)]
    pub variants: Vec<Variant>,
    #[serde(default)]
    pub flows: Vec<Flow>,
}

#[derive(Deserialize)]
pub struct Target {
    pub kind: String,
    pub name: Option<String>,
    pub path: Option<String>,
    pub rev: Option<String>,
}

#[derive(Deserialize)]
pub struct Doc {
    pub path: String,
    pub status: String,
    pub title: String,
    pub tree: String,
}

#[derive(Deserialize)]
pub struct File {
    pub path: String,
    #[serde(default)]
    pub hunks: Vec<Hunk>,
}

#[derive(Deserialize)]
pub struct Hunk {
    pub old: u32,
    pub new: u32,
    pub context: String,
    pub lines: Vec<String>,
}

#[derive(Deserialize)]
pub struct Link {
    pub file: String,
    pub hunk: i64,
    pub doc: String,
    pub node: String,
}

#[derive(Deserialize)]
pub struct Flag {
    pub kind: String,
    pub text: String,
    pub file: Option<String>,
}

#[derive(Deserialize)]
pub struct Variant {
    pub label: String,
    #[serde(default)]
    pub docs: Vec<String>,
}

#[derive(Deserialize)]
pub struct Flow {
    pub path: String,
    pub title: String,
}

/// A line of a change: its kind (` `, `+`, `-` or `\`), its numbers before and after, its code without the mark.
pub struct Line {
    pub kind: u8,
    pub old: u32,
    pub new: u32,
    pub text: SharedString,
}

pub struct HunkM {
    pub head: SharedString,
    pub lines: Vec<Line>,
    /// The nodes that explain it, by name.
    pub nodes: Vec<SharedString>,
}

pub struct FileM {
    pub path: SharedString,
    pub hunks: Vec<HunkM>,
    pub adds: u32,
    pub dels: u32,
}

/// A node of a flow, one row of its tree.
pub struct Node {
    pub depth: usize,
    pub diff: u8,
    pub name: SharedString,
    pub rest: SharedString,
    pub kids: bool,
    /// The hunks it explains itself, (file, hunk).
    pub hunks: Vec<(usize, usize)>,
}

pub struct DocM {
    pub path: SharedString,
    pub title: SharedString,
    pub status: SharedString,
    pub nodes: Vec<Node>,
    /// How many hunks its nodes explain.
    pub explains: usize,
}

pub struct FlagM {
    pub kind: SharedString,
    pub text: SharedString,
    pub file: Option<usize>,
}

pub struct Model {
    pub label: SharedString,
    pub files: Vec<FileM>,
    pub docs: Vec<DocM>,
    pub flags: Vec<FlagM>,
    /// The hunks no node explains.
    pub loose: Vec<(usize, usize)>,
    pub adds: u32,
    pub dels: u32,
    pub hunks: usize,
    /// Every branch and worktree with changes, and the flows each changes; every flow by path and title.
    pub variants: Vec<(SharedString, Vec<String>)>,
    pub flows: Vec<(String, SharedString)>,
}

impl Model {
    pub fn new(r: Review) -> Model {
        let file_ix: HashMap<&str, usize> = r.files.iter().enumerate().map(|(i, f)| (f.path.as_str(), i)).collect();
        let doc_ix: HashMap<&str, usize> = r.docs.iter().enumerate().map(|(i, d)| (d.path.as_str(), i)).collect();
        let mut docs: Vec<(DocM, Vec<String>)> = r.docs.iter().map(doc).collect();
        let mut files: Vec<FileM> = r.files.iter().map(file).collect();
        let mut explained = vec![Vec::<bool>::new(); files.len()];
        for (i, f) in files.iter().enumerate() {
            explained[i] = vec![false; f.hunks.len()];
        }
        for l in &r.links {
            let (Some(&f), Some(&d), Ok(h)) = (file_ix.get(l.file.as_str()), doc_ix.get(l.doc.as_str()), usize::try_from(l.hunk)) else {
                continue;
            };
            let (dm, ids) = &mut docs[d];
            let Some(n) = ids.iter().position(|id| *id == l.node) else {
                continue;
            };
            if !dm.nodes[n].hunks.contains(&(f, h)) {
                dm.nodes[n].hunks.push((f, h));
                dm.explains += 1;
            }
            if let Some(hm) = files[f].hunks.get_mut(h) {
                explained[f][h] = true;
                let name = dm.nodes[n].name.clone();
                if !hm.nodes.contains(&name) {
                    hm.nodes.push(name);
                }
            }
        }
        let loose = explained
            .iter()
            .enumerate()
            .flat_map(|(f, hs)| hs.iter().enumerate().filter(|(_, e)| !**e).map(move |(h, _)| (f, h)))
            .collect();
        let flags = r
            .flags
            .iter()
            .map(|g| FlagM {
                kind: g.kind.clone().into(),
                text: g.text.clone().into(),
                file: g.file.as_deref().and_then(|p| file_ix.get(p).copied()),
            })
            .collect();
        // The root first, then the rest as the review lists them
        if let Some(root) = &r.root
            && let Some(i) = docs.iter().position(|(d, _)| d.path.as_ref() == root)
        {
            let d = docs.remove(i);
            docs.insert(0, d);
        }
        let label = match r.target.kind.as_str() {
            "branch" => r.target.name.clone().unwrap_or_default(),
            "worktree" => format!("{} · uncommitted", r.target.path.clone().unwrap_or_default()),
            _ => r.target.rev.clone().unwrap_or_default(),
        };
        Model {
            label: label.into(),
            adds: files.iter().map(|f| f.adds).sum(),
            dels: files.iter().map(|f| f.dels).sum(),
            hunks: files.iter().map(|f| f.hunks.len()).sum(),
            files: std::mem::take(&mut files),
            docs: docs.into_iter().map(|(d, _)| d).collect(),
            flags,
            loose,
            variants: r.variants.into_iter().map(|v| (v.label.into(), v.docs)).collect(),
            flows: r.flows.into_iter().map(|f| (f.path, f.title.into())).collect(),
        }
    }
}

fn file(f: &File) -> FileM {
    let (mut adds, mut dels) = (0, 0);
    let hunks = f
        .hunks
        .iter()
        .map(|h| {
            let (mut old, mut new) = (h.old, h.new);
            let lines = h
                .lines
                .iter()
                .map(|l| {
                    let kind = l.bytes().next().unwrap_or(b' ');
                    let line = Line {
                        kind,
                        old,
                        new,
                        text: l.get(1..).unwrap_or("").to_string().into(),
                    };
                    match kind {
                        b'+' => {
                            adds += 1;
                            new += 1
                        }
                        b'-' => {
                            dels += 1;
                            old += 1
                        }
                        b'\\' => {}
                        _ => {
                            old += 1;
                            new += 1
                        }
                    }
                    line
                })
                .collect();
            HunkM {
                head: format!("@@ -{} +{} @@ {}", h.old, h.new, h.context).into(),
                lines,
                nodes: vec![],
            }
        })
        .collect();
    FileM {
        path: f.path.clone().into(),
        hunks,
        adds,
        dels,
    }
}

/// A doc's tree as rows, each node with its id in its own version of the tree (`0.1.2`, as the core numbers them).
fn doc(d: &Doc) -> (DocM, Vec<String>) {
    let lines: Vec<&str> = d.tree.lines().collect();
    let diff = lines.first().is_some_and(|l| l.trim_start().starts_with("```diff"));
    // Per version (after, before): the id path, and the next child index at each depth
    let mut ver: [(Vec<usize>, Vec<usize>); 2] = Default::default();
    let mut nodes: Vec<Node> = vec![];
    let mut ids = vec![];
    for raw in lines {
        let t = raw.trim_start();
        if t.starts_with("```") || t.starts_with("~~~") {
            continue;
        }
        let (mark, line) = if diff && !raw.is_empty() {
            (raw.as_bytes()[0], &raw[1..])
        } else {
            (b' ', raw)
        };
        let Some((depth, text)) = node_of(line) else {
            // A note goes with the node above it, quieter
            let note = line.trim_matches(|c| c == ' ' || c == '│');
            if let Some(n) = nodes.last_mut()
                && !note.is_empty()
            {
                n.rest = format!("{} {}", n.rest, note).trim().to_string().into();
            }
            continue;
        };
        if depth == 0 && text.starts_with("Legend:") {
            continue;
        }
        let mut id = String::new();
        for (v, (path, next)) in ver.iter_mut().enumerate() {
            if (v == 0 && mark == b'-') || (v == 1 && mark == b'+') {
                continue;
            }
            next.resize(depth + 1, 0);
            next.truncate(depth + 1);
            path.truncate(depth);
            path.push(next[depth]);
            next[depth] += 1;
            if id.is_empty() {
                id = path.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(".");
            }
        }
        let (name, rest) = match text.find(" → ") {
            Some(i) => (&text[..i], &text[i..]),
            None => (text, ""),
        };
        nodes.push(Node {
            depth,
            diff: mark,
            name: name.to_string().into(),
            rest: rest.to_string().into(),
            kids: false,
            hunks: vec![],
        });
        ids.push(id);
    }
    // A node has kids when the row after it is deeper
    for i in 0..nodes.len() {
        nodes[i].kids = nodes.get(i + 1).is_some_and(|n| n.depth > nodes[i].depth);
    }
    let dm = DocM {
        path: d.path.clone().into(),
        title: d.title.clone().into(),
        status: d.status.clone().into(),
        nodes,
        explains: 0,
    };
    (dm, ids)
}

/// A node's depth and text: a branch after only `│` and spaces, or a root at the left edge; None for a note or a gap.
fn node_of(line: &str) -> Option<(usize, &str)> {
    if line.is_empty() {
        return None;
    }
    if !line.starts_with([' ', '│', '├', '└']) {
        return Some((0, line.trim_end()));
    }
    let mut cols = 0;
    for (i, c) in line.char_indices() {
        match c {
            ' ' | '│' => cols += 1,
            '├' | '└' => {
                let rest = &line[i + c.len_utf8()..];
                let rest = rest.trim_start_matches('─');
                return Some((cols / 4 + 1, rest.trim()));
            }
            _ => return None,
        }
    }
    None
}

/// What the changes list shows: every hunk, a file's, a node's (or the nodes' under it), or the code no node explains.
#[derive(Clone, Copy, PartialEq)]
pub enum Filter {
    All,
    File(usize),
    Node(usize, usize),
    Loose,
}

#[derive(Clone, Copy)]
pub enum Row {
    Head(u32, u32),
    Line(u32, u32, u32),
    Gap,
}

impl Model {
    pub fn hunks_of(&self, filter: Filter) -> Vec<(usize, usize)> {
        match filter {
            Filter::All => self
                .files
                .iter()
                .enumerate()
                .flat_map(|(f, fm)| (0..fm.hunks.len()).map(move |h| (f, h)))
                .collect(),
            Filter::File(f) => (0..self.files[f].hunks.len()).map(|h| (f, h)).collect(),
            Filter::Loose => self.loose.clone(),
            Filter::Node(d, n) => {
                let nodes = &self.docs[d].nodes;
                if !nodes[n].hunks.is_empty() {
                    return nodes[n].hunks.clone();
                }
                let under = nodes[n + 1..].iter().take_while(|x| x.depth > nodes[n].depth);
                let mut out: Vec<(usize, usize)> = under.flat_map(|x| x.hunks.iter().copied()).collect();
                out.sort();
                out.dedup();
                out
            }
        }
    }

    pub fn rows(&self, hunks: &[(usize, usize)], folded: impl Fn(usize, usize) -> bool) -> Vec<Row> {
        let mut rows = Vec::with_capacity(hunks.len() * 14);
        for (i, &(f, h)) in hunks.iter().enumerate() {
            if i > 0 {
                rows.push(Row::Gap);
            }
            rows.push(Row::Head(f as u32, h as u32));
            if !folded(f, h) {
                rows.extend((0..self.files[f].hunks[h].lines.len()).map(|l| Row::Line(f as u32, h as u32, l as u32)));
            }
        }
        rows
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_each_node_in_its_own_version() {
        let tree = "```diff\n Root\n ├── a → src/a.ts#a\n-│   └── old\n+│   └── new\n+│        a note\n └── b\n```\n";
        let (d, ids) = doc(&Doc {
            path: "d.md".into(),
            status: "modified".into(),
            title: "D".into(),
            tree: tree.into(),
        });
        assert_eq!(ids, ["0", "0.0", "0.0.0", "0.0.0", "0.1"]);
        assert_eq!((d.nodes[1].name.as_ref(), d.nodes[1].rest.as_ref()), ("a", " → src/a.ts#a"));
        assert!(d.nodes[0].kids && d.nodes[1].kids && !d.nodes[4].kids);
        assert_eq!((d.nodes[2].diff, d.nodes[3].diff), (b'-', b'+'));
        assert_eq!(d.nodes[3].rest.as_ref(), "a note");
    }

    #[test]
    fn links_hunks_to_nodes_and_counts_the_rest_as_loose() {
        let json = r#"{
            "target": { "kind": "branch", "name": "wt/x" },
            "docs": [{ "path": "d.md", "status": "unchanged", "title": "D", "tree": "```text\nRoot\n├── a\n│   └── a1\n└── b\n```\n" }],
            "files": [{ "path": "src/a.ts", "hunks": [
                { "old": 1, "new": 1, "context": "", "lines": [" x", "-y", "+z"] },
                { "old": 9, "new": 9, "context": "", "lines": ["+w"] }
            ] }],
            "links": [{ "file": "src/a.ts", "hunk": 0, "doc": "d.md", "node": "0.0.0", "ref": "src/a.ts#a", "by": "symbol" }],
            "flags": [{ "kind": "unexplained", "file": "src/a.ts", "hunks": [1], "text": "src/a.ts: 1 hunk no node explains" }]
        }"#;
        let m = Model::new(serde_json::from_str(json).unwrap());
        assert_eq!((m.adds, m.dels, m.hunks), (2, 1, 2));
        assert_eq!(m.loose, [(0, 1)]);
        assert_eq!(m.files[0].hunks[0].nodes, ["a1"]);
        assert_eq!(m.flags[0].file, Some(0));
        // A node that explains nothing itself shows what the nodes under it explain
        assert_eq!(m.hunks_of(Filter::Node(0, 1)), [(0, 0)]);
        let rows = m.rows(&m.hunks_of(Filter::All), |_, h| h == 1);
        assert!(matches!(
            rows[..],
            [
                Row::Head(0, 0),
                Row::Line(0, 0, 0),
                Row::Line(0, 0, 1),
                Row::Line(0, 0, 2),
                Row::Gap,
                Row::Head(0, 1)
            ]
        ));
        let line = &m.files[0].hunks[0].lines[2];
        assert_eq!((line.kind, line.old, line.new, line.text.as_ref()), (b'+', 3, 2, "z"));
    }
}

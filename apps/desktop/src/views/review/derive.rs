//! What the Review reads off a review, as the web app derives it (apps/local/app/lib/derive.ts, apps/local/app/lib/marks.ts): each tree
//! doc as the panes read it, the review in numbers, the flags' words, and what there is to review as marks: each code change by its file
//! and lines, each node's change in its doc that no code backs by its doc, name and words. A mark lasts while what it marks stays the
//! same, so a new commit that leaves a change alone keeps it reviewed.

use crate::types::{DocChange, FileChange, Flag, Hunk, Link, Review, SectionChange, fnv};
use crate::views::changes::Change;
use crate::views::tree::{Model, Tree, text_of, touched};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// What each flag kind means, for people (derive.ts#KINDS): its title, what it is about, its tone.
pub fn kind(k: &str) -> (&'static str, &'static str, Tone) {
    match k {
        "unbacked" => ("Unbacked", "A node added or changed with no code change behind it.", Tone::Amber),
        "unexplained" => ("Unexplained", "Code that no node in any flow explains.", Tone::Red),
        "stale" => (
            "Stale",
            "A reference to a file, symbol, line, doc or node that is not there.",
            Tone::Red,
        ),
        "orphan" => ("Orphan", "A section whose heading names no node.", Tone::Purple),
        "unreachable" => ("Unreachable", "A tree doc the root tree cannot reach.", Tone::Purple),
        "overlap" => ("Overlap", "Another worktree changes the same tree doc.", Tone::Blue),
        _ => ("Flag", "", Tone::Amber),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    Amber,
    Red,
    Purple,
    Blue,
    Green,
}

/// The flag kinds in the order Flags lists them.
pub const KIND_ORDER: [&str; 6] = ["unexplained", "unbacked", "stale", "orphan", "unreachable", "overlap"];

/// A tree doc as the review's panes read it: its tree, its sections by node (orphans apart), the nodes whose line, notes, gap or section
/// changed, its flags by node and its own, and its links (derive.ts#DocView).
pub struct DocView {
    pub doc: DocChange,
    pub m: Model,
    pub sections: HashMap<String, SectionChange>,
    pub loose: Vec<SectionChange>,
    pub changed: Vec<String>,
    pub flags: HashMap<String, Vec<Flag>>,
    pub doc_flags: Vec<Flag>,
    pub links: Vec<Link>,
}

/// A doc of a review as the panes read it, its tree as the core parsed it (derive.ts#docView).
pub fn doc_view(r: &Review, doc: DocChange, tree: Arc<Tree>) -> DocView {
    let m = Model::new(tree);
    let mut sections = HashMap::new();
    let mut loose = vec![];
    for s in &doc.sections {
        match &s.node {
            Some(n) => {
                sections.insert(n.clone(), s.clone());
            }
            None => loose.push(s.clone()),
        }
    }
    let changed = m
        .order
        .iter()
        .filter(|id| touched(&m.by_id[*id]) || sections.get(*id).is_some_and(|s: &SectionChange| s.change.is_some()))
        .cloned()
        .collect();
    let mut flags: HashMap<String, Vec<Flag>> = HashMap::new();
    let mut doc_flags = vec![];
    for f in &r.flags {
        if f.doc.as_deref() != Some(doc.path.as_str()) {
            continue;
        }
        match &f.node {
            Some(n) => flags.entry(n.clone()).or_default().push(f.clone()),
            None => doc_flags.push(f.clone()),
        }
    }
    let links = r.links.iter().filter(|l| l.doc == doc.path).cloned().collect();
    DocView {
        doc,
        m,
        sections,
        loose,
        changed,
        flags,
        doc_flags,
        links,
    }
}

/// A review in numbers: flows it changed, files, lines added and removed (derive.ts#stats).
#[derive(Debug, PartialEq, Default)]
pub struct Stats {
    pub flows: usize,
    pub docs: usize,
    pub files: usize,
    pub added: usize,
    pub removed: usize,
    pub flag_count: usize,
}

pub fn stats(r: &Review) -> Stats {
    let (mut added, mut removed) = (0, 0);
    for l in r.files.iter().flat_map(|f| &f.hunks).flat_map(|h| &h.lines) {
        match l.as_bytes().first() {
            Some(b'+') => added += 1,
            Some(b'-') => removed += 1,
            _ => {}
        }
    }
    Stats {
        flows: r.docs.iter().filter(|d| d.status != "unchanged").count(),
        docs: r.docs.len(),
        files: r.files.len(),
        added,
        removed,
        flag_count: r.flags.len(),
    }
}

/// A flag's words without the doc and node it is shown under; git's "hunk" said as the app says it, a change (derive.ts#flagWords).
pub fn flag_words(f: &Flag, names: Option<&HashMap<String, String>>) -> String {
    let node = f.node.as_ref().and_then(|n| names?.get(n));
    let text = match (&f.doc, node) {
        (Some(doc), Some(node)) if f.text.starts_with(&format!("{}: ", format!("{doc} › {node}").trim_end())) => {
            &f.text[format!("{doc} › {node}").trim_end().len() + 2..]
        }
        (Some(doc), _) if f.text.starts_with(&format!("{doc}: ")) => &f.text[doc.len() + 2..],
        _ => &f.text,
    };
    // \b(\d+) hunks?\b → n change(s)
    let mut out = String::new();
    let b = text.as_bytes();
    let mut i = 0;
    while i < b.len() {
        let start_ok = i == 0 || !is_word(b[i - 1]);
        if start_ok && b[i].is_ascii_digit() {
            let mut j = i;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            let rest = &text[j..];
            let n = &text[i..j];
            let hit = [" hunks", " hunk"]
                .iter()
                .find(|w| rest.starts_with(**w) && rest.as_bytes().get(w.len()).is_none_or(|c| !is_word(*c)));
            if let Some(w) = hit {
                out.push_str(&format!("{n} change{}", if n == "1" { "" } else { "s" }));
                i = j + w.len();
                continue;
            }
            out.push_str(n);
            i = j;
            continue;
        }
        let ch = text[i..].chars().next().unwrap_or(' ');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_'
}

/// Lines of a hunk as drawn, with git's no-newline notes left out (derive.ts#body).
pub fn body(lines: &[String]) -> impl Iterator<Item = &String> {
    lines.iter().filter(|l| !l.starts_with('\\'))
}

// Marks (marks.ts)

/// A code change's mark: its file and what its lines say (marks.ts#changeMark).
pub fn change_mark(f: &FileChange, i: Option<usize>) -> String {
    match i {
        None => format!("c:{}:{}", f.path, f.status),
        Some(i) => format!("c:{}:{}", f.path, fnv(&f.hunks[i].lines.join("\n"))),
    }
}

/// A node's own mark, for a node whose change is in its doc alone: the doc, its name, and what its line, notes and section say.
pub fn node_mark(v: &DocView, id: &str) -> String {
    let n = &v.m.by_id[id];
    let sign = |d: Option<crate::views::tree::Diff>| match d {
        Some(crate::views::tree::Diff::Add) => "+",
        Some(crate::views::tree::Diff::Del) => "-",
        None => " ",
    };
    let mut lines = vec![format!("{}{}", sign(n.diff), text_of(&n.spans))];
    lines.extend(n.notes.iter().map(|x| format!("{}{}", sign(x.diff), text_of(&x.spans))));
    if let Some(s) = v.sections.get(id) {
        lines.extend(s.lines.iter().cloned());
    }
    format!("n:{}#{}:{}", v.doc.path, v.m.name(id), fnv(&lines.join("\n")))
}

/// What there is to review in a change, as marks (marks.ts#Units).
#[derive(Default)]
pub struct Units {
    /// Each code change's mark.
    pub change: HashMap<Change, String>,
    /// The marks a reviewable node stands for, by `doc#id`: its code changes, else its own.
    pub node: HashMap<String, Vec<String>>,
    /// Each doc's marks: its nodes', once each.
    pub doc: HashMap<String, Vec<String>>,
    /// The docs, in the review's order.
    pub docs: Vec<String>,
    /// The code changes no node explains.
    pub loose: Vec<String>,
    pub all: Vec<String>,
    /// Each code change's file and lines, by its mark: what a mark remembers of what it marked.
    pub lines: HashMap<String, (String, Vec<String>)>,
    /// Each file's place in the review.
    pub index: HashMap<String, usize>,
}

impl Units {
    /// A link's change, when its file is in the review.
    pub fn of(&self, file: &str, hunk: i64) -> Option<Change> {
        Some(Change {
            file: *self.index.get(file)?,
            hunk: usize::try_from(hunk).ok(),
        })
    }
    /// A change's mark.
    pub fn mark(&self, c: Change) -> Option<&String> {
        self.change.get(&c)
    }
}

/// Each change of a file: its hunks, or the file itself when it has none.
pub fn changes_of(i: usize, f: &FileChange) -> Vec<Change> {
    if f.hunks.is_empty() {
        vec![Change { file: i, hunk: None }]
    } else {
        (0..f.hunks.len()).map(|h| Change { file: i, hunk: Some(h) }).collect()
    }
}

pub fn units<V: std::borrow::Borrow<DocView>>(r: &Review, views: &[V]) -> Units {
    let mut u = Units::default();
    let mut order: Vec<String> = vec![];
    for (i, f) in r.files.iter().enumerate() {
        u.index.insert(f.path.clone(), i);
        for c in changes_of(i, f) {
            let m = change_mark(f, c.hunk);
            if let Some(h) = c.hunk {
                u.lines.insert(m.clone(), (f.path.clone(), f.hunks[h].lines.clone()));
            }
            order.push(m.clone());
            u.change.insert(c, m);
        }
    }
    let mut node_order: Vec<String> = vec![];
    for v in views.iter().map(|v| v.borrow()) {
        let mut mine: Vec<String> = vec![];
        for id in &v.m.order {
            let mut keys: Vec<String> = vec![];
            for l in v.links.iter().filter(|l| &l.node == id) {
                if let Some(m) = u.of(&l.file, l.hunk).and_then(|c| u.change.get(&c))
                    && !keys.contains(m)
                {
                    keys.push(m.clone());
                }
            }
            if keys.is_empty() && v.changed.contains(id) {
                keys.push(node_mark(v, id));
            }
            if keys.is_empty() {
                continue;
            }
            for k in &keys {
                if !mine.contains(k) {
                    mine.push(k.clone());
                }
                node_order.push(k.clone());
            }
            u.node.insert(format!("{}#{id}", v.doc.path), keys);
        }
        u.docs.push(v.doc.path.clone());
        u.doc.insert(v.doc.path.clone(), mine);
    }
    let linked: HashSet<Change> = r.links.iter().filter_map(|l| u.of(&l.file, l.hunk)).collect();
    // In the review's order of changes
    for (i, f) in r.files.iter().enumerate() {
        for c in changes_of(i, f) {
            if !linked.contains(&c) {
                u.loose.push(u.change[&c].clone());
            }
        }
    }
    let mut seen = HashSet::new();
    u.all = order.into_iter().chain(node_order).filter(|k| seen.insert(k.clone())).collect();
    u
}

/// How far marks cover a list of them; None when there is nothing to review (marks.ts#stateOf).
pub use crate::views::tree::State;

pub fn state_of(keys: Option<&[String]>, marks: &HashSet<String>) -> Option<State> {
    let keys = keys.filter(|k| !k.is_empty())?;
    Some(if keys.iter().all(|k| marks.contains(k)) {
        State::Done
    } else if keys.iter().any(|k| marks.contains(k)) {
        State::Part
    } else {
        State::Todo
    })
}

pub fn count(keys: &[String], marks: &HashSet<String>) -> usize {
    keys.iter().filter(|k| marks.contains(*k)).count()
}

/// How much of a list marks cover, 0 to 1.
pub fn share_of(keys: Option<&[String]>, marks: &HashSet<String>) -> f32 {
    match keys {
        Some(k) if !k.is_empty() => count(k, marks) as f32 / k.len() as f32,
        _ => 0.,
    }
}

/// Where a hunk is, in words: the lines it holds after the change, or the ones it removed (marks.ts#where).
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

/// The lines a hunk spans after the change, for notes and tours; a removal is where it was (marks.ts#span).
pub fn span(h: Option<&Hunk>) -> Option<(u32, u32)> {
    h.map(|h| (h.new.max(1), (h.new + h.new_lines.max(1) - 1).max(1)))
}

/// What a scope of the changes panel lists (Review.tsx#changesFor).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    Node,
    Flow,
    File,
    All,
    Loose,
}

/// The changes a scope lists: a node's (else the ones under it), a flow's in its nodes' order, a file's, the loose ones, or all.
pub fn changes_for(scope: Scope, r: &Review, u: &Units, cur: Option<&DocView>, node: Option<&str>, file: Option<&str>) -> Vec<Change> {
    let every = |i: usize| changes_of(i, &r.files[i]);
    let from_links = |list: Vec<&Link>| {
        let order: HashMap<&str, usize> = cur
            .map(|c| c.m.order.iter().enumerate().map(|(k, id)| (id.as_str(), k)).collect())
            .unwrap_or_default();
        let mut list = list;
        list.sort_by_key(|l| order.get(l.node.as_str()).copied().unwrap_or(0));
        let mut seen = HashSet::new();
        list.into_iter()
            .filter_map(|l| u.of(&l.file, l.hunk))
            .filter(|c| seen.insert(*c))
            .collect::<Vec<_>>()
    };
    match (scope, cur, node) {
        (Scope::Node, Some(cur), Some(node)) => {
            let own: Vec<&Link> = cur.links.iter().filter(|l| l.node == node).collect();
            if own.is_empty() {
                let under = format!("{node}.");
                from_links(cur.links.iter().filter(|l| l.node.starts_with(&under)).collect())
            } else {
                from_links(own)
            }
        }
        (Scope::Flow, ..) => cur.map(|c| from_links(c.links.iter().collect())).unwrap_or_default(),
        (Scope::File, ..) => file.and_then(|f| u.index.get(f)).map(|&i| every(i)).unwrap_or_default(),
        (Scope::Loose, ..) => {
            let linked: HashSet<Change> = r.links.iter().filter_map(|l| u.of(&l.file, l.hunk)).collect();
            (0..r.files.len()).flat_map(every).filter(|c| !linked.contains(c)).collect()
        }
        _ => (0..r.files.len()).flat_map(every).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::views::tree::Tree;
    use serde_json::Value;

    fn fixtures() -> Value {
        serde_json::from_str(include_str!("../fixtures.json")).unwrap()
    }

    /// The fixture's review, its docs' trees parsed as the core parsed them.
    fn review() -> (Review, Vec<DocView>) {
        let f = fixtures();
        let r: Review = serde_json::from_value(f["review"].clone()).unwrap();
        let trees: Vec<Tree> = serde_json::from_value(f["docTrees"].clone()).unwrap();
        let views = r
            .docs
            .iter()
            .zip(trees)
            .map(|(d, t)| doc_view(&r, d.clone(), Arc::new(t)))
            .collect();
        (r, views)
    }

    #[test]
    fn hashes_as_the_web_app_does() {
        // marks.ts#hash of a few texts
        assert_eq!(fnv(""), "ztntfp");
        let f = fixtures();
        let (r, _) = review();
        assert_eq!(change_mark(&r.files[2], Some(0)), "c:src/loose.ts:llqd80");
        assert_eq!(change_mark(&r.files[3], None), "c:img/a.png:added");
        assert_eq!(format!("w:{}", fnv(f["rev"][2].as_str().unwrap())), f["rev"][1].as_str().unwrap());
    }

    #[test]
    fn reads_a_doc_and_marks_its_changes_as_the_web_app_does() {
        let f = fixtures();
        let (r, views) = review();
        let v = &views[0];
        let want = &f["views"][0];
        assert_eq!(serde_json::to_value(&v.changed).unwrap(), want["changed"]);
        assert_eq!(
            v.doc_flags.iter().map(|x| x.text.clone()).collect::<Vec<_>>(),
            serde_json::from_value::<Vec<String>>(want["docFlags"].clone()).unwrap()
        );
        assert_eq!(v.flags["0.1"].len(), 1);
        assert_eq!(v.loose.len(), 1);
        for m in want["marks"].as_array().unwrap() {
            assert_eq!(node_mark(v, m[0].as_str().unwrap()), m[1].as_str().unwrap());
        }
        let u = units(&r, &views);
        let key = |c: &Change| format!("{}\u{0}{}", r.files[c.file].path, c.hunk.map_or(-1, |h| h as i64));
        let mut change: Vec<(String, String)> = u.change.iter().map(|(c, m)| (key(c), m.clone())).collect();
        change.sort();
        let mut want_change: Vec<(String, String)> = serde_json::from_value(f["units"]["change"].clone()).unwrap();
        want_change.sort();
        assert_eq!(change, want_change);
        let mut node: Vec<(String, Vec<String>)> = u.node.clone().into_iter().collect();
        node.sort();
        assert_eq!(
            node,
            serde_json::from_value::<Vec<(String, Vec<String>)>>(f["units"]["node"].clone()).unwrap()
        );
        let mut doc: Vec<(String, Vec<String>)> = u.doc.clone().into_iter().collect();
        doc.sort();
        assert_eq!(
            doc,
            serde_json::from_value::<Vec<(String, Vec<String>)>>(f["units"]["doc"].clone()).unwrap()
        );
        assert_eq!(u.loose, serde_json::from_value::<Vec<String>>(f["units"]["loose"].clone()).unwrap());
        assert_eq!(u.all, serde_json::from_value::<Vec<String>>(f["units"]["all"].clone()).unwrap());
        // Each code change remembers its file and lines
        let k = &u.change[&Change { file: 0, hunk: Some(0) }];
        assert_eq!(u.lines[k], ("src/job.ts".to_string(), r.files[0].hunks[0].lines.clone()));
    }

    #[test]
    fn counts_and_words_as_the_web_app_does() {
        let f = fixtures();
        let (r, views) = review();
        let s = stats(&r);
        assert_eq!(
            (s.flows, s.docs, s.files, s.added, s.removed, s.flag_count),
            (
                f["stats"]["flows"].as_u64().unwrap() as usize,
                2,
                4,
                f["stats"]["added"].as_u64().unwrap() as usize,
                f["stats"]["removed"].as_u64().unwrap() as usize,
                3
            )
        );
        for (flag, want) in r.flags.iter().zip(f["flagWords"].as_array().unwrap()) {
            assert_eq!(flag_words(flag, None), want[0].as_str().unwrap());
            assert_eq!(flag_words(flag, Some(&views[0].m.names)), want[1].as_str().unwrap());
        }
        let marks: HashSet<String> = [u_mark(&r, 0)].into();
        let keys = vec![u_mark(&r, 0), "x".to_string()];
        assert_eq!(state_of(Some(&keys), &marks), Some(State::Part));
        assert_eq!(state_of(Some(&[]), &marks), None);
        assert_eq!(share_of(Some(&keys), &marks), 0.5);
        let h = &r.files[0].hunks[0];
        assert_eq!(where_(Some(h), &r.files[0]), "Lines 1–2");
        assert_eq!(where_(None, &r.files[3]), "Binary file");
        assert_eq!(span(Some(h)), Some((1, 2)));
    }

    fn u_mark(r: &Review, i: usize) -> String {
        change_mark(&r.files[i], Some(0))
    }

    #[test]
    fn lists_what_a_scope_holds() {
        let (r, views) = review();
        let u = units(&r, &views);
        let c = |file, hunk| Change { file, hunk };
        assert_eq!(
            changes_for(Scope::Node, &r, &u, Some(&views[0]), Some("0.1"), None),
            [c(0, Some(0))]
        );
        // A node with no change of its own lists the ones under it
        assert_eq!(changes_for(Scope::Node, &r, &u, Some(&views[0]), Some("0"), None), [c(0, Some(1))]);
        assert_eq!(
            changes_for(Scope::Flow, &r, &u, Some(&views[0]), None, None),
            [c(0, Some(1)), c(0, Some(0))]
        );
        assert_eq!(
            changes_for(Scope::File, &r, &u, None, None, Some("src/job.ts")),
            [c(0, Some(0)), c(0, Some(1))]
        );
        assert_eq!(changes_for(Scope::Loose, &r, &u, None, None, None), [c(2, Some(0)), c(3, None)]);
        assert_eq!(changes_for(Scope::All, &r, &u, None, None, None).len(), 5);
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
        let f = FileChange {
            path: "a".into(),
            from: None,
            status: "modified".into(),
            binary: false,
            hunks: vec![],
        };
        assert_eq!(where_(Some(&h(3, 2, 4, 1)), &f), "Line 4");
        assert_eq!(where_(Some(&h(3, 2, 4, 3)), &f), "Lines 4–6");
        assert_eq!(where_(Some(&h(3, 2, 4, 0)), &f), "Lines 3–4 removed");
        assert_eq!(span(Some(&h(3, 2, 4, 0))), Some((4, 4)));
        assert_eq!(span(Some(&h(3, 2, 4, 3))), Some((4, 6)));
    }
}

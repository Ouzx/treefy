//! What the local server's API answers, as the web app reads it (apps/local/app/types.ts and @treefy/core's review): the same JSON, so
//! the desktop app never disagrees with `treefy review`, the web app or the CLI. Fields the app doesn't read are left out; serde skips them.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Something to review: a branch, a worktree's uncommitted changes, or a commit (a range when `from` is set).
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Target {
    Branch {
        name: String,
    },
    Worktree {
        path: String,
    },
    Commit {
        rev: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        from: Option<String>,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
pub struct Commit {
    pub rev: String,
    pub short: String,
    pub subject: String,
    pub author: String,
    pub date: String,
}

/// An entry of a project: a branch, a worktree or a commit to review, with its newest commit and the worktree it's checked out in.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Entry {
    pub id: String,
    pub target: Target,
    pub label: String,
    pub subject: Option<String>,
    pub author: Option<String>,
    pub date: Option<String>,
    pub worktree: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
pub struct Head {
    pub branch: Option<String>,
    pub rev: String,
    #[serde(default)]
    pub dirty: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Attach {
    pub node: String,
    pub doc: String,
    pub at: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Variant {
    pub id: String,
    pub target: Target,
    pub label: String,
    #[serde(default)]
    pub repos: Vec<String>,
    #[serde(default)]
    pub docs: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Flow {
    pub path: String,
    pub title: String,
    pub tree: String,
    #[serde(default)]
    pub attach: Vec<Attach>,
    #[serde(default)]
    pub variants: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
pub struct Catalog {
    pub root: Option<String>,
    #[serde(default)]
    pub variants: Vec<Variant>,
    #[serde(default)]
    pub flows: Vec<Flow>,
}

/// A repo as the app opens it: where HEAD is, its tree docs and variants, and what there is to review.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Project {
    pub name: String,
    pub root: Option<String>,
    pub github: Option<String>,
    #[serde(default)]
    pub head: Head,
    #[serde(default)]
    pub catalog: Catalog,
    #[serde(default)]
    pub entries: Vec<Entry>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Repo {
    pub path: String,
    pub base: String,
    pub head: String,
}

/// A changed section of a tree doc: its lines led by ` `, `+` or `-`, how it changed (`+`, `-`, `~`) and the node it belongs to.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SectionChange {
    pub heading: String,
    pub node: Option<String>,
    pub change: Option<String>,
    #[serde(default)]
    pub lines: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct DocChange {
    pub path: String,
    pub from: Option<String>,
    pub status: String,
    pub title: String,
    pub tree: String,
    #[serde(default)]
    pub sections: Vec<SectionChange>,
    #[serde(default)]
    pub attach: Vec<Attach>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Hunk {
    pub old: u32,
    #[serde(rename = "oldLines")]
    pub old_lines: u32,
    pub new: u32,
    #[serde(rename = "newLines")]
    pub new_lines: u32,
    pub context: String,
    pub lines: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct FileChange {
    pub path: String,
    pub from: Option<String>,
    pub status: String,
    #[serde(default)]
    pub binary: bool,
    #[serde(default)]
    pub hunks: Vec<Hunk>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct LinkLines {
    pub side: String,
    pub first: u32,
    pub last: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Link {
    pub file: String,
    pub hunk: i64,
    pub doc: String,
    pub node: String,
    #[serde(rename = "ref")]
    pub reference: String,
    pub by: String,
    pub lines: Option<LinkLines>,
}

/// What a machine can tell before anyone reads: `kind` (unexplained, unbacked, stale, orphan, unreachable, overlap) and `text`, with
/// what it's about.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Flag {
    pub kind: String,
    pub text: String,
    pub file: Option<String>,
    #[serde(default)]
    pub hunks: Vec<usize>,
    pub doc: Option<String>,
    pub node: Option<String>,
    #[serde(rename = "ref")]
    pub reference: Option<String>,
    pub heading: Option<String>,
    pub worktree: Option<String>,
    pub branch: Option<String>,
}

/// One review: the tree docs a change touches, its code changes, the links between them and the flags. `treefy review --json` adds the
/// catalog's fields (root, variants, flows); the server's /api/review doesn't.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Review {
    pub target: Target,
    #[serde(default)]
    pub repos: Vec<Repo>,
    #[serde(default)]
    pub docs: Vec<DocChange>,
    #[serde(default)]
    pub files: Vec<FileChange>,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub flags: Vec<Flag>,
    pub root: Option<String>,
    #[serde(default)]
    pub variants: Vec<Variant>,
    #[serde(default)]
    pub flows: Vec<Flow>,
}

/// What a mark remembers: the revision and time it was made at, and a code change's file and lines.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Marked {
    pub rev: String,
    pub at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lines: Option<Vec<String>>,
}

/// What you said of a change at a revision: approved, or changes requested.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Verdict {
    pub kind: String,
    pub rev: String,
    pub at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Seen {
    pub rev: String,
    pub at: String,
}

/// Your review of one entry, as every app keeps it in `.git/treefy/review.json` (GET /api/marks).
#[derive(Clone, Debug, Deserialize, Serialize, Default, PartialEq)]
pub struct Reviewed {
    #[serde(default)]
    pub marks: Vec<String>,
    #[serde(default)]
    pub marked: BTreeMap<String, Marked>,
    #[serde(default)]
    pub answers: BTreeMap<String, String>,
    pub verdict: Option<Verdict>,
    pub seen: Option<Seen>,
}

/// A change to an entry's review (POST /api/marks): marks made with what each remembers, or taken back; answers ("" removes one); the
/// verdict set, or cleared with `Some(None)`; when you looked.
#[derive(Clone, Debug, Serialize, Default)]
pub struct ReviewChange {
    pub entry: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mark: Option<BTreeMap<String, Marked>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unmark: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answers: Option<BTreeMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verdict: Option<Option<Verdict>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen: Option<Seen>,
}

/// What a note or a tour step points at: a node of a tree doc (by its label), lines of a file, a symbol, a PR, and the words picked.
#[derive(Clone, Debug, Deserialize, Serialize, Default, PartialEq)]
pub struct Anchor {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub doc: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lines: Option<(u32, u32)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quote: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Suggest {
    pub from: String,
    pub to: String,
}

/// A note to the agent in a review session: must-fix, question or FYI, on a place or on nothing; resolved with the agent's reply.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Note {
    pub id: String,
    pub session: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<String>,
    pub at: Anchor,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refs: Option<Vec<Anchor>>,
    pub text: String,
    pub created: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suggest: Option<Suggest>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Session {
    pub id: String,
    pub started: Option<String>,
    pub title: String,
    pub notes: usize,
    pub open: usize,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Sessions {
    pub active: Option<String>,
    pub sessions: Vec<Session>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct TourStep {
    pub title: String,
    pub at: Anchor,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Tour {
    pub entry: String,
    pub title: String,
    pub intro: Option<String>,
    pub steps: Vec<TourStep>,
    pub written: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct FailingCheck {
    pub name: String,
    pub url: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Checks {
    pub state: String,
    pub pass: u32,
    pub fail: u32,
    pub pending: u32,
    #[serde(default)]
    pub failing: Vec<FailingCheck>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Conflict {
    pub with: String,
    pub files: Vec<String>,
}

/// A PR, or a branch here with none, as the PR atlas draws it.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Pr {
    pub id: String,
    pub number: Option<u64>,
    pub title: String,
    /// open, draft, merged, closed or local
    pub state: String,
    pub base: String,
    pub head: String,
    pub parent: Option<String>,
    pub author: Option<String>,
    pub created: String,
    pub closed: Option<String>,
    pub url: Option<String>,
    #[serde(default)]
    pub additions: u64,
    #[serde(default)]
    pub deletions: u64,
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default)]
    pub mentions: Vec<String>,
    pub entry: Option<String>,
    pub tip: Option<String>,
    pub sha: Option<String>,
    pub updated: Option<String>,
    pub checks: Option<Checks>,
    pub review: Option<String>,
    pub merge: Option<String>,
    pub conflicts: Option<Vec<Conflict>>,
    pub auto: Option<String>,
    pub worktree: Option<String>,
    #[serde(default)]
    pub restack: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PrGraph {
    pub base: String,
    pub source: String,
    pub prs: Vec<Pr>,
    pub method: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct PrLink {
    pub from: String,
    pub to: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Lane {
    pub name: String,
    pub tip: Commit,
    pub fork: String,
    pub at: i64,
    pub ahead: u32,
    pub behind: u32,
    pub on: Option<String>,
    pub own: Option<u32>,
    pub worktree: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Lanes {
    pub base: String,
    pub commits: Vec<Commit>,
    pub lanes: Vec<Lane>,
    #[serde(default)]
    pub more: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Hit {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Hits {
    pub hits: Vec<Hit>,
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Def {
    pub path: String,
    pub lines: (u32, u32),
    pub text: String,
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Defs {
    pub defs: Vec<Def>,
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct BlameLine {
    pub rev: String,
    pub from: u32,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Previous {
    pub rev: String,
    pub path: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct BlameCommit {
    pub short: String,
    pub subject: String,
    pub author: String,
    pub date: String,
    pub previous: Option<Previous>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Blame {
    pub lines: Vec<BlameLine>,
    pub commits: BTreeMap<String, BlameCommit>,
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Files {
    pub files: Vec<String>,
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CommitList {
    pub commits: Vec<Commit>,
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct History {
    pub commits: Vec<Commit>,
    pub lines: (u32, u32),
    pub cut: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Picks {
    pub base: String,
    pub commits: Vec<Commit>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Interdiff {
    pub files: Vec<FileChange>,
    pub base: Vec<String>,
}

/// A side of a review a file is read from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Base,
    Head,
}

impl Side {
    pub fn as_str(self) -> &'static str {
        match self {
            Side::Base => "base",
            Side::Head => "head",
        }
    }
}

/// A file's outline, as the box's `@` lists it (GET /api/outline): a Markdown file's headings, else its definitions as the core finds
/// them; `path` is its names from the outermost, as a code reference writes it.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct OutlineSymbol {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub line: u32,
    pub end: u32,
    pub depth: u32,
}

/// A code place a node names (GET /api/nodes).
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct NodePlace {
    pub path: String,
    pub line: Option<u32>,
    pub symbol: Option<String>,
}

/// A node of a tree doc by its id, with its name (its label, else its text) and the code places it names.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct FlowNode {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub places: Vec<NodePlace>,
}

/// A flow's nodes, as the core parses its tree: the catalog's, or on an entry the review's own trees for the docs it changes.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct FlowNodes {
    pub doc: String,
    pub title: String,
    pub nodes: Vec<FlowNode>,
}

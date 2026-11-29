//! The inbox's rules, as the web app's (apps/local/app/lib/inbox.ts, turns.ts, intent.ts, prs.ts#headOf, util.ts#ago and #plural,
//! derive.ts#stats): which section each branch, worktree and PR sits in and why, whose turn a change is, the revision it is at, a
//! row's review read ahead on intent, and which PRs changed since you looked. Ported with the web app's tests, so the two apps never
//! disagree.

use crate::types::{Entry, FileChange, Lane, Note, Pr, PrGraph, Review, Seen, Target, Verdict};
use std::collections::{BTreeMap, HashSet};
use std::time::{Duration, Instant};

/// The inbox's sections, in Overview's order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Section {
    Yours,
    Agent,
    Merge,
    Writing,
    Merged,
}

/// The sections in Overview's order: your turn, the agent's, ready to merge, in progress, merged lately.
pub const SECTIONS: [Section; 5] = [Section::Yours, Section::Agent, Section::Merge, Section::Writing, Section::Merged];

/// What a row offers next: its review, Merge when ready, Clean up, or Review in a worktree for a PR whose branch isn't here.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Next {
    Review,
    Merge,
    Cleanup,
    Checkout,
}

/// How long a change still counts as being written after its newest commit, in ms.
pub const WRITING: i64 = 5 * 60_000;
/// How long a merged PR whose branch is gone stays in merged lately, in ms.
pub const LATELY: i64 = 7 * 86_400_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Kind {
    #[default]
    Branch,
    Worktree,
    Pr,
}

/// A change as the inbox sorts it: what turn_of reads (its revision once its review is read), and what its PR and worktree say.
#[derive(Clone, Debug, Default)]
pub struct Change<'a> {
    pub kind: Kind,
    pub pr: Option<&'a Pr>,
    /// ISO 8601: its newest commit.
    pub date: Option<&'a str>,
    /// The worktree its branch is checked out in has uncommitted changes.
    pub dirty: bool,
    pub rev: Option<String>,
    /// The head its review read in its own repo (head_of): what its marks and an approval here are for.
    pub head: Option<&'a str>,
    pub notes: Vec<&'a Note>,
    pub seen: Option<&'a Seen>,
    pub verdict: Option<&'a Verdict>,
    /// Every change of it marked reviewed here.
    pub marked: bool,
    /// A PR whose branch isn't here changed since you looked (is_news).
    pub news: bool,
    /// Other PRs merge into its branch (the base, a dev or main): never one to clean up.
    pub into: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Sorted {
    pub section: Section,
    pub why: String,
    pub next: Option<Next>,
}

fn sorted(section: Section, why: impl Into<String>, next: Option<Next>) -> Sorted {
    Sorted {
        section,
        why: why.into(),
        next,
    }
}

/// A string as JavaScript reads it in a condition: present and not empty.
fn truthy(s: &Option<String>) -> bool {
    s.as_deref().is_some_and(|x| !x.is_empty())
}

fn live(p: Option<&Pr>) -> bool {
    p.is_some_and(|p| matches!(p.state.as_str(), "open" | "draft" | "local"))
}

/// The section a change sits in, why in a few words, and what to do next; none for a closed PR, or one merged over a week ago whose
/// branch is gone (inbox.ts#sortOf). Merged: clean-up offered while its branch is here and hasn't moved past what merged. The agent's:
/// a must-fix open or changes requested, or on GitHub for a PR not reviewed here. Ready to merge: approved here or on GitHub, or every
/// change reviewed, its checks passing or running; failing checks or a conflict with its base make it the agent's again. In progress:
/// still being written, with no verdict and nothing looked at as it is. Else yours: ready, or new since you looked.
pub fn sort_of(c: &Change, now: i64) -> Option<Sorted> {
    let p = c.pr;
    let look = if c.kind == Kind::Pr && p.is_none_or(|p| p.entry.is_none()) {
        Next::Checkout
    } else {
        Next::Review
    };
    if let Some(p) = p
        && p.state == "merged"
        && (c.kind == Kind::Pr || !truthy(&p.sha) || p.tip == p.sha)
    {
        if p.entry.is_some() && c.into {
            return Some(sorted(
                Section::Merged,
                "merged; other PRs merge into its branch, which stays",
                None,
            ));
        }
        if p.entry.is_some() {
            let why = if truthy(&p.worktree) {
                "merged; its branch and worktree are still here"
            } else {
                "merged; its branch is still here"
            };
            return Some(sorted(Section::Merged, why, Some(Next::Cleanup)));
        }
        return p
            .closed
            .as_deref()
            .and_then(ms)
            .filter(|closed| now - closed < LATELY)
            .map(|_| sorted(Section::Merged, "merged", None));
    }
    // A closed or merged PR is no longer the branch's
    let pr = if live(p) { p } else { None };
    if c.kind == Kind::Pr && pr.is_none() {
        return None;
    }
    let t = c.rev.as_deref().map(|rev| turn_of(rev, &c.notes, c.seen, c.verdict));
    if let Some(t) = t.as_ref().filter(|t| t.turn == Turn::Agent) {
        return Some(sorted(Section::Agent, t.why.clone(), Some(look)));
    }
    let review = pr.and_then(|p| p.review.as_deref());
    if t.is_none() && review == Some("changes") {
        return Some(sorted(Section::Agent, "changes requested on GitHub", Some(look)));
    }
    // Looked at as it is now: nothing in it was written since
    let looked = c.seen.is_some_and(|s| Some(s.rev.as_str()) == c.rev.as_deref());
    if pr.is_some_and(|p| p.state == "draft") && !looked {
        return Some(sorted(Section::Writing, "a draft PR", Some(look)));
    }
    let state = t.as_ref().and_then(|t| t.state);
    let how = match state {
        Some(State::Changes) => None,
        Some(State::Approved) => Some("approved"),
        None if review == Some("approved") => Some("approved on GitHub"),
        None if c.marked => Some("every change reviewed"),
        None => None,
    };
    if let Some(how) = how {
        if let Some(pr) = pr {
            if pr.checks.as_ref().is_some_and(|k| k.state == "fail") {
                return Some(sorted(Section::Agent, format!("{how}, but its checks fail"), Some(look)));
            }
            if pr.merge.as_deref() == Some("conflicts") {
                return Some(sorted(
                    Section::Agent,
                    format!("{how}, but it conflicts with {}", pr.base),
                    Some(look),
                ));
            }
        }
        let open = pr.is_some_and(|p| p.state == "open" && p.number.is_some_and(|n| n != 0) && truthy(&p.sha));
        // GitHub merges its own head: one reviewed here only when it's the head this review read, unless GitHub approved it
        let unseen = open && review != Some("approved") && c.head != pr.and_then(|p| p.sha.as_deref());
        let mut why = vec![how];
        if let Some(k) = pr.and_then(|p| p.checks.as_ref()) {
            why.push(if k.state == "pending" { "checks running" } else { "checks passing" });
        }
        if c.kind == Kind::Worktree {
            why.push("not committed yet");
        } else if pr.is_some_and(|p| p.state == "draft") {
            why.push("still a draft");
        } else if pr.is_none_or(|p| p.number.is_none_or(|n| n == 0)) {
            why.push("no PR yet");
        }
        if unseen {
            why.push("GitHub's head isn't the one reviewed here");
        }
        let why = why.join(", ");
        if pr.is_some_and(|p| truthy(&p.auto)) {
            return Some(sorted(Section::Merge, format!("{why}; auto-merge on"), None));
        }
        let next = if open && !unseen { Next::Merge } else { look };
        return Some(sorted(Section::Merge, why, Some(next)));
    }
    let fresh = c.date.and_then(ms).is_some_and(|d| now - d < WRITING);
    if c.verdict.is_none() && state.is_none() && !looked && (c.kind == Kind::Worktree || c.dirty || fresh) {
        let why = if c.kind == Kind::Worktree {
            "uncommitted changes"
        } else if c.dirty {
            "uncommitted changes in its worktree"
        } else {
            "committed in the last few minutes"
        };
        return Some(sorted(Section::Writing, why, Some(look)));
    }
    if c.kind == Kind::Pr {
        let pr = pr?;
        let why = if c.news {
            "changed since you looked"
        } else if pr.review.as_deref() == Some("required") {
            "review required"
        } else if pr.entry.is_some() {
            "no change of its own here"
        } else {
            "its branch isn't here"
        };
        return Some(sorted(Section::Yours, why, Some(look)));
    }
    let why = match t {
        Some(t) => t.why,
        None if c.seen.is_some() => "waiting on your review".into(),
        None => "not reviewed yet".into(),
    };
    Some(sorted(Section::Yours, why, Some(Next::Review)))
}

/// The change a lane of where work stands opens, and whose section it shows: its branch's; its worktree's when only uncommitted changes
/// there show it, as a fresh agent's worktree has, since its branch has none of its own to review (inbox.ts#laneEntry).
pub fn lane_entry(l: &Lane, dirty: &HashSet<String>) -> String {
    match &l.worktree {
        Some(w) if l.ahead == 0 && dirty.contains(w) => format!("worktree:{w}"),
        _ => format!("branch:{}", l.name),
    }
}

/// A row of the inbox: a branch or worktree here, with its branch's PR; or a PR with no row here, by its own id.
#[derive(Clone, Debug)]
pub struct Row<'a> {
    pub id: String,
    pub entry: Option<&'a Entry>,
    pub pr: Option<&'a Pr>,
    /// The worktree its branch is checked out in has uncommitted changes.
    pub dirty: bool,
}

fn rank(state: &str) -> u8 {
    match state {
        "open" | "draft" => 0,
        "local" => 1,
        "merged" => 2,
        _ => 3,
    }
}

/// Every branch and worktree here, a branch with its PR (an open or draft one first, then the newest), then each PR whose branch has
/// no row: not here, or here with no change of its own left. A branch with no PR is its own row only; a commit is none (inbox.ts#rowsOf).
pub fn rows_of<'a>(entries: &'a [Entry], prs: &'a [Pr]) -> Vec<Row<'a>> {
    let commit = |e: &Entry| matches!(e.target, Target::Commit { .. });
    let ids: HashSet<&str> = entries.iter().filter(|e| !commit(e)).map(|e| e.id.as_str()).collect();
    // Each branch's PRs, by its entry: an open or draft one first, then the newest
    let mut by: std::collections::HashMap<(&str, &str), &Pr> = std::collections::HashMap::new();
    for p in prs {
        if let Some(e) = p.entry.as_deref() {
            let k = (p.head.as_str(), e);
            let better = |q: &Pr| {
                (rank(&p.state), std::cmp::Reverse(p.number.unwrap_or(0))) < (rank(&q.state), std::cmp::Reverse(q.number.unwrap_or(0)))
            };
            if by.get(&k).is_none_or(|q| better(q)) {
                by.insert(k, p);
            }
        }
    }
    let mut rows: Vec<Row> = entries
        .iter()
        .filter(|e| !commit(e))
        .map(|e| {
            let pr = match &e.target {
                Target::Branch { name } => by.get(&(name.as_str(), e.id.as_str())).copied(),
                _ => None,
            };
            let dirty = e.worktree.as_ref().is_some_and(|w| ids.contains(format!("worktree:{w}").as_str()));
            Row {
                id: e.id.clone(),
                entry: Some(e),
                pr,
                dirty,
            }
        })
        .collect();
    for p in prs {
        if p.number.is_some_and(|n| n != 0) && !p.entry.as_deref().is_some_and(|e| ids.contains(e)) {
            rows.push(Row {
                id: p.id.clone(),
                entry: None,
                pr: Some(p),
                dirty: false,
            });
        }
    }
    rows
}

/// The sections with rows, in their order, each newest first: a row with no date, a worktree being written, first (inbox.ts#groupOf).
/// `of` gives a row's section and the date it sorts by.
pub fn group_of<T>(rows: Vec<T>, of: impl Fn(&T) -> (Section, Option<&str>)) -> Vec<(Section, Vec<T>)> {
    let at = |r: &T| of(r).1.map_or(i64::MAX, |d| ms(d).unwrap_or(i64::MIN));
    let mut by: Vec<(Section, Vec<T>)> = SECTIONS.iter().map(|s| (*s, vec![])).collect();
    for r in rows {
        let s = of(&r).0;
        if let Some((_, list)) = by.iter_mut().find(|(x, _)| *x == s) {
            list.push(r);
        }
    }
    for (_, list) in &mut by {
        // Stable, as Array.prototype.sort is: rows of one date keep their order
        list.sort_by_cached_key(|r| std::cmp::Reverse(at(r)));
    }
    by.retain(|(_, list)| !list.is_empty());
    by
}

// Whose turn (turns.ts)

/// Whose move a change waits on: yours, the agent's, or nobody's once you approved it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Turn {
    Yours,
    Agent,
    Done,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum State {
    Approved,
    Changes,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Turned {
    pub state: Option<State>,
    pub turn: Turn,
    pub why: String,
}

/// A change's state and whose turn it is, from its revision, the notes on it in the session shown, when you last looked and what you
/// said of it (turns.ts#turnOf). Changes requested while a must-fix is open or you asked for them, approved at the revision you approved.
/// Your turn when it changed or the agent answered since you looked, or nothing waits on the agent; the agent's while a must-fix is open.
pub fn turn_of(rev: &str, notes: &[&Note], seen: Option<&Seen>, verdict: Option<&Verdict>) -> Turned {
    let must = notes
        .iter()
        .filter(|n| n.kind.as_deref() == Some("must-fix") && !truthy(&n.resolved))
        .count();
    let state = if must > 0 || verdict.is_some_and(|v| v.kind == "changes") {
        Some(State::Changes)
    } else if verdict.is_some_and(|v| v.kind == "approved" && v.rev == rev) {
        Some(State::Approved)
    } else {
        None
    };
    let out = |turn, why: String| Turned { state, turn, why };
    let Some(seen) = seen else {
        return out(Turn::Yours, "not reviewed yet".into());
    };
    if seen.rev != rev {
        return out(Turn::Yours, "new changes since you looked".into());
    }
    let at = ms(&seen.at);
    let answers = notes
        .iter()
        .filter(|n| {
            n.resolved
                .as_deref()
                .filter(|r| !r.is_empty())
                .and_then(ms)
                .is_some_and(|r| at.is_some_and(|a| r > a))
        })
        .count();
    if answers > 0 {
        return out(Turn::Yours, format!("{} since you looked", plural(answers, "answer", "answers")));
    }
    if must > 0 {
        return out(Turn::Agent, format!("{} open", plural(must, "must-fix", "must-fixes")));
    }
    match state {
        Some(State::Changes) => out(Turn::Agent, "changes requested".into()),
        Some(State::Approved) => out(Turn::Done, "approved".into()),
        None => out(Turn::Yours, "waiting on your review".into()),
    }
}

/// A short hash of a text (FNV-1a over its UTF-16 units, in base 36), as marks.ts#hash: the same for the same text in both apps.
pub fn hash(s: &str) -> String {
    let mut h: u32 = 0x811c_9dc5;
    for c in s.encode_utf16() {
        h = (h ^ u32::from(c)).wrapping_mul(0x0100_0193);
    }
    let mut n = h;
    let mut out = vec![];
    loop {
        out.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

/// The review's files as the web app's JSON.stringify writes them: the keys in the order the core makes them (a patch's path, status,
/// hunks, then from and binary; an untracked binary file's binary before its hunks).
fn files_json(files: &[FileChange]) -> String {
    let s = |x: &str| serde_json::to_string(x).unwrap_or_default();
    let mut out = String::from("[");
    for (i, f) in files.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        let hunks = serde_json::to_string(&f.hunks).unwrap_or_default();
        out += &format!("{{\"path\":{},\"status\":{}", s(&f.path), s(&f.status));
        let untracked = f.binary && f.status == "added" && f.hunks.is_empty() && f.from.is_none();
        if untracked {
            out += &format!(",\"binary\":true,\"hunks\":{hunks}}}");
            continue;
        }
        out += &format!(",\"hunks\":{hunks}");
        if let Some(from) = &f.from {
            out += &format!(",\"from\":{}", s(from));
        }
        if f.binary {
            out += ",\"binary\":true";
        }
        out.push('}');
    }
    out.push(']');
    out
}

/// The revision a change is at: a branch's or a commit's head commits, or a hash of what a worktree changed, new as soon as it changes
/// (turns.ts#revOf).
pub fn rev_of(r: &Review) -> String {
    match r.target {
        Target::Worktree { .. } => format!("w:{}", hash(&files_json(&r.files))),
        _ => r.repos.iter().map(|x| x.head.as_str()).collect::<Vec<_>>().join(","),
    }
}

/// The head a review read in its own repo: marks and an approval here are for that commit alone, so a merge goes by it (prs.ts#headOf).
pub fn head_of(r: Option<&Review>) -> Option<&str> {
    r?.repos
        .iter()
        .find(|x| x.path.is_empty())
        .map(|x| x.head.as_str())
        .filter(|h| !h.is_empty())
}

// Read ahead on intent (intent.ts)

/// How long the pointer rests on something before that reads as intent, as instant.page waits: about half such hovers become clicks.
pub const REST: Duration = Duration::from_millis(65);

/// What one pointer rests on (intent.ts#intent): the entry it rests on reads once it has rested REST there; leaving first, or resting
/// on something else, cancels it. `rest` gives the token a timer brings back to `fire` once REST has passed.
#[derive(Default)]
pub struct Intent {
    at: u64,
    on: Option<(u64, Instant, String)>,
}

impl Intent {
    pub fn rest(&mut self, entry: &str, now: Instant) -> u64 {
        self.at += 1;
        self.on = Some((self.at, now, entry.to_string()));
        self.at
    }

    pub fn leave(&mut self) {
        self.on = None;
    }

    /// The entry to read, once: only for the newest rest, after it rested its time.
    pub fn fire(&mut self, token: u64, now: Instant) -> Option<String> {
        match &self.on {
            Some((t, since, _)) if *t == token && now.duration_since(*since) >= REST => self.on.take().map(|x| x.2),
            _ => None,
        }
    }
}

impl Intent {
    /// Whether this rest is still the one waiting.
    pub fn waiting(&self, token: u64) -> bool {
        self.on.as_ref().is_some_and(|(t, ..)| *t == token)
    }
}

/// The app's pointer (intent.ts#pointer): one for every row, lane and commit that reads its review ahead.
#[derive(Default)]
struct Pointer(Intent);
impl gpui::Global for Pointer {}

/// The pointer rests on a row: its review is read once it rested REST there, unless it left first or rests on another (the store's
/// one read a review has, Workspace::load_review).
pub fn rest(ws: &gpui::Entity<crate::store::Workspace>, entry: &str, cx: &mut gpui::App) {
    let token = cx.default_global::<Pointer>().0.rest(entry, Instant::now());
    let ws = ws.downgrade();
    cx.spawn(async move |cx| {
        loop {
            cx.background_executor().timer(REST).await;
            let read = cx.update(|cx| {
                let p = &mut cx.default_global::<Pointer>().0;
                match p.fire(token, Instant::now()) {
                    Some(e) => {
                        let _ = ws.update(cx, |w, cx| w.load_review(&e, cx));
                        true
                    }
                    // A timer can fire early: wait again while this rest is still the one waiting
                    None => !p.waiting(token),
                }
            });
            if read {
                return;
            }
        }
    })
    .detach();
}

/// The pointer left a row before it rested its time: its read is off.
pub fn leave(cx: &mut gpui::App) {
    cx.default_global::<Pointer>().0.leave();
}

/// Opens the next branch or worktree whose turn is yours, after the one open, each review read first if it wasn't; else says none is
/// (Verdict.tsx#nextYours, the `y` key).
pub fn next_yours(ws: &gpui::Entity<crate::store::Workspace>, cx: &mut gpui::App) {
    let list: Vec<String> = ws
        .read(cx)
        .project
        .iter()
        .flat_map(|p| p.entries.iter())
        .filter(|e| !matches!(e.target, Target::Commit { .. }))
        .map(|e| e.id.clone())
        .collect();
    ws.update(cx, |w, cx| {
        for e in &list {
            w.load_review(e, cx);
        }
    });
    let ws = ws.downgrade();
    cx.spawn(async move |cx| {
        // Every review read, or refused: thirty seconds at most
        for _ in 0..600 {
            let read = ws
                .read_with(cx, |w, _| {
                    list.iter().all(|e| w.reviews.contains_key(e) || w.errors.contains_key(e))
                })
                .unwrap_or(true);
            if read {
                break;
            }
            cx.background_executor().timer(Duration::from_millis(50)).await;
        }
        let _ = ws.update(cx, |w, cx| {
            let turn = |w: &crate::store::Workspace, e: &str| {
                let r = w.reviews.get(e)?;
                let mine = w.reviewed.get(e);
                let notes: Vec<&Note> = w.notes.iter().filter(|n| n.entry.as_deref() == Some(e)).collect();
                Some(turn_of(
                    &rev_of(r),
                    &notes,
                    mine.and_then(|m| m.seen.as_ref()),
                    mine.and_then(|m| m.verdict.as_ref()),
                ))
            };
            let at = list.iter().position(|e| Some(e) == w.route.entry.as_ref());
            let order = match at {
                Some(i) => list[i + 1..].iter().chain(&list[..i]).collect::<Vec<_>>(),
                None => list.iter().collect(),
            };
            let Some((e, why)) = order
                .into_iter()
                .find_map(|e| turn(w, e).filter(|t| t.turn == Turn::Yours).map(|t| (e.clone(), t.why)))
            else {
                return w.toast("No other change waits on you", cx);
            };
            let label = w.entry(&e).map(|x| x.label.clone()).unwrap_or_default();
            w.go(
                crate::store::Route {
                    view: crate::store::View::Review,
                    entry: Some(e),
                    ..Default::default()
                },
                cx,
            );
            w.toast(format!("Your turn: {label}, {why}"), cx);
        });
    })
    .detach();
}

// Times and words (util.ts)

/// Days since the epoch of a civil date (Howard Hinnant's algorithm).
fn days_of(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// A civil date of days since the epoch: year, month, day.
fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// Milliseconds since the epoch of an ISO 8601 time, as Date.parse reads one: `2026-11-28T12:00:00.000Z`, `…+01:00`; None for another.
pub fn ms(iso: &str) -> Option<i64> {
    let (date, time) = iso.split_once('T')?;
    let mut d = date.splitn(3, '-');
    let (y, m, day): (i64, i64, i64) = (d.next()?.parse().ok()?, d.next()?.parse().ok()?, d.next()?.parse().ok()?);
    let num = |a: usize, b: usize| time.get(a..b).and_then(|x| x.parse::<i64>().ok());
    let (h, mi, s) = (num(0, 2)?, num(3, 5)?, num(6, 8)?);
    let mut rest = time.get(8..)?;
    let mut frac = 0;
    if let Some(f) = rest.strip_prefix('.') {
        let digits = f.chars().take_while(char::is_ascii_digit).count();
        frac = f[..digits.min(3)].parse::<i64>().unwrap_or(0) * 10_i64.pow(3 - digits.min(3) as u32);
        rest = &f[digits..];
    }
    let off = match rest {
        "" | "Z" => 0,
        z => {
            let sign = if z.starts_with('-') { -1 } else { 1 };
            let (oh, om) = (z.get(1..3)?.parse::<i64>().ok()?, z.get(4..6)?.parse::<i64>().ok()?);
            sign * (oh * 3600 + om * 60)
        }
    };
    Some(((days_of(y, m, day) * 86_400 + h * 3600 + mi * 60 + s - off) * 1000) + frac)
}

/// An ISO 8601 time in UTC of milliseconds since the epoch, as toISOString writes it.
pub fn iso(t: i64) -> String {
    let (secs, msec) = (t.div_euclid(1000), t.rem_euclid(1000));
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    let (y, m, d) = civil(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{msec:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

/// Milliseconds since the epoch, now.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

/// The local time's offset from UTC at a moment, in seconds.
fn local_offset(t: i64) -> i64 {
    #[cfg(unix)]
    {
        let secs = t.div_euclid(1000) as libc::time_t;
        let mut tm: libc::tm = unsafe { std::mem::zeroed() };
        // SAFETY: localtime_r reads `secs` and writes only the tm it is given
        if !unsafe { libc::localtime_r(&secs, &mut tm) }.is_null() {
            return tm.tm_gmtoff;
        }
    }
    let _ = t;
    0
}

/// "just now", "5m ago", "3h ago", "2d ago", then a date, as util.ts#ago says it (in en-US): "Nov 28", a year on once it's 300 days
/// old; "" for none.
pub fn ago(iso: Option<&str>, now: i64) -> String {
    let Some(t) = iso.and_then(ms) else { return String::new() };
    let s = (now - t).max(0) / 1000;
    match s {
        0..60 => "just now".into(),
        60..3600 => format!("{}m ago", s / 60),
        3600..86_400 => format!("{}h ago", s / 3600),
        86_400..1_209_600 => format!("{}d ago", s / 86_400),
        _ => {
            let (y, m, d) = civil((t / 1000 + local_offset(t)).div_euclid(86_400));
            const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            let month = MONTHS[(m - 1) as usize];
            if s > 86_400 * 300 {
                format!("{month} {d}, {y}")
            } else {
                format!("{month} {d}")
            }
        }
    }
}

/// "1 answer", "2 answers", as util.ts#plural: the number as it is, the word or its plural.
pub fn plural(n: usize, word: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { word } else { many })
}

// A review in numbers (derive.ts#stats)

/// The flag kinds in the order the web app lists them, with each one's tone and what it means (derive.ts#KINDS, #KIND_ORDER).
pub const KINDS: [(&str, &str, &str); 6] = [
    ("unexplained", "red", "Code that no node in any flow explains."),
    ("unbacked", "amber", "A node added or changed with no code change behind it."),
    (
        "stale",
        "red",
        "A reference to a file, symbol, line, doc or node that is not there.",
    ),
    ("orphan", "purple", "A section whose heading names no node."),
    ("unreachable", "purple", "A tree doc the root tree cannot reach."),
    ("overlap", "blue", "Another worktree changes the same tree doc."),
];

/// A review in numbers: flows it changed, lines added and removed, and flags by kind.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub struct Stats {
    pub flows: usize,
    pub added: usize,
    pub removed: usize,
    /// Each kind with flags, in KINDS' order, and how many.
    pub flags: Vec<(&'static str, usize)>,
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
        added,
        removed,
        flags: KINDS
            .iter()
            .map(|(k, ..)| (*k, r.flags.iter().filter(|f| f.kind == *k).count()))
            .filter(|(_, n)| *n > 0)
            .collect(),
        flag_count: r.flags.len(),
    }
}

// Which PRs changed since you looked (Prs.tsx#isNews, #look)

/// What makes a PR news: its branch's tip here, its head on GitHub, its last change there, its checks, reviews and merging.
fn stamp(p: &Pr) -> String {
    let o = |x: &Option<String>| x.clone().unwrap_or_default();
    [
        o(&p.tip),
        o(&p.sha),
        o(&p.updated),
        p.checks.as_ref().map(|c| c.state.clone()).unwrap_or_default(),
        o(&p.review),
        o(&p.merge),
    ]
    .join("|")
}

/// What the web app keeps in the browser, kept here in kept.json beside the settings: whether the bell tells you when it's your turn,
/// and each project's PRs' stamps when you last looked at them, a first visit taking every PR as seen.
#[derive(Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Kept {
    pub turns: bool,
    pub looked: BTreeMap<String, BTreeMap<String, String>>,
}

#[derive(Default)]
struct KeptHere(Option<Kept>);
impl gpui::Global for KeptHere {}

fn kept_file() -> std::path::PathBuf {
    crate::settings::dir().join("kept.json")
}

/// What's kept, read from its file the first time.
pub fn kept(cx: &mut gpui::App) -> &mut Kept {
    cx.default_global::<KeptHere>().0.get_or_insert_with(|| {
        std::fs::read(kept_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    })
}

/// Changes what's kept and writes it whole, through a rename.
pub fn keep(cx: &mut gpui::App, f: impl FnOnce(&mut Kept)) {
    let k = kept(cx);
    f(k);
    let file = kept_file();
    let tmp = file.with_extension("json.tmp");
    let ok = std::fs::create_dir_all(crate::settings::dir()).is_ok()
        && serde_json::to_vec(k).is_ok_and(|b| std::fs::write(&tmp, b).is_ok())
        && std::fs::rename(&tmp, &file).is_ok();
    if !ok {
        log::warn!("not saved: {}", file.display());
    }
}

/// Whether a PR changed since you last looked at it.
pub fn is_news(cx: &mut gpui::App, project: &str, g: &PrGraph, p: &Pr) -> bool {
    if !kept(cx).looked.contains_key(project) {
        keep(cx, |k| {
            k.looked
                .insert(project.to_string(), g.prs.iter().map(|p| (p.id.clone(), stamp(p))).collect());
        });
    }
    kept(cx).looked.get(project).and_then(|l| l.get(&p.id)) != Some(&stamp(p))
}

/// Looking at a PR, which keeps it seen: the PR atlas calls it as it shows one.
pub fn look(cx: &mut gpui::App, project: &str, g: &PrGraph, p: &Pr) {
    let _ = is_news(cx, project, g, p);
    keep(cx, |k| {
        k.looked.entry(project.to_string()).or_default().insert(p.id.clone(), stamp(p));
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::de::DeserializeOwned;
    use serde_json::{Value, json};

    const HOUR: i64 = 3_600_000;
    fn now() -> i64 {
        ms("2026-11-28T12:00:00.000Z").unwrap()
    }
    fn before(t: i64) -> String {
        iso(now() - t)
    }
    /// `base` with `more` laid over it, as `{ ...base, ...more }`; a null in `more` leaves a key out, as undefined does.
    fn with<T: DeserializeOwned>(mut base: Value, more: Value) -> T {
        if let (Value::Object(b), Value::Object(m)) = (&mut base, more) {
            for (k, v) in m {
                if v.is_null() {
                    b.remove(&k);
                } else {
                    b.insert(k, v);
                }
            }
        }
        serde_json::from_value(base).unwrap()
    }
    fn pr(id: &str, more: Value) -> Pr {
        let number = id.get(3..).and_then(|n| n.parse::<u64>().ok());
        with(
            json!({ "id": id, "number": number, "title": id, "state": "open", "base": "main", "head": id,
                "created": before(5 * HOUR), "additions": 1, "deletions": 0, "files": [], "mentions": [] }),
            more,
        )
    }
    fn note(id: &str, more: Value) -> Note {
        with(
            json!({ "id": id, "session": "s1", "entry": "branch:wt/x", "at": {}, "text": id, "created": before(3 * HOUR) }),
            more,
        )
    }
    fn pass() -> Value {
        json!({ "state": "pass", "pass": 2, "fail": 0, "pending": 0, "failing": [] })
    }
    fn seen(rev: &str, at: &str) -> Seen {
        Seen {
            rev: rev.into(),
            at: at.into(),
        }
    }
    fn verdict(kind: &str, rev: &str, at: &str) -> Verdict {
        Verdict {
            kind: kind.into(),
            rev: rev.into(),
            at: at.into(),
        }
    }
    /// A branch here, settled an hour ago, never looked at; more as given.
    fn branch(date: &str) -> Change<'_> {
        Change {
            kind: Kind::Branch,
            rev: Some("r2".into()),
            date: Some(date),
            ..Default::default()
        }
    }
    fn sort(c: &Change) -> Option<Sorted> {
        sort_of(c, now())
    }
    fn is(section: Section, why: &str, next: Option<Next>) -> Option<Sorted> {
        Some(sorted(section, why, next))
    }

    #[test]
    fn yours_a_change_that_settled_and_was_never_looked_at_or_one_new_since_you_looked() {
        let hour = before(HOUR);
        assert_eq!(sort(&branch(&hour)), is(Section::Yours, "not reviewed yet", Some(Next::Review)));
        let s1 = seen("r1", &before(2 * HOUR));
        let c = Change {
            seen: Some(&s1),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Yours, "new changes since you looked", Some(Next::Review)));
        let answered = note("n1", json!({ "kind": "must-fix", "resolved": before(HOUR / 2), "reply": "Done." }));
        let s2 = seen("r2", &before(2 * HOUR));
        let c = Change {
            seen: Some(&s2),
            notes: vec![&answered],
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Yours, "1 answer since you looked", Some(Next::Review)));
        // Its review not read yet: what can be told without it
        let c = Change {
            rev: None,
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Yours, "not reviewed yet", Some(Next::Review)));
    }

    #[test]
    fn in_progress_still_being_written_with_no_verdict() {
        let (soon, late, hour) = (before(WRITING - 60_000), before(WRITING + 60_000), before(HOUR));
        assert_eq!(
            sort(&branch(&soon)),
            is(Section::Writing, "committed in the last few minutes", Some(Next::Review))
        );
        assert_eq!(sort(&branch(&late)).unwrap().section, Section::Yours);
        let c = Change {
            dirty: true,
            ..branch(&hour)
        };
        assert_eq!(
            sort(&c),
            is(Section::Writing, "uncommitted changes in its worktree", Some(Next::Review))
        );
        let c = Change {
            kind: Kind::Worktree,
            rev: Some("w:1".into()),
            ..Default::default()
        };
        assert_eq!(sort(&c), is(Section::Writing, "uncommitted changes", Some(Next::Review)));
        let draft = pr("pr:4", json!({ "state": "draft" }));
        let c = Change {
            pr: Some(&draft),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Writing, "a draft PR", Some(Next::Review)));
        // A verdict given, or the revision looked at as it is: new commits are yours to look at, not still being written
        let (minute, at) = (before(60_000), before(HOUR));
        let (s1, v1) = (seen("r1", &at), verdict("approved", "r1", &at));
        let c = Change {
            seen: Some(&s1),
            verdict: Some(&v1),
            ..branch(&minute)
        };
        assert_eq!(sort(&c), is(Section::Yours, "new changes since you looked", Some(Next::Review)));
        let s2 = seen("r2", &minute);
        let c = Change {
            dirty: true,
            seen: Some(&s2),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Yours, "waiting on your review", Some(Next::Review)));
    }

    #[test]
    fn the_agents_turn_a_must_fix_open_or_changes_requested_here_on_github_for_a_pr_not_reviewed_here() {
        let (hour, half) = (before(HOUR), before(HOUR / 2));
        let s = seen("r2", &half);
        let must = note("n1", json!({ "kind": "must-fix" }));
        let c = Change {
            seen: Some(&s),
            notes: vec![&must],
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Agent, "1 must-fix open", Some(Next::Review)));
        let v = verdict("changes", "r2", &half);
        let c = Change {
            seen: Some(&s),
            verdict: Some(&v),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Agent, "changes requested", Some(Next::Review)));
        let p = pr("pr:9", json!({ "review": "changes" }));
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&p),
            ..Default::default()
        };
        assert_eq!(sort(&c), is(Section::Agent, "changes requested on GitHub", Some(Next::Checkout)));
        // New commits since you asked: yours again, even while the agent is still at it
        let (minute, s1) = (before(60_000), seen("r1", &hour));
        let c = Change {
            seen: Some(&s1),
            notes: vec![&must],
            ..branch(&minute)
        };
        assert_eq!(sort(&c), is(Section::Yours, "new changes since you looked", Some(Next::Review)));
    }

    #[test]
    fn ready_to_merge_approved_here_or_on_github_or_every_change_reviewed_its_checks_green_or_running() {
        let (hour, half) = (before(HOUR), before(HOUR / 2));
        let s = seen("r2", &half);
        let approved = verdict("approved", "r2", &half);
        let a40 = "a".repeat(40);
        let b40 = "b".repeat(40);
        let open = pr("pr:7", json!({ "sha": a40, "checks": pass() }));
        let c = Change {
            seen: Some(&s),
            verdict: Some(&approved),
            pr: Some(&open),
            head: Some(&a40),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Merge, "approved, checks passing", Some(Next::Merge)));
        // Marks and an approval here are for the head this review read: GitHub's other head isn't merged on them
        for other in [None, Some(b40.as_str())] {
            let c = Change {
                seen: Some(&s),
                verdict: Some(&approved),
                marked: true,
                pr: Some(&open),
                head: other,
                ..branch(&hour)
            };
            assert_eq!(
                sort(&c),
                is(
                    Section::Merge,
                    "approved, checks passing, GitHub's head isn't the one reviewed here",
                    Some(Next::Review)
                )
            );
        }
        let gh = pr("pr:7", json!({ "sha": a40, "checks": pass(), "review": "approved" }));
        let c = Change {
            seen: Some(&s),
            pr: Some(&gh),
            head: Some(&b40),
            ..branch(&hour)
        };
        assert_eq!(
            sort(&c),
            is(Section::Merge, "approved on GitHub, checks passing", Some(Next::Merge))
        );
        let c = Change {
            seen: Some(&s),
            marked: true,
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Merge, "every change reviewed, no PR yet", Some(Next::Review)));
        let running = pr(
            "pr:7",
            json!({ "sha": a40, "review": "approved", "checks": { "state": "pending", "pass": 2, "fail": 0, "pending": 1, "failing": [] } }),
        );
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&running),
            ..Default::default()
        };
        assert_eq!(
            sort(&c),
            is(Section::Merge, "approved on GitHub, checks running", Some(Next::Merge))
        );
        let auto = pr("pr:7", json!({ "sha": a40, "checks": pass(), "auto": "squash" }));
        let c = Change {
            seen: Some(&s),
            verdict: Some(&approved),
            pr: Some(&auto),
            head: Some(&a40),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Merge, "approved, checks passing; auto-merge on", None));
        let c = Change {
            kind: Kind::Worktree,
            rev: Some("r2".into()),
            seen: Some(&s),
            verdict: Some(&approved),
            ..Default::default()
        };
        assert_eq!(sort(&c), is(Section::Merge, "approved, not committed yet", Some(Next::Review)));
        // What blocks the merge is the agent's to fix
        let failing = pr(
            "pr:7",
            json!({ "sha": a40, "checks": { "state": "fail", "pass": 2, "fail": 1, "pending": 0, "failing": [{ "name": "lint" }] } }),
        );
        let c = Change {
            seen: Some(&s),
            verdict: Some(&approved),
            pr: Some(&failing),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Agent, "approved, but its checks fail", Some(Next::Review)));
        let conflicts = pr("pr:7", json!({ "sha": a40, "checks": pass(), "merge": "conflicts" }));
        let c = Change {
            seen: Some(&s),
            verdict: Some(&approved),
            pr: Some(&conflicts),
            ..branch(&hour)
        };
        assert_eq!(
            sort(&c),
            is(Section::Agent, "approved, but it conflicts with main", Some(Next::Review))
        );
        // A must-fix open outweighs every change marked, and GitHub's approval
        let must = note("n1", json!({ "kind": "must-fix" }));
        let c = Change {
            seen: Some(&s),
            marked: true,
            pr: Some(&gh),
            notes: vec![&must],
            ..branch(&hour)
        };
        assert_eq!(sort(&c).unwrap().section, Section::Agent);
    }

    #[test]
    fn merged_lately_clean_up_offered_while_its_branch_is_here_else_a_week() {
        let merged = || json!({ "state": "merged", "closed": before(10 * 24 * HOUR), "entry": "branch:pr:3", "tip": "c1", "sha": "c1" });
        let m = pr("pr:3", merged());
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&m),
            ..Default::default()
        };
        assert_eq!(
            sort(&c),
            is(Section::Merged, "merged; its branch is still here", Some(Next::Cleanup))
        );
        let mut more = merged();
        more["worktree"] = json!("worktrees/x");
        let w = pr("pr:3", more);
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&w),
            ..Default::default()
        };
        assert_eq!(
            sort(&c),
            is(
                Section::Merged,
                "merged; its branch and worktree are still here",
                Some(Next::Cleanup)
            )
        );
        // A branch other PRs merge into (a release PR from dev, a back-merge from main) is never offered for clean-up
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&m),
            into: true,
            ..Default::default()
        };
        assert_eq!(
            sort(&c),
            is(Section::Merged, "merged; other PRs merge into its branch, which stays", None)
        );
        let mut gone = merged();
        gone["entry"] = Value::Null;
        gone["tip"] = Value::Null;
        let mut lately = gone.clone();
        lately["closed"] = json!(before(LATELY - HOUR));
        let l = pr("pr:3", lately);
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&l),
            ..Default::default()
        };
        assert_eq!(sort(&c), is(Section::Merged, "merged", None));
        let g = pr("pr:3", gone);
        let c = Change {
            kind: Kind::Pr,
            pr: Some(&g),
            ..Default::default()
        };
        assert_eq!(sort(&c), None);
        // A branch that moved on past what merged is work again, its merged PR no longer its
        let mut moved = merged();
        moved["tip"] = json!("c2");
        let mv = pr("pr:3", moved);
        let hour = before(HOUR);
        let c = Change {
            pr: Some(&mv),
            ..branch(&hour)
        };
        assert_eq!(sort(&c), is(Section::Yours, "not reviewed yet", Some(Next::Review)));
    }

    #[test]
    fn a_pr_whose_branch_isnt_here_yours_when_open_in_progress_as_a_draft_none_once_closed() {
        let of = |p: &Pr, news: bool| {
            sort(&Change {
                kind: Kind::Pr,
                pr: Some(p),
                news,
                ..Default::default()
            })
        };
        let p = pr("pr:8", json!({}));
        assert_eq!(of(&p, false), is(Section::Yours, "its branch isn't here", Some(Next::Checkout)));
        assert_eq!(of(&p, true), is(Section::Yours, "changed since you looked", Some(Next::Checkout)));
        assert_eq!(
            of(&pr("pr:8", json!({ "review": "required" })), false).unwrap().why,
            "review required"
        );
        assert_eq!(
            of(&pr("pr:8", json!({ "state": "draft" })), false),
            is(Section::Writing, "a draft PR", Some(Next::Checkout))
        );
        assert_eq!(of(&pr("pr:8", json!({ "state": "closed" })), false), None);
        // Its branch here, with no change of its own left: its review opens
        assert_eq!(
            of(&pr("pr:8", json!({ "entry": "branch:pr:8" })), false),
            is(Section::Yours, "no change of its own here", Some(Next::Review))
        );
    }

    fn entry(id: &str, more: Value) -> Entry {
        let target = if let Some(p) = id.strip_prefix("worktree:") {
            json!({ "kind": "worktree", "path": p })
        } else if let Some(r) = id.strip_prefix("commit:") {
            json!({ "kind": "commit", "rev": r })
        } else {
            json!({ "kind": "branch", "name": &id[7..] })
        };
        with(json!({ "id": id, "target": target, "label": id }), more)
    }

    #[test]
    fn rows_a_branch_or_worktree_here_is_a_row_with_its_branchs_pr_an_open_one_before_a_merged_one_a_commit_is_none() {
        let entries = [
            entry("branch:a", json!({ "worktree": "/w/a" })),
            entry("branch:b", json!({})),
            entry("worktree:/w/a", json!({})),
            entry("commit:abc", json!({})),
        ];
        let prs = [
            pr("pr:1", json!({ "head": "a", "state": "merged", "entry": "branch:a" })),
            pr("pr:5", json!({ "head": "a", "entry": "branch:a" })),
            pr(
                "branch:b",
                json!({ "number": null, "state": "local", "head": "b", "entry": "branch:b" }),
            ),
        ];
        let rows: Vec<_> = rows_of(&entries, &prs)
            .into_iter()
            .map(|r| (r.id, r.pr.map(|p| p.id.clone()), r.dirty))
            .collect();
        assert_eq!(
            rows,
            [
                ("branch:a".to_string(), Some("pr:5".to_string()), true),
                ("branch:b".into(), Some("branch:b".into()), false),
                ("worktree:/w/a".into(), None, false),
            ]
        );
    }

    #[test]
    fn rows_a_pr_whose_branch_isnt_here_or_is_with_no_change_of_its_own_left_is_a_row_of_its_own() {
        let prs = [
            pr("pr:2", json!({ "head": "far" })),
            pr("pr:3", json!({ "head": "done", "state": "merged", "entry": "branch:done" })),
            pr("pr:4", json!({ "head": "a", "entry": "branch:a" })),
            pr(
                "branch:c",
                json!({ "number": null, "state": "local", "head": "c", "entry": "branch:c" }),
            ),
        ];
        let entries = [entry("branch:a", json!({}))];
        let rows: Vec<_> = rows_of(&entries, &prs)
            .into_iter()
            .map(|r| (r.id, r.pr.map(|p| p.id.clone())))
            .collect();
        assert_eq!(
            rows,
            [
                ("branch:a".to_string(), Some("pr:4".to_string())),
                ("pr:2".into(), Some("pr:2".into())),
                ("pr:3".into(), Some("pr:3".into())),
            ]
        );
    }

    #[test]
    fn groups_in_the_order_overview_shows_them_a_row_with_no_date_a_live_worktree_first() {
        let rows = vec![
            ("a", Section::Yours, Some(before(3 * HOUR))),
            ("m", Section::Merged, Some(before(HOUR))),
            ("b", Section::Yours, Some(before(HOUR))),
            ("w", Section::Writing, None),
            ("c", Section::Writing, Some(before(60_000))),
        ];
        let got: Vec<_> = group_of(rows, |r| (r.1, r.2.as_deref()))
            .into_iter()
            .map(|(s, rows)| (s, rows.iter().map(|r| r.0).collect::<Vec<_>>()))
            .collect();
        assert_eq!(
            got,
            [
                (Section::Yours, vec!["b", "a"]),
                (Section::Writing, vec!["w", "c"]),
                (Section::Merged, vec!["m"]),
            ]
        );
    }

    #[test]
    fn a_lane_opens_its_branch_ahead_of_the_base_its_worktree_when_only_uncommitted_changes_show_it() {
        let lane = |more: Value| -> Lane {
            with(
                json!({ "name": "feat-b", "tip": { "rev": "c1", "short": "c1", "subject": "b", "author": "a", "date": before(HOUR) },
                    "fork": "c0", "at": 0, "ahead": 2, "behind": 0 }),
                more,
            )
        };
        let dirty: HashSet<String> = ["/repo/worktrees/wt-b".to_string()].into();
        assert_eq!(lane_entry(&lane(json!({})), &dirty), "branch:feat-b");
        assert_eq!(
            lane_entry(&lane(json!({ "worktree": "/repo/worktrees/wt-b" })), &dirty),
            "branch:feat-b"
        );
        assert_eq!(
            lane_entry(&lane(json!({ "ahead": 0, "worktree": "/repo/worktrees/wt-b" })), &dirty),
            "worktree:/repo/worktrees/wt-b"
        );
        assert_eq!(
            lane_entry(&lane(json!({ "ahead": 0, "worktree": "/repo/worktrees/wt-c" })), &dirty),
            "branch:feat-b"
        );
    }

    // turns.test.ts

    fn review(kind: &str, heads: &[&str], line: &str) -> Review {
        let target = if kind == "branch" {
            json!({ "kind": "branch", "name": "x" })
        } else {
            json!({ "kind": "worktree", "path": "/w" })
        };
        let repos: Vec<Value> = heads
            .iter()
            .enumerate()
            .map(|(i, h)| json!({ "path": if i > 0 { format!("lib{i}") } else { String::new() }, "base": "b", "head": h }))
            .collect();
        serde_json::from_value(json!({
            "target": target, "repos": repos, "docs": [], "links": [], "flags": [],
            "files": [{ "path": "a.ts", "status": "modified",
                "hunks": [{ "old": 1, "oldLines": 0, "new": 1, "newLines": 1, "context": "", "lines": [line] }] }]
        }))
        .unwrap()
    }

    #[test]
    fn the_revision_a_change_is_at_a_branchs_head_commits_a_worktrees_hash_of_what_it_changed() {
        assert_eq!(rev_of(&review("branch", &["abc", "def"], "+a")), "abc,def");
        let w = rev_of(&review("worktree", &[""], "+a"));
        assert!(w.starts_with("w:"));
        assert_eq!(w, rev_of(&review("worktree", &[""], "+a")));
        assert_ne!(w, rev_of(&review("worktree", &[""], "+b")));
    }

    #[test]
    fn a_worktrees_revision_is_the_web_apps_hash_of_its_files_as_json_stringify_writes_them() {
        // The web app's hash of JSON.stringify(files), worked out in Node for these files
        assert_eq!(hash(""), "ztntfp");
        assert_eq!(hash("é"), "tz86ys");
        assert_eq!(hash("𝄞x"), "ljz165");
        let files: Vec<FileChange> = serde_json::from_value(json!([
            { "path": "a.ts", "status": "modified",
              "hunks": [{ "old": 1, "oldLines": 0, "new": 1, "newLines": 1, "context": "", "lines": ["+a\"\t"] }] },
            { "path": "b.png", "status": "added", "binary": true, "hunks": [] },
            { "path": "c.ts", "status": "renamed", "from": "d.ts", "hunks": [] },
        ]))
        .unwrap();
        assert_eq!(
            files_json(&files),
            r#"[{"path":"a.ts","status":"modified","hunks":[{"old":1,"oldLines":0,"new":1,"newLines":1,"context":"","lines":["+a\"\t"]}]},{"path":"b.png","status":"added","binary":true,"hunks":[]},{"path":"c.ts","status":"renamed","hunks":[],"from":"d.ts"}]"#
        );
        assert_eq!(hash(&files_json(&files)), "mnghl0");
    }

    fn t(h: u32) -> String {
        format!("2026-11-28T{h:02}:00:00.000Z")
    }
    fn n(id: &str, more: Value) -> Note {
        with(
            json!({ "id": id, "session": "s1", "entry": "branch:wt/x", "at": {}, "text": id, "created": "2026-11-28T10:00:00.000Z" }),
            more,
        )
    }
    fn turned(state: Option<State>, turn: Turn, why: &str) -> Turned {
        Turned {
            state,
            turn,
            why: why.into(),
        }
    }

    #[test]
    fn never_looked_at_your_turn() {
        assert_eq!(turn_of("r1", &[], None, None), turned(None, Turn::Yours, "not reviewed yet"));
    }

    #[test]
    fn a_must_fix_open_changes_requested_the_agents_turn_until_it_commits_or_answers() {
        let notes = [
            n("n1", json!({ "kind": "must-fix" })),
            n("n2", json!({ "kind": "must-fix" })),
            n("n3", json!({ "kind": "question" })),
        ];
        let refs: Vec<&Note> = notes.iter().collect();
        let s = seen("r1", &t(11));
        assert_eq!(
            turn_of("r1", &refs, Some(&s), None),
            turned(Some(State::Changes), Turn::Agent, "2 must-fixes open")
        );
        assert_eq!(
            turn_of("r2", &refs, Some(&s), None),
            turned(Some(State::Changes), Turn::Yours, "new changes since you looked")
        );
        let answered = n("n1", json!({ "kind": "must-fix", "resolved": t(12), "reply": "Done." }));
        assert_eq!(
            turn_of("r1", &[&answered, &notes[1]], Some(&s), None),
            turned(Some(State::Changes), Turn::Yours, "1 answer since you looked")
        );
    }

    #[test]
    fn approved_when_you_say_so_at_the_revision_you_approved_changes_after_it_make_it_your_turn_again() {
        let v = verdict("approved", "r1", &t(11));
        let s = seen("r1", &t(11));
        assert_eq!(
            turn_of("r1", &[], Some(&s), Some(&v)),
            turned(Some(State::Approved), Turn::Done, "approved")
        );
        assert_eq!(
            turn_of("r2", &[], Some(&s), Some(&v)),
            turned(None, Turn::Yours, "new changes since you looked")
        );
        // A must-fix open outweighs an approval
        let must = n("n1", json!({ "kind": "must-fix" }));
        assert_eq!(turn_of("r1", &[&must], Some(&s), Some(&v)).state, Some(State::Changes));
    }

    #[test]
    fn changes_requested_with_no_must_fix_open_stays_so_until_you_approve_the_agents_turn() {
        let v = verdict("changes", "r1", &t(11));
        let s = seen("r1", &t(11));
        assert_eq!(
            turn_of("r1", &[], Some(&s), Some(&v)),
            turned(Some(State::Changes), Turn::Agent, "changes requested")
        );
    }

    #[test]
    fn looked_at_nothing_new_nothing_asked_still_yours_to_finish() {
        let s = seen("r1", &t(11));
        assert_eq!(
            turn_of("r1", &[], Some(&s), None),
            turned(None, Turn::Yours, "waiting on your review")
        );
    }

    // prs.test.ts#headOf

    #[test]
    fn the_head_a_review_read_in_its_own_repo_not_a_submodules_none_for_a_working_trees_or_no_review() {
        let r: Review = serde_json::from_value(json!({ "target": { "kind": "branch", "name": "x" },
            "repos": [{ "path": "lib/sub", "base": "s0", "head": "s1" }, { "path": "", "base": "h0", "head": "h1" }] }))
        .unwrap();
        assert_eq!(head_of(Some(&r)), Some("h1"));
        let w: Review = serde_json::from_value(json!({ "target": { "kind": "worktree", "path": "/w" },
            "repos": [{ "path": "", "base": "h0", "head": "" }] }))
        .unwrap();
        assert_eq!(head_of(Some(&w)), None);
        assert_eq!(head_of(None), None);
    }

    // intent.test.ts

    #[test]
    fn resting_about_65_ms_reads_it_once_not_before() {
        assert_eq!(REST, Duration::from_millis(65));
        let t0 = Instant::now();
        let mut hover = Intent::default();
        let token = hover.rest("branch:a", t0);
        assert_eq!(hover.fire(token, t0 + REST - Duration::from_millis(25)), None);
        assert_eq!(hover.fire(token, t0 + REST), Some("branch:a".into()));
        assert_eq!(hover.fire(token, t0 + REST * 3), None);
    }

    #[test]
    fn leaving_before_that_cancels_it() {
        let t0 = Instant::now();
        let mut hover = Intent::default();
        let token = hover.rest("branch:a", t0);
        hover.leave();
        assert_eq!(hover.fire(token, t0 + REST * 3), None);
    }

    #[test]
    fn resting_on_another_thing_first_cancels_the_one_before_only_the_last_waits_its_time() {
        let t0 = Instant::now();
        let mut hover = Intent::default();
        let a = hover.rest("branch:a", t0);
        let b = hover.rest("branch:b", t0 + Duration::from_millis(30));
        assert_eq!(hover.fire(a, t0 + REST), None);
        assert_eq!(hover.fire(b, t0 + REST), None);
        assert_eq!(hover.fire(b, t0 + Duration::from_millis(30) + REST), Some("branch:b".into()));
    }

    // util.ts#ago and the times it reads

    #[test]
    fn reads_and_writes_times_as_date_parse_and_to_iso_string_do() {
        assert_eq!(ms("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(ms("2026-11-28T12:00:00+01:00"), ms("2026-11-28T11:00:00Z"));
        assert_eq!(ms("2026-11-28T12:00:00.5Z").map(|t| t % 1000), Some(500));
        assert_eq!(ms("nope"), None);
        assert_eq!(iso(ms("2026-02-28T23:59:59.250Z").unwrap()), "2026-02-28T23:59:59.250Z");
    }

    #[test]
    fn says_how_long_ago_as_the_web_app_does() {
        let at = |t: i64| ago(Some(&iso(now() - t)), now());
        assert_eq!(at(30_000), "just now");
        assert_eq!(at(5 * 60_000), "5m ago");
        assert_eq!(at(3 * HOUR), "3h ago");
        assert_eq!(at(2 * 24 * HOUR), "2d ago");
        assert!(at(20 * 24 * HOUR).starts_with("Nov "));
        assert!(at(400 * 24 * HOUR).ends_with(", 2025"));
        assert_eq!(ago(None, now()), "");
        assert_eq!(plural(2, "must-fix", "must-fixes"), "2 must-fixes");
    }
}

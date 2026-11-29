//! Blocks a change moved, and changes of whitespace alone, as the web app reads them (apps/local/app/lib/moves.ts): git's
//! --color-moved pairing a run of added lines with a run of removed lines elsewhere, indentation aside.

use super::words::diff_words;
use crate::types::FileChange;
use std::collections::{HashMap, HashSet};
use std::ops::Range;

/// A line of a block the change moved: where its twin block is, whether it heads its block, and, edited on the way, the words it
/// differs by.
#[derive(Clone, Debug, PartialEq)]
pub struct Move {
    /// '+': this added line came from `file`; '-': this removed line went there.
    pub dir: char,
    pub file: String,
    pub hunk: usize,
    /// The twin block's first and last line: before the change where it came from, after it where it went.
    pub first: u32,
    pub last: u32,
    pub head: bool,
    pub words: Option<Vec<Range<usize>>>,
}

/// Each moved line, by its hunk (file path, index) and its place in the hunk's body.
pub type Moves = HashMap<(String, usize), HashMap<usize, Move>>;

/// A hunk's lines as drawn: git's no-newline notes left out (derive.ts#body).
pub fn body(lines: &[String]) -> Vec<&str> {
    lines.iter().filter(|l| !l.starts_with('\\')).map(String::as_str).collect()
}

/// A line of a run of removed or added lines: its file and hunk, its place in the hunk's body, its number on its side, its text and
/// its text unindented.
struct Line<'a> {
    f: usize,
    hunk: usize,
    j: usize,
    n: u32,
    raw: &'a str,
    text: &'a str,
}

/// Blocks under this many letters and digits aren't moves: git's --color-moved holds the same.
const ALNUM: usize = 20;

/// Each hunk's runs of removed or added lines.
fn runs(files: &[FileChange], mark: u8) -> Vec<Vec<Line<'_>>> {
    let mut out = vec![];
    for (fi, f) in files.iter().enumerate() {
        for (hunk, h) in f.hunks.iter().enumerate() {
            let (mut o, mut n) = (h.old, h.new);
            let mut run = vec![];
            for (j, l) in body(&h.lines).into_iter().enumerate() {
                let c = l.as_bytes().first().copied().unwrap_or(b' ');
                let n0 = match c {
                    b'-' => {
                        o += 1;
                        o - 1
                    }
                    b'+' => {
                        n += 1;
                        n - 1
                    }
                    _ => {
                        o += 1;
                        n += 1;
                        o - 1
                    }
                };
                if c == mark {
                    let raw = l.get(1..).unwrap_or("");
                    run.push(Line {
                        f: fi,
                        hunk,
                        j,
                        n: n0,
                        raw,
                        text: raw.trim(),
                    });
                } else if !run.is_empty() {
                    out.push(std::mem::take(&mut run));
                }
            }
            if !run.is_empty() {
                out.push(run);
            }
        }
    }
    out
}

/// The blocks a change moved, as git's --color-moved pairs them: a run of added lines that a run of removed lines in another hunk or
/// file matches, line by line, indentation aside, with 20 letters and digits at least. A line edited on the way, between lines that
/// match or last in either run, stays in its block with the words it differs by.
pub fn moves(files: &[FileChange]) -> Moves {
    let removed = runs(files, b'-');
    let mut index: HashMap<&str, Vec<(usize, usize)>> = HashMap::new();
    for (r, run) in removed.iter().enumerate() {
        for (k, l) in run.iter().enumerate() {
            if !l.text.is_empty() {
                index.entry(l.text).or_default().push((r, k));
            }
        }
    }
    let mut used: HashSet<(usize, usize)> = HashSet::new();
    let mut out: Moves = HashMap::new();
    let mut put = |l: &Line, m: Move| {
        out.entry((files[l.f].path.clone(), l.hunk)).or_default().insert(l.j, m);
    };
    for run in runs(files, b'+') {
        let mut k = 0;
        while k < run.len() {
            let mut best: Option<(usize, usize, usize, HashSet<usize>)> = None; // (removed run, start, len, edits)
            let twins = index.get(run[k].text).map(Vec::as_slice).unwrap_or(&[]);
            // A line as common as a closing brace starts no block: that would compare every one with every other
            for &(r, ck) in if twins.len() > 64 { &[][..] } else { twins } {
                let c = &removed[r];
                // A line changed in place, in its own hunk, isn't a move
                if c[0].f == run[0].f && c[0].hunk == run[0].hunk {
                    continue;
                }
                let mut edits = HashSet::new();
                let mut len = 0;
                while k + len < run.len() && ck + len < c.len() && !used.contains(&(r, ck + len)) {
                    let (x, y) = (&run[k + len], &c[ck + len]);
                    let after = (run.get(k + len + 1), c.get(ck + len + 1));
                    let tail = match after {
                        (Some(a), Some(b)) => a.text == b.text,
                        _ => true,
                    };
                    if x.text != y.text && !(tail && diff_words(y.raw, x.raw).is_some()) {
                        break;
                    }
                    if x.text != y.text {
                        edits.insert(len);
                    }
                    len += 1;
                }
                if len > best.as_ref().map_or(0, |b| b.2) {
                    best = Some((r, ck, len, edits));
                }
            }
            let take = best.as_ref().map_or(1, |b| b.2);
            let block = &run[k..k + take];
            let alnum: usize = block
                .iter()
                .map(|l| l.text.chars().filter(char::is_ascii_alphanumeric).count())
                .sum();
            let Some((r, ck, len, edits)) = best.filter(|_| alnum >= ALNUM) else {
                k += 1;
                continue;
            };
            let from = &removed[r][ck..ck + len];
            for (i, l) in block.iter().enumerate() {
                let d = if edits.contains(&i) { diff_words(from[i].raw, l.raw) } else { None };
                used.insert((r, ck + i));
                let (dw0, dw1) = match d {
                    Some((a, b)) => (Some(a), Some(b)),
                    None => (None, None),
                };
                put(
                    l,
                    Move {
                        dir: '+',
                        file: files[from[0].f].path.clone(),
                        hunk: from[0].hunk,
                        first: from[0].n,
                        last: from[len - 1].n,
                        head: i == 0,
                        words: dw1,
                    },
                );
                put(
                    &from[i],
                    Move {
                        dir: '-',
                        file: files[l.f].path.clone(),
                        hunk: l.hunk,
                        first: block[0].n,
                        last: block[len - 1].n,
                        head: i == 0,
                        words: dw0,
                    },
                );
            }
            k += len;
        }
    }
    out
}

fn bare<'a>(lines: impl Iterator<Item = &'a str>) -> String {
    lines.flat_map(|l| l.chars()).filter(|c| !c.is_whitespace()).collect()
}

fn mark(l: &str) -> u8 {
    l.as_bytes().first().copied().unwrap_or(b' ')
}

/// Whether a hunk's changes only move whitespace: its removed lines and its added ones the same once it's gone.
pub fn space_only<S: AsRef<str>>(lines: &[S]) -> bool {
    let side = |m: u8| lines.iter().map(AsRef::as_ref).filter(move |l| mark(l) == m).map(|l| &l[1..]);
    side(b'-').count() + side(b'+').count() > 0 && bare(side(b'-')) == bare(side(b'+'))
}

/// The lines of a hunk that only moved whitespace: in a run of removed lines and the added ones after it, paired in order as words
/// are, each added line that is its removed one but for whitespace, by its place in the hunk's lines, with its removed one's.
pub fn respaced<S: AsRef<str>>(lines: &[S]) -> HashMap<usize, usize> {
    let at = |k: usize| lines[k].as_ref();
    let mut out = HashMap::new();
    let mut i = 0;
    while i < lines.len() {
        if mark(at(i)) != b'-' {
            i += 1;
            continue;
        }
        let mut j = i;
        while j < lines.len() && mark(at(j)) == b'-' {
            j += 1;
        }
        let mut k = j;
        while k < lines.len() && mark(at(k)) == b'+' {
            k += 1;
        }
        for n in 0..(j - i).min(k - j) {
            if bare(std::iter::once(&at(i + n)[1..])) == bare(std::iter::once(&at(j + n)[1..])) {
                out.insert(j + n, i + n);
            }
        }
        i = k;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::Hunk;

    const FN: [&str; 5] = [
        "export function format(cents: number) {",
        "  const whole = Math.floor(cents / 100)",
        "  const rest = String(cents % 100).padStart(2, \"0\")",
        "  return `${whole}.${rest}`",
        "}",
    ];

    fn file(path: &str, old: u32, n: u32, lines: Vec<String>) -> FileChange {
        FileChange {
            path: path.into(),
            from: None,
            status: "modified".into(),
            binary: false,
            hunks: vec![Hunk {
                old,
                old_lines: lines.iter().filter(|l| !l.starts_with('+')).count() as u32,
                new: n,
                new_lines: lines.iter().filter(|l| !l.starts_with('-')).count() as u32,
                context: String::new(),
                lines,
            }],
        }
    }
    fn pre(m: &str, lines: &[&str]) -> Vec<String> {
        lines.iter().map(|l| format!("{m}{l}")).collect()
    }
    fn sorted(m: &HashMap<usize, Move>) -> Vec<(usize, Move)> {
        let mut v: Vec<_> = m.iter().map(|(k, v)| (*k, v.clone())).collect();
        v.sort_by_key(|x| x.0);
        v
    }

    #[test]
    fn a_block_removed_in_one_file_and_added_in_another_says_where_its_twin_is_the_first_heading_it() {
        let mut from_lines = vec![" }".to_string()];
        from_lines.extend(pre("-", &FN));
        let from = file("src/pay.ts", 6, 6, from_lines);
        let to = file("src/money.ts", 0, 1, pre("+", &FN));
        let m = moves(&[from, to]);
        let want = |dir: char, file: &str, first, last, k: usize| Move {
            dir,
            file: file.into(),
            hunk: 0,
            first,
            last,
            head: k == 0,
            words: None,
        };
        assert_eq!(
            sorted(&m[&("src/money.ts".to_string(), 0)]),
            (0..5).map(|k| (k, want('+', "src/pay.ts", 7, 11, k))).collect::<Vec<_>>()
        );
        assert_eq!(
            sorted(&m[&("src/pay.ts".to_string(), 0)]),
            (0..5).map(|k| (k + 1, want('-', "src/money.ts", 1, 5, k))).collect::<Vec<_>>()
        );
    }

    #[test]
    fn indented_anew_it_is_still_moved_and_a_line_edited_between_matching_ones_keeps_its_words() {
        let mut edited: Vec<String> = FN[..3].iter().map(|s| s.to_string()).collect();
        edited.push("  return `$${whole}.${rest}`".into());
        edited.push("}".into());
        let b_lines: Vec<String> = edited
            .iter()
            .enumerate()
            .map(|(k, l)| format!("+{}{l}", if k == 1 { "  " } else { "" }))
            .collect();
        let m = moves(&[file("a.ts", 1, 1, pre("-", &FN)), file("b.ts", 1, 1, b_lines)]);
        let b = &m[&("b.ts".to_string(), 0)];
        let mut keys: Vec<_> = b.keys().copied().collect();
        keys.sort();
        assert_eq!(keys, vec![0, 1, 2, 3, 4]);
        assert_eq!(b[&3].words, Some(vec![11..12]));
        assert_eq!(b[&1].words, None);
        assert_eq!(m[&("a.ts".to_string(), 0)][&3].words, Some(vec![]));
        // Edited on the last line its source run holds: still the block's
        let mut a_lines = pre("-", &FN[..4]);
        a_lines.push(" }".into());
        let end = moves(&[
            file("a.ts", 1, 1, a_lines),
            file("b.ts", 1, 1, edited.iter().map(|l| format!("+{l}")).collect()),
        ]);
        let mut keys: Vec<_> = end[&("b.ts".to_string(), 0)].keys().copied().collect();
        keys.sort();
        assert_eq!(keys, vec![0, 1, 2, 3]);
    }

    #[test]
    fn too_little_to_be_a_block_or_a_line_changed_in_its_own_hunk_is_no_move() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert!(moves(&[file("a.ts", 1, 1, s(&["-  }", "-}"])), file("b.ts", 1, 1, s(&["+  }", "+}"]))]).is_empty());
        assert!(
            moves(&[file(
                "a.ts",
                1,
                1,
                s(&["-    return the + same + line", "+  return the + same + line"])
            )])
            .is_empty()
        );
    }

    #[test]
    fn a_hunk_whose_removed_and_added_lines_are_the_same_but_for_whitespace() {
        assert!(space_only(&["-  a = 1", "-b", "+    a = 1", "+  b", " c"]));
        assert!(!space_only(&["-a = 1", "+a = 2"]));
        assert!(!space_only(&[" a"]));
    }

    #[test]
    fn respaced_pairs_each_added_line_the_same_but_for_whitespace_with_its_removed_one() {
        let got: Vec<_> = respaced(&["-  a", "-x = 1", "+    a", "+x = 2", " c"]).into_iter().collect();
        assert_eq!(got, vec![(2, 0)]);
    }
}

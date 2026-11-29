//! A hunk's lines as the changes pane lays them out (apps/local/app/lib/lines.ts): the lines around it, each line's numbers, old beside
//! new, whether it's mostly rewritten, where each line sits after the change, and the places line numbers pick for a note.

use super::moves::respaced;
use crate::types::{Anchor, Hunk};

/// A line the change left alone: its number after the change and before it, and its text.
#[derive(Clone, Debug, PartialEq)]
pub struct Ctx {
    pub old: i64,
    pub new: i64,
    pub text: String,
}

/// The lines around a hunk: those shown above and below it, and how many more there are each way.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Around {
    pub above: Vec<Ctx>,
    pub below: Vec<Ctx>,
    pub up: i64,
    pub down: i64,
}

/// The unchanged lines to show around hunk `i` of a file's hunks, `up` above it and `down` below, never into the hunks beside it nor
/// past the file's ends, from the file's lines after the change; and how many more there are above and below.
pub fn around<S: AsRef<str>>(hunks: &[Hunk], i: usize, file: &[S], up: i64, down: i64) -> Around {
    let h = &hunks[i];
    let (hn, hnl, ho, hol) = (h.new as i64, h.new_lines as i64, h.old as i64, h.old_lines as i64);
    let top = i.checked_sub(1).map_or(1, |p| hunks[p].new as i64 + hunks[p].new_lines as i64);
    let bottom = hunks.get(i + 1).map_or(file.len() as i64, |n| n.new as i64 - 1);
    let last = hn + hnl - 1;
    let from = top.max(hn - up);
    let to = bottom.min(last + down);
    let lines = |a: i64, b: i64, shift: i64| -> Vec<Ctx> {
        (0..(b - a + 1).max(0))
            .map(|k| Ctx {
                old: a + k - shift,
                new: a + k,
                text: usize::try_from(a + k - 1)
                    .ok()
                    .and_then(|x| file.get(x))
                    .map_or(String::new(), |s| s.as_ref().to_string()),
            })
            .collect()
    };
    Around {
        above: lines(from, hn - 1, hn - ho),
        below: lines(last + 1, to, hn + hnl - ho - hol),
        up: from - top,
        down: (bottom - to).max(0),
    }
}

/// A line of a hunk: its number before the change and after it, and its place among each side's lines, as each side is highlighted.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Row {
    pub old: Option<u32>,
    pub new: Option<u32>,
    pub before: Option<usize>,
    pub after: Option<usize>,
}

fn mark(l: &str) -> u8 {
    l.as_bytes().first().copied().unwrap_or(b' ')
}

/// Each line of a hunk's body numbered: a removed line only before the change, an added one only after it, the rest on both sides.
pub fn numbered<S: AsRef<str>>(lines: &[S], old: u32, start: u32) -> Vec<Row> {
    let (mut o, mut n, mut b, mut a) = (old, start, 0, 0);
    lines
        .iter()
        .map(|l| match mark(l.as_ref()) {
            b'-' => {
                let r = Row {
                    old: Some(o),
                    before: Some(b),
                    ..Default::default()
                };
                o += 1;
                b += 1;
                r
            }
            b'+' => {
                let r = Row {
                    new: Some(n),
                    after: Some(a),
                    ..Default::default()
                };
                n += 1;
                a += 1;
                r
            }
            _ => {
                let r = Row {
                    old: Some(o),
                    new: Some(n),
                    before: Some(b),
                    after: Some(a),
                };
                o += 1;
                n += 1;
                b += 1;
                a += 1;
                r
            }
        })
        .collect()
}

/// A hunk's body old beside new, as rows of a line's place on the left and on the right: a line both sides hold on both, a run of
/// removed lines beside the run of added lines right after it, line by line, and what's left over alone.
pub fn side_rows<S: AsRef<str>>(lines: &[S]) -> Vec<(Option<usize>, Option<usize>)> {
    let at = |k: usize| mark(lines[k].as_ref());
    let mut out = vec![];
    let mut i = 0;
    while i < lines.len() {
        match at(i) {
            b'+' => {
                out.push((None, Some(i)));
                i += 1;
            }
            b'-' => {
                let mut j = i;
                while j < lines.len() && at(j) == b'-' {
                    j += 1;
                }
                let mut k = j;
                while k < lines.len() && at(k) == b'+' {
                    k += 1;
                }
                for n in 0..(j - i).max(k - j) {
                    out.push(((i + n < j).then_some(i + n), (j + n < k).then_some(j + n)));
                }
                i = k;
            }
            _ => {
                out.push((Some(i), Some(i)));
                i += 1;
            }
        }
    }
    out
}

/// Whether a hunk is mostly rewritten, so it reads better old beside new: three lines or more gone and three or more come, half the
/// hunk or more, a line only re-indented not counted.
pub fn rewritten<S: AsRef<str>>(lines: &[S]) -> bool {
    let gone = lines.iter().filter(|l| mark(l.as_ref()) == b'-').count();
    let come = lines.iter().filter(|l| mark(l.as_ref()) == b'+').count();
    gone >= 3 && come >= 3 && (gone + come - 2 * respaced(lines).len()) * 2 >= lines.len()
}

/// Where each line of a hunk's body sits after the change: its own line, or for a removed one, the line it was removed before.
pub fn positions<S: AsRef<str>>(lines: &[S], start: u32) -> Vec<u32> {
    let mut n = start;
    lines
        .iter()
        .map(|l| {
            if mark(l.as_ref()) == b'-' {
                n.max(1)
            } else {
                n += 1;
                n - 1
            }
        })
        .collect()
}

/// The places the next note points at, once lines a to b of a file are picked: a place of its own, unless it's there already; with
/// `more` (shift), the last place, when it is lines of that file, stretched from its first line to these, as GitHub's shift-click.
pub fn pin(refs: &[Anchor], file: &str, a: u32, b: u32, more: bool) -> Vec<Anchor> {
    if more
        && let Some(last) = refs.last()
        && last.file.as_deref() == Some(file)
        && last.doc.is_none()
        && last.quote.is_none()
        && let Some((from, _)) = last.lines
    {
        let mut out = refs[..refs.len() - 1].to_vec();
        out.push(Anchor {
            lines: Some((from.min(a).min(b), from.max(a).max(b))),
            ..last.clone()
        });
        return out;
    }
    let lines = (a.min(b), a.max(b));
    let mut out = refs.to_vec();
    if !refs
        .iter()
        .any(|r| r.file.as_deref() == Some(file) && r.doc.is_none() && r.quote.is_none() && r.lines == Some(lines))
    {
        out.push(Anchor {
            file: Some(file.into()),
            lines: Some(lines),
            ..Default::default()
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hunk(old: u32, old_lines: u32, new: u32, new_lines: u32) -> Hunk {
        Hunk {
            old,
            old_lines,
            new,
            new_lines,
            context: String::new(),
            lines: vec![],
        }
    }
    fn file(count: usize) -> Vec<String> {
        (1..=count).map(|i| format!("line {i}")).collect()
    }
    fn at(file: &str, a: u32, b: u32) -> Anchor {
        Anchor {
            file: Some(file.into()),
            lines: Some((a, b)),
            ..Default::default()
        }
    }

    #[test]
    fn around_shows_up_lines_above_and_down_below_each_with_both_numbers_and_how_many_more() {
        let got = around(&[hunk(8, 4, 10, 5)], 0, &file(40), 3, 20);
        assert_eq!(
            got.above,
            [7, 8, 9]
                .iter()
                .map(|&n| Ctx {
                    old: n - 2,
                    new: n,
                    text: format!("line {n}")
                })
                .collect::<Vec<_>>()
        );
        assert_eq!(
            got.below.iter().map(|x| (x.new, x.old)).collect::<Vec<_>>(),
            (0..20).map(|k| (15 + k, 15 + k - 3)).collect::<Vec<_>>()
        );
        assert_eq!((got.up, got.down), (6, 6));
    }

    #[test]
    fn around_never_goes_into_the_hunks_beside_it_nor_past_the_files_ends() {
        let hs = [hunk(1, 4, 1, 5), hunk(10, 5, 11, 5), hunk(30, 3, 31, 3)];
        let got = around(&hs, 1, &file(40), 20, 20);
        assert_eq!(got.above.iter().map(|x| x.new).collect::<Vec<_>>(), vec![6, 7, 8, 9, 10]);
        assert_eq!(
            got.below.iter().map(|x| x.new).collect::<Vec<_>>(),
            (0..15).map(|k| 16 + k).collect::<Vec<_>>()
        );
        assert_eq!((got.up, got.down), (0, 0));
        assert_eq!(
            around(&hs, 2, &file(40), 0, 20).below.iter().map(|x| x.new).collect::<Vec<_>>(),
            (0..7).map(|k| 34 + k).collect::<Vec<_>>()
        );
    }

    #[test]
    fn around_none_asked_none_shown() {
        assert_eq!(
            around(&[hunk(5, 1, 5, 1)], 0, &file(9), 0, 0),
            Around {
                above: vec![],
                below: vec![],
                up: 4,
                down: 4
            }
        );
    }

    #[test]
    fn numbered_gives_a_line_before_the_change_an_old_number_one_after_it_a_new_one() {
        let r = |old: Option<u32>, new: Option<u32>, before: Option<usize>, after: Option<usize>| Row { old, new, before, after };
        assert_eq!(
            numbered(&[" a", "-b", "+B", "+C", " d"], 10, 20),
            vec![
                r(Some(10), Some(20), Some(0), Some(0)),
                r(Some(11), None, Some(1), None),
                r(None, Some(21), None, Some(1)),
                r(None, Some(22), None, Some(2)),
                r(Some(12), Some(23), Some(2), Some(3)),
            ]
        );
    }

    #[test]
    fn positions_put_a_removed_line_at_the_line_it_was_removed_before() {
        assert_eq!(positions(&[" a", "-b", "+B", " c", "-d"], 5), vec![5, 6, 6, 7, 8]);
        assert_eq!(positions(&["-a", "-b"], 4), vec![4, 4]);
        assert_eq!(positions(&["-a"], 0), vec![1]);
    }

    #[test]
    fn pin_makes_a_drag_or_a_click_a_place_of_its_own_first_to_last() {
        assert_eq!(pin(&[], "src/a.ts", 9, 4, false), vec![at("src/a.ts", 4, 9)]);
        let doc = Anchor {
            doc: Some("docs/a.md".into()),
            ..Default::default()
        };
        assert_eq!(
            pin(std::slice::from_ref(&doc), "src/a.ts", 3, 3, false),
            vec![doc, at("src/a.ts", 3, 3)]
        );
    }

    #[test]
    fn pin_keeps_the_same_lines_picked_twice_as_one_place() {
        assert_eq!(pin(&[at("src/a.ts", 4, 9)], "src/a.ts", 9, 4, false), vec![at("src/a.ts", 4, 9)]);
    }

    #[test]
    fn pin_with_shift_stretches_the_place_picked_last_in_that_file() {
        assert_eq!(pin(&[at("src/a.ts", 4, 4)], "src/a.ts", 12, 12, true), vec![at("src/a.ts", 4, 12)]);
        assert_eq!(pin(&[at("src/a.ts", 4, 6)], "src/a.ts", 2, 2, true), vec![at("src/a.ts", 2, 4)]);
    }

    #[test]
    fn pin_with_shift_starts_a_place_when_the_last_is_another_files_or_quotes_words() {
        assert_eq!(
            pin(&[at("src/b.ts", 4, 4)], "src/a.ts", 7, 7, true),
            vec![at("src/b.ts", 4, 4), at("src/a.ts", 7, 7)]
        );
        let quoted = Anchor {
            quote: Some("x".into()),
            ..at("src/a.ts", 4, 4)
        };
        assert_eq!(
            pin(std::slice::from_ref(&quoted), "src/a.ts", 7, 7, true),
            vec![quoted, at("src/a.ts", 7, 7)]
        );
    }

    #[test]
    fn side_rows_put_a_removed_run_beside_the_added_run_after_it() {
        assert_eq!(
            side_rows(&[" a", "-b", "-c", "+B", " d", "+e", "-f"]),
            vec![
                (Some(0), Some(0)),
                (Some(1), Some(3)),
                (Some(2), None),
                (Some(4), Some(4)),
                (None, Some(5)),
                (Some(6), None)
            ]
        );
    }

    #[test]
    fn rewritten_means_three_or_more_gone_and_come_half_the_hunk_or_more() {
        assert!(rewritten(&[" a", "-b", "-c", "-d", "+B", "+C", "+D", " e"]));
        assert!(!rewritten(&[
            " a", " b", " c", "-d", "-e", "-f", "+D", "+E", "+F", " g", " h", " i", " j", " k"
        ]));
        assert!(!rewritten(&["-a", "-b", "+A", "+B"]));
        assert!(!rewritten(&["+a", "+b", "+c", "+d"]));
        assert!(!rewritten(&["-a()", "-b()", "-c()", "+  a()", "+  b()", "+  c()"]));
    }
}

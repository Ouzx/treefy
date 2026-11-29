//! What changed in a hunk since you reviewed it (apps/local/app/lib/since.ts): its lines then and now compared line by line, and the
//! earlier version of it you reviewed.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Same,
    Gone,
    New,
}

/// A line of a hunk compared then and now: the same, gone since, or new since; `base` when it's a line around the change, which moves
/// only with the base (a rebase).
#[derive(Clone, Debug, PartialEq)]
pub struct Since {
    pub kind: Kind,
    pub line: String,
    pub base: bool,
}

/// How many lines two lists share in order: the usual table, from the end, row by row.
fn table<S: AsRef<str>, T: AsRef<str>>(a: &[S], b: &[T]) -> Vec<Vec<u32>> {
    let mut len = vec![vec![0u32; b.len() + 1]; a.len() + 1];
    for i in (0..a.len()).rev() {
        for j in (0..b.len()).rev() {
            len[i][j] = if a[i].as_ref() == b[j].as_ref() {
                len[i + 1][j + 1] + 1
            } else {
                len[i + 1][j].max(len[i][j + 1])
            };
        }
    }
    len
}

/// What changed in a hunk since you reviewed it: its lines then and now, marks included, each line the same, gone or new. A line
/// around the change (' ') that differs came with the base, as a rebase brings it; the rest are the change's own.
pub fn since<S: AsRef<str>, T: AsRef<str>>(then: &[S], now: &[T]) -> Vec<Since> {
    let len = table(then, now);
    let ctx = |l: &str| l.starts_with(' ');
    let mut out = vec![];
    let (mut i, mut j) = (0, 0);
    while i < then.len() || j < now.len() {
        if i < then.len() && j < now.len() && then[i].as_ref() == now[j].as_ref() {
            out.push(Since {
                kind: Kind::Same,
                line: now[j].as_ref().into(),
                base: false,
            });
            i += 1;
            j += 1;
        } else if j >= now.len() || (i < then.len() && len[i + 1][j] >= len[i][j + 1]) {
            let l = then[i].as_ref();
            out.push(Since {
                kind: Kind::Gone,
                line: l.into(),
                base: ctx(l),
            });
            i += 1;
        } else {
            let l = now[j].as_ref();
            out.push(Since {
                kind: Kind::New,
                line: l.into(),
                base: ctx(l),
            });
            j += 1;
        }
    }
    out
}

/// The earlier version of a hunk you reviewed, of the hunks reviewed in its file (each its lines and when): the one sharing most of
/// its lines after the change, half of them at least, the newest on a tie.
pub fn last_reviewed<'a, S: AsRef<str>>(now: &[S], reviewed: &[(&'a [String], &'a str)]) -> Option<usize> {
    let after = |lines: &'a [String]| -> Vec<&'a str> { lines.iter().map(String::as_str).filter(|l| !l.starts_with('-')).collect() };
    let mine: Vec<&str> = now.iter().map(AsRef::as_ref).filter(|l| !l.starts_with('-')).collect();
    let mut best: Option<(usize, u32)> = None;
    for (k, (lines, at)) in reviewed.iter().enumerate() {
        let theirs = after(lines);
        let shared = table(&theirs, &mine)[0][0];
        if (shared as usize) * 2 < theirs.len().max(mine.len()) || shared == 0 {
            continue;
        }
        let better = match best {
            None => true,
            Some((b, s)) => shared > s || (shared == s && *at > reviewed[b].1),
        };
        if better {
            best = Some((k, shared));
        }
    }
    best.map(|b| b.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(kind: Kind, line: &str, base: bool) -> Since {
        Since {
            kind,
            line: line.into(),
            base,
        }
    }

    #[test]
    fn a_line_diff_then_and_now_where_a_line_around_the_change_moved_with_the_base() {
        let then = [" a", "-b", "+B", " c"];
        let now = [" a2", "-b", "+B2", "+X", " c"];
        assert_eq!(
            since(&then, &now),
            vec![
                s(Kind::Gone, " a", true),
                s(Kind::New, " a2", true),
                s(Kind::Same, "-b", false),
                s(Kind::Gone, "+B", false),
                s(Kind::New, "+B2", false),
                s(Kind::New, "+X", false),
                s(Kind::Same, " c", false),
            ]
        );
    }

    #[test]
    fn nothing_changed_every_line_the_same() {
        assert!(since(&["+a", "+b"], &["+a", "+b"]).iter().all(|r| r.kind == Kind::Same));
    }

    #[test]
    fn the_one_sharing_most_lines_after_the_change_half_at_least_the_newest_on_a_tie() {
        let v = |x: &[&str]| x.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let at = |h: u32| format!("2026-11-28T{h:02}:00:00.000Z");
        let now = ["+one", "+two", "+three", "+four"];
        let (a, b, c, far) = (
            v(&["+one", "+two", "+old"]),
            v(&["+one", "+two", "+three"]),
            v(&["+one", "+two", "+three"]),
            v(&["+zzz"]),
        );
        let (ta, tb, tc, tf) = (at(9), at(10), at(11), at(12));
        let list = [(&a[..], &ta[..]), (&b[..], &tb[..]), (&c[..], &tc[..]), (&far[..], &tf[..])];
        assert_eq!(last_reviewed(&now, &list), Some(2));
        assert_eq!(last_reviewed(&now, &list[3..]), None);
        assert_eq!(last_reviewed(&now, &[]), None);
    }
}

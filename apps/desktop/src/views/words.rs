//! The words a changed line differs by, as the web app marks them (apps/local/app/lib/words.ts): byte ranges here, characters there,
//! the same for the ASCII the tests hold.

use std::collections::HashMap;
use std::ops::Range;

/// A token: a run of spaces, a run of word characters (ASCII letters, digits, _), or one other character, as /\s+|\w+|[^\w\s]/g.
fn tokens(s: &str) -> Vec<Range<usize>> {
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    let space = |c: char| c.is_whitespace() || c == '\u{feff}';
    let mut out = vec![];
    let mut it = s.char_indices().peekable();
    while let Some((i, c)) = it.next() {
        let mut end = i + c.len_utf8();
        let same: Option<fn(char) -> bool> = if space(c) {
            Some(|c| c.is_whitespace() || c == '\u{feff}')
        } else if word(c) {
            Some(|c| c.is_ascii_alphanumeric() || c == '_')
        } else {
            None
        };
        if let Some(f) = same {
            while let Some(&(j, d)) = it.peek() {
                if !f(d) {
                    break;
                }
                end = j + d.len_utf8();
                it.next();
            }
        }
        out.push(i..end);
    }
    out
}

/// A string's length as JavaScript counts it, in UTF-16 units.
fn units(s: &str) -> usize {
    s.encode_utf16().count()
}

/// The words two versions of a line differ by, as ranges on each side: the tokens outside their longest common run, neighbours
/// merged. None when they share under 40% of the longer line, too unlike to compare word by word.
pub fn diff_words(a: &str, b: &str) -> Option<(Vec<Range<usize>>, Vec<Range<usize>>)> {
    let (x, y) = (tokens(a), tokens(b));
    if x.len() * y.len() > 40_000 {
        return None;
    }
    let (n, m) = (x.len(), y.len());
    let eq = |i: usize, j: usize| a[x[i].clone()] == b[y[j].clone()];
    // The longest common run of tokens, by the usual table from the end
    let mut len = vec![0u32; (n + 1) * (m + 1)];
    let at = |i: usize, j: usize| i * (m + 1) + j;
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            len[at(i, j)] = if eq(i, j) {
                len[at(i + 1, j + 1)] + 1
            } else {
                len[at(i + 1, j)].max(len[at(i, j + 1)])
            };
        }
    }
    let (mut keep_x, mut keep_y) = (vec![false; n], vec![false; m]);
    let mut same = 0;
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if eq(i, j) {
            keep_x[i] = true;
            keep_y[j] = true;
            same += units(&a[x[i].clone()]);
            i += 1;
            j += 1;
        } else if len[at(i + 1, j)] >= len[at(i, j + 1)] {
            i += 1;
        } else {
            j += 1;
        }
    }
    if (same as f64) < 0.4 * units(a).max(units(b)) as f64 {
        return None;
    }
    let ranges = |list: &[Range<usize>], keep: &[bool]| {
        let mut out: Vec<Range<usize>> = vec![];
        for (k, r) in list.iter().enumerate() {
            if keep[k] {
                continue;
            }
            match out.last_mut() {
                Some(last) if last.end == r.start => last.end = r.end,
                _ => out.push(r.clone()),
            }
        }
        out
    };
    Some((ranges(&x, &keep_x), ranges(&y, &keep_y)))
}

/// Which lines of a hunk to mark word by word, and where (ranges in the line without its mark): a run of removed lines pairs with the
/// run of added lines right after it, line by line; a line left over, or too unlike its pair, keeps none.
pub fn word_marks<S: AsRef<str>>(lines: &[S]) -> HashMap<usize, Vec<Range<usize>>> {
    let mark = |k: usize| lines[k].as_ref().as_bytes().first().copied();
    let text = |k: usize| lines[k].as_ref().get(1..).unwrap_or("");
    let mut out = HashMap::new();
    let mut i = 0;
    while i < lines.len() {
        if mark(i) != Some(b'-') {
            i += 1;
            continue;
        }
        let mut j = i;
        while j < lines.len() && mark(j) == Some(b'-') {
            j += 1;
        }
        let mut k = j;
        while k < lines.len() && mark(k) == Some(b'+') {
            k += 1;
        }
        for n in 0..(j - i).min(k - j) {
            if let Some((a, b)) = diff_words(text(i + n), text(j + n)) {
                if !a.is_empty() {
                    out.insert(i + n, a);
                }
                if !b.is_empty() {
                    out.insert(j + n, b);
                }
            }
        }
        i = k;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_word_swapped_is_marked_on_both_sides_by_its_characters() {
        assert_eq!(diff_words("const a = 1", "const b = 1"), Some((vec![6..7], vec![6..7])));
    }

    #[test]
    fn words_added_next_to_each_other_make_one_mark_and_the_old_side_keeps_none() {
        assert_eq!(diff_words("foo(bar)", "foo(bar, baz)"), Some((vec![], vec![7..12])));
    }

    #[test]
    fn lines_too_unlike_to_compare_word_by_word_get_no_marks() {
        assert_eq!(diff_words("return x", "throw y"), None);
    }

    #[test]
    fn a_run_of_removed_lines_pairs_with_the_run_of_added_lines_after_it_line_by_line() {
        let marks = word_marks(&["-a = 1", "-b = 2", "+a = 3", "+b = 2", "+c = 4", " d"]);
        let mut got: Vec<_> = marks.into_iter().collect();
        got.sort_by_key(|x| x.0);
        assert_eq!(got, vec![(0, vec![4..5]), (2, vec![4..5])]);
    }

    #[test]
    fn added_lines_with_nothing_removed_before_them_and_context_get_none() {
        assert!(word_marks(&[" a", "+b", "+c"]).is_empty());
    }
}

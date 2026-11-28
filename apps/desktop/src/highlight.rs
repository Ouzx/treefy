//! Code colours by tree-sitter, computed on the background executor: each side of a file's hunks highlighted whole, as the web app does.

use crate::review::FileM;
use std::sync::OnceLock;
use tree_sitter_highlight::{HighlightConfiguration, HighlightEvent, Highlighter};

/// The captures read, in the order of Theme::syntax's colours (a capture takes its longest matching name).
const NAMES: [&str; 14] = [
    "comment",
    "keyword",
    "string",
    "number",
    "constant",
    "function",
    "type",
    "property",
    "variable.builtin",
    "punctuation",
    "operator",
    "constructor",
    "constant.builtin",
    "embedded",
];
const CLASS: [u8; 14] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 6, 8, 9];

/// A line's coloured spans: start and end bytes in its code, and the colour's index.
pub type Spans = Vec<(u16, u16, u8)>;
/// A file's colours: for each hunk, each line's spans.
pub type FileHl = Vec<Vec<Spans>>;

fn config(tsx: bool) -> Option<&'static HighlightConfiguration> {
    static TS: OnceLock<Option<HighlightConfiguration>> = OnceLock::new();
    static TSX: OnceLock<Option<HighlightConfiguration>> = OnceLock::new();
    let make = move || {
        let lang = if tsx {
            tree_sitter_typescript::LANGUAGE_TSX
        } else {
            tree_sitter_typescript::LANGUAGE_TYPESCRIPT
        };
        // TypeScript's highlights add to JavaScript's, as its own tree-sitter.json lists them
        let mut q = format!(
            "{}\n{}",
            tree_sitter_javascript::HIGHLIGHT_QUERY,
            tree_sitter_typescript::HIGHLIGHTS_QUERY
        );
        if tsx {
            q.push('\n');
            q.push_str(tree_sitter_javascript::JSX_HIGHLIGHT_QUERY);
        }
        let mut c = HighlightConfiguration::new(lang.into(), "typescript", &q, "", "").ok()?;
        c.configure(&NAMES);
        Some(c)
    };
    if tsx {
        TSX.get_or_init(make).as_ref()
    } else {
        TS.get_or_init(make).as_ref()
    }
}

/// The file's colours, or None for a language it doesn't know.
pub fn file(f: &FileM) -> Option<FileHl> {
    let ext = f.path.rsplit('.').next().unwrap_or("");
    let config = match ext {
        "ts" | "mts" | "cts" | "js" | "mjs" | "cjs" => config(false)?,
        "tsx" | "jsx" => config(true)?,
        _ => return None,
    };
    let mut out: FileHl = f.hunks.iter().map(|h| vec![Spans::new(); h.lines.len()]).collect();
    // Each side: the lines it holds, each with where it goes back to (hunk, line)
    for side in [b'+', b'-'] {
        let mut text = String::new();
        let mut starts = vec![];
        let mut back = vec![];
        for (h, hunk) in f.hunks.iter().enumerate() {
            for (l, line) in hunk.lines.iter().enumerate() {
                if line.kind == side || line.kind == b' ' {
                    starts.push(text.len());
                    back.push((h, l, line.kind == b' ' && side == b'-'));
                    text.push_str(&line.text);
                    text.push('\n');
                }
            }
        }
        starts.push(text.len());
        let mut hl = Highlighter::new();
        let Ok(events) = hl.highlight(config, text.as_bytes(), None, None, |_| None) else {
            continue;
        };
        let mut stack: Vec<u8> = vec![];
        let mut row = 0;
        for ev in events {
            match ev {
                Ok(HighlightEvent::HighlightStart(h)) => stack.push(CLASS[h.0]),
                Ok(HighlightEvent::HighlightEnd) => {
                    stack.pop();
                }
                Ok(HighlightEvent::Source { start, end }) => {
                    let Some(&class) = stack.last() else { continue };
                    while row + 2 < starts.len() && starts[row + 1] <= start {
                        row += 1;
                    }
                    // A span may run over lines (a comment, a template string): cut it at each
                    let mut r = row;
                    while r + 1 < starts.len() && starts[r] < end {
                        let (s, e) = (start.max(starts[r]) - starts[r], end.min(starts[r + 1] - 1) - starts[r]);
                        let (h, l, skip) = back[r];
                        if e > s && !skip {
                            out[h][l].push((s as u16, e as u16, class));
                        }
                        r += 1;
                    }
                }
                Err(_) => break,
            }
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use crate::review::{FileM, HunkM, Line};

    fn line(kind: u8, text: &str) -> Line {
        Line {
            kind,
            old: 0,
            new: 0,
            text: text.to_string().into(),
        }
    }

    #[test]
    fn colours_each_side_and_context_from_the_side_after() {
        let lines = vec![line(b' ', "const a = 'x'"), line(b'-', "// gone"), line(b'+', "let b = 1")];
        let f = FileM {
            path: "src/a.ts".into(),
            hunks: vec![HunkM {
                head: "".into(),
                lines,
                nodes: vec![],
            }],
            adds: 1,
            dels: 1,
        };
        let hl = super::file(&f).unwrap();
        assert!(hl[0][0].contains(&(0, 5, 1)), "const is a keyword: {:?}", hl[0][0]);
        assert!(hl[0][0].contains(&(10, 13, 2)), "'x' is a string: {:?}", hl[0][0]);
        assert_eq!(hl[0][1], [(0, 7, 0)]);
        assert!(hl[0][2].contains(&(8, 9, 3)), "1 is a number: {:?}", hl[0][2]);
        let md = FileM {
            path: "README.md".into(),
            hunks: vec![],
            adds: 0,
            dels: 0,
        };
        assert!(super::file(&md).is_none());
    }
}
